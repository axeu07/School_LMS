import {
  ConflictException,
  Injectable,
  BadRequestException,
} from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import { AuthService, type ProfileInvite } from "../auth/auth.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { roleSignsIn } from "../platform/products";
import { schoolRoles } from "../auth/permissions";

/**
 * How each kind of profile is activated (no shared default passwords):
 * - teacher and staff (School Admin, custom staff roles): an email invite
 *   with a 72-hour code to choose a password;
 * - student: an activation code the school hands over, entered with the
 *   student number to choose a password;
 * - parent: their mobile number, verified by the code texted at sign-in.
 * Someone who already has an account just gets the new profile.
 */
export type AccountKind = "teacher" | "student" | "parent" | "staff";
export type OpenedProfile = {
  membershipId: string;
  kind: "teacher" | "parent" | "staff";
};
export type ActivationState =
  "confirming" | "active" | "invited" | "pending" | "unreachable" | "closed";
export type Activation = { state: ActivationState; invitedAt: string | null };
export type AccountRow = { id: string } & Partial<
  Record<AccountKind, Activation>
>;

type Assignment = {
  isActive: boolean;
  invitedAt: Date | null;
  /** An existing account's owner hasn't accepted this profile yet. */
  confirmationRequestedAt?: Date | null;
  role: { code: string; baseRole: string | null };
};
type Person = {
  email: string | null;
  phone: string | null;
  phoneVerifiedAt: Date | null;
  passwordHash: string | null;
};

const builtIn = schoolRoles as readonly string[];
const staffBases = ["school-admin", "teacher", "staff"];

/** Which activation a role assignment needs (custom student and parent roles: none). */
export function kindOf(role: {
  code: string;
  baseRole: string | null;
}): AccountKind | null {
  if (role.code === "teacher" || role.code === "student") return role.code;
  if (role.code === "parent") return "parent";
  // School Admins, support staff (guards, wardens…) and vendors are invited
  // by email.
  if (["school-admin", "staff", "vendor"].includes(role.code)) return "staff";
  if (!builtIn.includes(role.code) && staffBases.includes(role.baseRole ?? ""))
    return "staff";
  return null;
}

/** Prisma filter for the roles of one kind. */
/**
 * Whether people of this kind sign in at the signed-in school (its product
 * or the Super Admin's choice). Staff in custom roles always may.
 */
function signsIn(auth: AuthContext, kind: AccountKind) {
  return (
    kind === "staff" || !auth.experience || roleSignsIn(auth.experience, kind)
  );
}

function kindRoles(kind: AccountKind): Prisma.RoleWhereInput {
  if (kind !== "staff") return { code: kind };
  return {
    OR: [
      { code: "school-admin" },
      { code: "staff" },
      { code: "vendor" },
      { code: { notIn: [...builtIn] }, baseRole: { in: staffBases } },
    ],
  };
}

const rank: Record<ActivationState, number> = {
  closed: 0,
  unreachable: 1,
  pending: 2,
  confirming: 3,
  invited: 3,
  active: 4,
};

/** The activation state of one kind of profile, from its assignments. */
export function activationOf(
  kind: AccountKind,
  assignments: Assignment[],
  person: Person,
): Activation | undefined {
  let best: Activation | undefined;
  for (const assignment of assignments) {
    if (kindOf(assignment.role) !== kind) continue;
    const invitedAt = assignment.invitedAt?.toISOString() ?? null;
    const signsIn =
      !!person.passwordHash || (kind === "parent" && !!person.phoneVerifiedAt);
    const reachable = kind === "parent" ? !!person.phone : !!person.email;
    const state: ActivationState = !assignment.isActive
      ? "closed"
      : assignment.confirmationRequestedAt
        ? "confirming"
        : signsIn
          ? "active"
          : invitedAt
            ? "invited"
            : kind === "student" || reachable
              ? "pending"
              : "unreachable";
    if (!best || rank[state] > rank[best.state])
      best = { state, invitedAt: invitedAt ?? best?.invitedAt ?? null };
  }
  return best;
}

