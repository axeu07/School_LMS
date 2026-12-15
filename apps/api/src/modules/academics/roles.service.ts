import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import { AccountsService, activationOf, kindOf } from "./accounts.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import {
  learnerSide,
  permissionCatalog,
  roleNames,
  schoolRoles,
  type PermissionCode,
  type SchoolRole,
} from "../auth/permissions";

const builtIn = new Set<string>(schoolRoles);
/** Built-in roles given through people records (teachers, students, guardians). */
const recordRoles = new Set([
  "teacher",
  "staff",
  "student",
  "parent",
  "vendor",
  "alumni",
]);
/**
 * No custom roles open these: alumni profiles come only from confirmed exits
 * (Phase 4C), and a vendor needs its company record (modules/vendors).
 */
const recordOnly = ["alumni", "vendor"];

/**
 * School roles and permissions. Built-in roles keep their defaults. School
 * Admins (or anyone with roles.manage) create custom roles that open one of
 * the four workspaces with a chosen set of permissions.
 *
 * Delegation and anti-escalation:
 * - you can only grant permissions you hold yourself (plus the learner
 *   actions a student- or parent-based role needs);
 * - you can't edit or delete a role you hold, or change your own roles;
 * - the school always keeps at least one active School Admin;
 * - every change is serialised per school and audited.
 * Platform roles are separate and can't be granted here.
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
  ) {}

  private grantable(auth: AuthContext, baseRole: string) {
    const set = new Set<string>(auth.permissions);
    if (baseRole === "student" || baseRole === "parent")
      learnerSide.forEach((code) => set.add(code));
    return set;
  }

  private checkGrant(
    auth: AuthContext,
    baseRole: string,
    permissions: string[],
  ) {
    for (const code of permissions)
      if (!(code in permissionCatalog))
        throw new BadRequestException("Unknown permission: " + code);
    const allowed = this.grantable(auth, baseRole);
    const beyond = permissions.filter((code) => !allowed.has(code));
    if (beyond.length)
      throw new ForbiddenException(
        "You can't grant permissions you don't hold: " + beyond.join(", "),
      );
  }

  private async ownRoleIds(scoped: SchoolDb, auth: AuthContext) {
    if (!auth.membershipId) return new Set<string>();
    const rows = await scoped.membershipRole.findMany({
      where: { membershipId: auth.membershipId },
      select: { roleId: true },
    });
    return new Set(rows.map((row) => row.roleId));
  }

  private lock(scoped: SchoolDb, schoolId: string) {
    return scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"roles:" + schoolId}, 0))`;
  }

  async list(auth: AuthContext) {
    const scoped = this.prisma.forRequest(auth);
    const [roles, mine] = await Promise.all([
      scoped.role.findMany({
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          code: true,
          name: true,
          baseRole: true,
          isActive: true,
          permissions: { select: { permission: { select: { code: true } } } },
          _count: {
            select: {
              memberships: {
                where: { isActive: true, membership: { isActive: true } },
              },
            },
          },
        },
      }),
      this.ownRoleIds(scoped, auth),
    ]);
    return {
      roles: roles.map((role) => ({
        id: role.id,
        name: role.name,
        baseRole: role.baseRole ?? role.code,
        builtIn: builtIn.has(role.code),
        isActive: role.isActive,
        members: role._count.memberships,
        heldByYou: mine.has(role.id),
        permissions: role.permissions
          .map(({ permission }) => permission.code)
          .sort(),
      })),
      catalog: permissionCatalog,
      workspaces: schoolRoles
        .filter((code) => !recordOnly.includes(code))
        .map((code) => ({ code, name: roleNames[code] })),
      grantable: {
        staff: [...this.grantable(auth, "school-admin")].sort(),
        family: [...this.grantable(auth, "parent")].sort(),
      },
    };
  }

  async create(
    auth: AuthContext,
    input: { name: string; baseRole: string; permissions: string[] },
    meta: RequestMeta,
  ) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 60)
      throw new BadRequestException(
        "Give the role a name of 2 to 60 characters.",
      );
    if (!builtIn.has(input.baseRole) || recordOnly.includes(input.baseRole))
      throw new BadRequestException("Choose which workspace the role opens.");
    const permissions = [...new Set(input.permissions)];
    this.checkGrant(auth, input.baseRole, permissions);
    const schoolId = auth.schoolId!;
    const role = await this.prisma.forRequest(auth).$transaction(async (tx) => {
      const scoped = tx as unknown as SchoolDb;
      await this.lock(scoped, schoolId);
      const clash = await scoped.role.findFirst({
        where: { name: { equals: name, mode: "insensitive" } },
        select: { id: true },
      });
      if (clash)
        throw new ConflictException("A role with this name already exists.");
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const created = await scoped.role.create({
        data: {
          schoolId,
          code:
            ("custom-" + slug).slice(0, 52) +
            "-" +
            randomBytes(3).toString("hex"),
          name,
          baseRole: input.baseRole,
        },
        select: { id: true },
      });
      await this.setPermissions(scoped, schoolId, created.id, permissions);
      return created;
    });
    await this.audit.record({
      action: "school.role_created",
      ...auditActor(auth, meta),
      detail: { roleId: role.id, name, baseRole: input.baseRole, permissions },
    });
    return { id: role.id };
  }

  async update(
    auth: AuthContext,
    id: string,
    input: { name?: string; permissions?: string[] },
    meta: RequestMeta,
  ) {
    const schoolId = auth.schoolId!;
    const detail = await this.prisma
      .forRequest(auth)
      .$transaction(async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await this.lock(scoped, schoolId);
        const role = await this.customRole(scoped, auth, id);
        const before = role.permissions.map(
          ({ permission }) => permission.code,
        );
        const name = input.name?.trim();
        if (name !== undefined) {
          if (name.length < 2 || name.length > 60)
            throw new BadRequestException(
              "Give the role a name of 2 to 60 characters.",
            );
          const clash = await scoped.role.findFirst({
            where: {
              id: { not: id },
              name: { equals: name, mode: "insensitive" },
            },
            select: { id: true },
          });
          if (clash)
            throw new ConflictException(
              "A role with this name already exists.",
            );
          await scoped.role.update({ where: { id }, data: { name } });
        }
        let added: string[] = [];
        let removed: string[] = [];
        if (input.permissions) {
          const next = [...new Set(input.permissions)];
          this.checkGrant(auth, role.baseRole ?? role.code, next);
          await this.setPermissions(scoped, schoolId, id, next);
          added = next.filter((code) => !before.includes(code));
          removed = before.filter((code) => !next.includes(code));
        }
        return { roleId: id, name: name ?? role.name, added, removed };
      });
    await this.audit.record({
      action: "school.role_updated",
      ...auditActor(auth, meta),
      detail,
    });
  }

  async remove(auth: AuthContext, id: string, meta: RequestMeta) {
    const schoolId = auth.schoolId!;
    const name = await this.prisma.forRequest(auth).$transaction(async (tx) => {
      const scoped = tx as unknown as SchoolDb;
      await this.lock(scoped, schoolId);
      const role = await this.customRole(scoped, auth, id);
      const holders = await scoped.membershipRole.count({
        where: { roleId: id },
      });
      if (holders)
        throw new ConflictException(
          "Remove this role from its " + holders + " member(s) first.",
        );
      await scoped.role.delete({ where: { id } });
      return role.name;
    });
    await this.audit.record({
      action: "school.role_deleted",
      ...auditActor(auth, meta),
      detail: { roleId: id, name },
    });
  }

  /** People in the school with their roles, for assigning roles. */
  async members(auth: AuthContext) {
    const rows = await this.prisma.forRequest(auth).schoolMembership.findMany({
      where: { isActive: true },
      orderBy: { user: { displayName: "asc" } },
      select: {
        id: true,
        studentNumber: true,
        user: {
          select: {
            displayName: true,
            email: true,
            phone: true,
            phoneVerifiedAt: true,
            passwordHash: true,
          },
        },
        roles: {
          select: {
            roleId: true,
            isActive: true,
            invitedAt: true,
            role: { select: { code: true, baseRole: true, isActive: true } },
          },
        },
      },
    });
    return {
      members: rows.map((row) => ({
        id: row.id,
        name: row.user.displayName,
        email: row.user.email,
        studentNumber: row.studentNumber,
        roleIds: row.roles.map((role) => role.roleId),
        isYou: row.id === auth.membershipId,
        // Staff profiles (School Admin, custom staff roles) sign in with a
        // password set from an email invite.
        staff:
          activationOf(
            "staff",
            row.roles.filter((role) => role.role.isActive),
            row.user,
          ) ?? null,
      })),
    };
  }

  /**
   * Sets which School Admin and custom roles a person holds. Teacher,
   * student and parent roles come from their people records and are kept.
   */
  async setMemberRoles(
    auth: AuthContext,
    membershipId: string,
    roleIds: string[],
    meta: RequestMeta,
  ) {
    if (membershipId === auth.membershipId)
      throw new ForbiddenException("You can't change your own roles.");
    const schoolId = auth.schoolId!;
    const detail = await this.prisma
      .forRequest(auth)
      .$transaction(async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await this.lock(scoped, schoolId);
        const member = await scoped.schoolMembership.findUnique({
          where: { id: membershipId },
          select: { id: true, roles: { select: { roleId: true } } },
        });
        if (!member) throw new NotFoundException("Not found.");
        const roles = await scoped.role.findMany({
          select: {
            id: true,
            code: true,
            baseRole: true,
            permissions: { select: { permission: { select: { code: true } } } },
          },
        });
        const byId = new Map(roles.map((role) => [role.id, role]));
        const wanted = new Set(roleIds);
        for (const id of wanted)
          if (!byId.has(id))
            throw new BadRequestException("Choose roles from this school.");
        const current = new Set(member.roles.map((role) => role.roleId));
        // Record-based roles stay exactly as they are.
        for (const role of roles)
          if (recordRoles.has(role.code)) {
            if (current.has(role.id)) wanted.add(role.id);
            else wanted.delete(role.id);
          }
        if (!wanted.size)
          throw new BadRequestException("Everyone needs at least one role.");
        const added = [...wanted].filter((id) => !current.has(id));
        const removed = [...current].filter((id) => !wanted.has(id));
        for (const id of added) {
          const role = byId.get(id)!;
          this.checkGrant(
            auth,
            role.baseRole ?? role.code,
            role.permissions.map(({ permission }) => permission.code),
          );
        }
        if (removed.length)
          await scoped.membershipRole.deleteMany({
            where: { membershipId, roleId: { in: removed } },
          });
        if (added.length)
          await scoped.membershipRole.createMany({
            data: added.map((roleId) => ({ schoolId, membershipId, roleId })),
          });
        const admins = await scoped.membershipRole.count({
          where: {
            isActive: true,
            role: { code: "school-admin", isActive: true },
            membership: { isActive: true },
          },
        });
        if (!admins)
          throw new ConflictException(
            "The school must keep at least one School Admin.",
          );
        const names = (ids: string[]) => ids.map((id) => byId.get(id)!.code);
        return {
          membershipId,
          added: names(added),
          removed: names(removed),
          staff: added.some((id) => kindOf(byId.get(id)!) === "staff"),
        };
      });
    await this.audit.record({
      action: "school.member_roles_changed",
      ...auditActor(auth, meta),
      detail: { ...detail, staff: undefined },
    });
    // A new staff profile: an email invite to set a password, or a note
    // for someone who already has one. Sent once per profile.
    if (detail.staff)
      await this.accounts
        .welcome(auth, [{ membershipId, kind: "staff" }], meta)
        .catch(() => undefined);
  }

  private async customRole(scoped: SchoolDb, auth: AuthContext, id: string) {
    const role = await scoped.role.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        name: true,
        baseRole: true,
        permissions: { select: { permission: { select: { code: true } } } },
      },
    });
    if (!role) throw new NotFoundException("Not found.");
    if (builtIn.has(role.code))
      throw new ForbiddenException(
        "Built-in roles keep their default permissions.",
      );
    if ((await this.ownRoleIds(scoped, auth)).has(id))
      throw new ForbiddenException("You can't change a role you hold.");
    return role;
  }

  private async setPermissions(
    scoped: SchoolDb,
    schoolId: string,
    roleId: string,
    codes: string[],
  ) {
    const permissions = await scoped.permission.findMany({
      where: { code: { in: codes as PermissionCode[] } },
      select: { id: true },
    });
    await scoped.rolePermission.deleteMany({ where: { roleId } });
    if (permissions.length)
      await scoped.rolePermission.createMany({
        data: permissions.map((permission) => ({
          schoolId,
          roleId,
          permissionId: permission.id,
        })),
      });
  }
}

export type { SchoolRole };