const personSelect = {
  email: true,
  phone: true,
  phoneVerifiedAt: true,
  passwordHash: true,
} as const;

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  private async school(auth: AuthContext) {
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: { id: true, name: true, code: true, slug: true, isDemo: true },
    });
    if (school.isDemo)
      throw new ConflictException(
        "Demo schools keep their records in the browser demo.",
      );
    return school;
  }

  /** Everyone in the school, with each profile's activation state. */
  async list(auth: AuthContext): Promise<{ people: AccountRow[] }> {
    await this.school(auth);
    const members = await this.prisma
      .forRequest(auth)
      .schoolMembership.findMany({
        where: { isActive: true },
        select: {
          id: true,
          user: { select: personSelect },
          roles: {
            where: { role: { isActive: true } },
            select: {
              isActive: true,
              invitedAt: true,
              confirmationRequestedAt: true,
              role: { select: { code: true, baseRole: true } },
            },
          },
        },
      });
    return {
      people: members.map((member) => {
        const row: AccountRow = { id: member.id };
        for (const kind of ["teacher", "student", "parent", "staff"] as const) {
          const activation = activationOf(kind, member.roles, member.user);
          if (activation) row[kind] = activation;
        }
        return row;
      }),
    };
  }

  /**
   * Invites people who aren't active yet (teachers and staff by email,
   * parents by text) or issues students their activation codes, which are
   * returned once and never stored. Active accounts are left alone.
   */
  async invite(
    auth: AuthContext,
    kind: AccountKind,
    ids: string[],
    meta: RequestMeta,
  ) {
    if (!signsIn(auth, kind))
      throw new BadRequestException(
        (kind === "student"
          ? "Students"
          : kind === "parent"
            ? "Parents"
            : "Teachers") +
          " don't sign in at this school. The Super Admin can change this.",
      );
    const school = await this.school(auth);
    const scoped = this.prisma.forRequest(auth);
    const members = await scoped.schoolMembership.findMany({
      where: { id: { in: ids }, isActive: true },
      select: {
        id: true,
        userId: true,
        studentNumber: true,
        user: { select: { displayName: true, ...personSelect } },
        roles: {
          where: { role: { isActive: true, ...kindRoles(kind) } },
          select: {
            id: true,
            isActive: true,
            invitedAt: true,
            confirmationRequestedAt: true,
            role: { select: { code: true, baseRole: true, name: true } },
          },
        },
      },
    });
    const byId = new Map(members.map((member) => [member.id, member]));
    const skipped: { id: string; reason: string }[] = [];
    const codes: {
      id: string;
      name: string;
      studentNumber: string;
      code: string;
    }[] = [];
    let sent = 0;
    for (const id of new Set(ids)) {
      const member = byId.get(id);
      const open = member?.roles.filter((role) => role.isActive) ?? [];
      const state = member
        ? activationOf(kind, member.roles, member.user)?.state
        : undefined;
      const reason =
        !member || !state
          ? "Not found."
          : state === "closed"
            ? kind === "parent"
              ? "No linked children."
              : "Inactive."
            : state === "active"
              ? "Already active."
              : state === "unreachable"
                ? kind === "parent"
                  ? "No mobile number."
                  : "No email address."
                : "";
      if (reason || !member) {
        skipped.push({ id, reason: reason || "Not found." });
        continue;
      }
      if (state === "confirming" && member) {
        await this.auth.askToConfirm({
          userId: member.userId,
          school,
          roleName: open[0]?.role.name ?? member.roles[0].role.name,
        });
        await scoped.membershipRole.updateMany({
          where: { id: { in: member.roles.map((role) => role.id) } },
          data: { invitedAt: new Date() },
        });
        sent += 1;
        continue;
      }
      const invite: ProfileInvite = {
        userId: member.userId,
        school,
        roleName: open[0].role.name,
      };
      if (kind === "student")
        codes.push({
          id,
          name: member.user.displayName,
          studentNumber: member.studentNumber ?? "",
          code: await this.auth.activationCode(member.userId, school.id),
        });
      else if (kind === "parent") await this.auth.inviteParent(invite);
      else await this.auth.inviteStaff(invite);
      await scoped.membershipRole.updateMany({
        where: { id: { in: open.map((role) => role.id) } },
        data: { invitedAt: new Date() },
      });
      sent += 1;
    }
    await this.audit.record({
      action:
        kind === "student"
          ? "people.activation_codes_issued"
          : "people.invited",
      ...auditActor(auth, meta),
      detail: { kind, sent, skipped: skipped.length },
    });
    return { sent, skipped, codes };
  }

  /**
   * After a form save or a role change: invites people whose teacher,
   * staff or Parent profile just opened, once per profile. Someone who can
   * already sign in gets a note that they've been added instead.
   */
  async welcome(auth: AuthContext, opened: OpenedProfile[], meta: RequestMeta) {
    const school = await this.school(auth);
    const scoped = this.prisma.forRequest(auth);
    let sent = 0;
    for (const item of opened) {
      if (!signsIn(auth, item.kind)) continue;
      const roles = await scoped.membershipRole.findMany({
        where: {
          membershipId: item.membershipId,
          isActive: true,
          invitedAt: null,
          role: { isActive: true, ...kindRoles(item.kind) },
        },
        select: {
          id: true,
          confirmationRequestedAt: true,
          role: { select: { name: true } },
          membership: {
            select: { userId: true, user: { select: personSelect } },
          },
        },
      });
      if (!roles.length) continue;
      const { userId, user } = roles[0].membership;
      const confirming = roles.some((role) => role.confirmationRequestedAt);
      const invite: ProfileInvite = {
        userId,
        school,
        roleName: roles[0].role.name,
      };
      if (confirming) await this.auth.askToConfirm(invite);
      else if (item.kind === "parent") {
        // No number yet: they stay pending until the school adds one.
        if (!user.phone && !(user.passwordHash && user.email)) continue;
        await this.auth.inviteParent(invite);
      } else {
        if (!user.email) continue;
        await this.auth.inviteStaff(invite);
      }
      await scoped.membershipRole.updateMany({
        where: { id: { in: roles.map((role) => role.id) } },
        data: { invitedAt: new Date() },
      });
      sent += 1;
    }
    if (sent)
      await this.audit.record({
        action: "people.invited",
        ...auditActor(auth, meta),
        detail: { automatic: true, sent },
      });
  }
}
