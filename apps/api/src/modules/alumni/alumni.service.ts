import { Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "../../generated/prisma/client";
import { AuthService } from "../auth/auth.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { normalizePhone } from "../auth/phone";
import {
  can,
  clientSchool,
  clockOf,
  deny,
  lockSchool,
  type CareSchool,
} from "../pickup/care-support";
import { photoProblem } from "../pickup/lms/pickup-rules";
import {
  eraseAlumniProfile,
  notify,
  syncAlumniAccess,
} from "./alumni-access";
import {
  achievementFields,
  asDate,
  birthProblem,
  careerFields,
  cleanList,
  completeness,
  csvLine,
  day,
  educationFields,
  emailOk,
  employmentStatuses,
  eventResponses,
  isAdult,
  isDate,
  linkProblem,
  offers,
  opportunityKinds,
  postKinds,
  readImport,
  rule,
  staleDays,
  trimmed,
  type Capacity,
  type ImportRow,
  type OfferKey,
} from "./alumni-rules";
import { LifecycleService } from "./lifecycle.service";

const portal = "/demo/alumni";
const office = "/demo/school-admin/alumni";

const profileSelect = {
  id: true,
  membershipId: true,
  batch: true,
  dateOfBirth: true,
  adultVerifiedAt: true,
  bio: true,
  contactEmail: true,
  contactEmailVerified: true,
  contactPhone: true,
  contactPhoneVerified: true,
  city: true,
  state: true,
  country: true,
  employmentStatus: true,
  company: true,
  designation: true,
  industry: true,
  education: true,
  career: true,
  achievements: true,
  linkedin: true,
  portfolio: true,
  website: true,
  offersMentoring: true,
  offersGuestLectures: true,
  offersInternships: true,
  offersJobs: true,
  offersSchoolSupport: true,
  visibility: true,
  schoolMayContact: true,
  notifyAnnouncements: true,
  notifyEvents: true,
  notifyOpportunities: true,
  consentAt: true,
  consentWithdrawnAt: true,
  accessDeactivatedAt: true,
  suspendedAt: true,
  erasedAt: true,
  profileUpdatedAt: true,
  reminderSentAt: true,
  photo: { select: { bytes: true } },
  member: {
    select: {
      studentNumber: true,
      user: {
        select: {
          displayName: true,
          email: true,
          passwordHash: true,
          _count: { select: { schoolMemberships: true } },
          platformRole: true,
        },
      },
      exits: {
        orderBy: { effectiveOn: "desc" as const },
        select: {
          capacity: true,
          reason: true,
          effectiveOn: true,
          lastPosition: true,
          reversedAt: true,
        },
      },
      roles: {
        where: { role: { code: "alumni" } },
        select: {
          id: true,
          isActive: true,
          invitedAt: true,
          confirmationRequestedAt: true,
        },
      },
    },
  },
} satisfies Prisma.AlumniProfileSelect;

type Row = Prisma.AlumniProfileGetPayload<{ select: typeof profileSelect }>;

/** Fields the alumnus (or a guardian, for a minor) edits. */
export type ProfileInput = Partial<{
  bio: string;
  contactEmail: string;
  contactPhone: string;
  city: string;
  state: string;
  country: string;
  employmentStatus: string;
  company: string;
  designation: string;
  industry: string;
  education: unknown;
  career: unknown;
  achievements: unknown;
  linkedin: string;
  portfolio: string;
  website: string;
  offersMentoring: boolean;
  offersGuestLectures: boolean;
  offersInternships: boolean;
  offersJobs: boolean;
  offersSchoolSupport: boolean;
  visibility: string;
  schoolMayContact: boolean;
  notifyAnnouncements: boolean;
  notifyEvents: boolean;
  notifyOpportunities: boolean;
}>;

export type DirectoryQuery = Partial<{
  q: string;
  batch: string;
  type: string;
  location: string;
  education: string;
  industry: string;
  employer: string;
  offer: string;
  account: string;
  page: string;
  pageSize: string;
}>;

const consented = (row: Row) => !!row.consentAt && !row.consentWithdrawnAt;
const openExits = (row: Row) => row.member.exits.filter((exit) => !exit.reversedAt);
const typesOf = (row: Row) =>
  [...new Set(openExits(row).map((exit) => exit.capacity))] as Capacity[];
const has = (value: string, needle: string) =>
  value.toLowerCase().includes(needle.toLowerCase());

/** Where an alumnus stands with signing in (account management). */
function accountOf(row: Row) {
  const role = row.member.roles[0];
  if (row.erasedAt) return "erased";
  if (!openExits(row).length) return "rejoined";
  if (!row.adultVerifiedAt) return "guardian-managed";
  if (row.suspendedAt) return "suspended";
  if (row.accessDeactivatedAt) return "deactivated";
  if (role?.confirmationRequestedAt) return "awaiting-acceptance";
  if (row.member.user.passwordHash) return "active";
  if (role?.invitedAt) return "invited";
  return row.member.user.email || row.member.studentNumber
    ? "not-invited"
    : "no-sign-in-details";
}

function completenessOf(row: Row) {
  return completeness({
    photo: !!row.photo,
    bio: row.bio,
    city: row.city,
    country: row.country,
    employmentStatus: row.employmentStatus,
    education: row.education,
    company: row.company,
    linkedin: row.linkedin,
    portfolio: row.portfolio,
    website: row.website,
    contactVerified: !!(row.contactEmailVerified || row.contactPhoneVerified),
    achievements: row.achievements,
  });
}

/** The self-reported part, as its owner sees it. */
function selfReported(row: Row) {
  return {
    bio: row.bio,
    contactEmail: row.contactEmail,
    contactEmailVerified: !!row.contactEmailVerified,
    contactPhone: row.contactPhone,
    contactPhoneVerified: !!row.contactPhoneVerified,
    city: row.city,
    state: row.state,
    country: row.country,
    employmentStatus: row.employmentStatus,
    company: row.company,
    designation: row.designation,
    industry: row.industry,
    education: row.education,
    career: row.career,
    achievements: row.achievements,
    linkedin: row.linkedin,
    portfolio: row.portfolio,
    website: row.website,
    offers: {
      mentoring: row.offersMentoring,
      "guest-lectures": row.offersGuestLectures,
      internships: row.offersInternships,
      jobs: row.offersJobs,
      "school-support": row.offersSchoolSupport,
    },
  };
}

/** Institutional facts the school always holds (no consent needed). */
function record(row: Row) {
  const exits = openExits(row);
  return {
    id: row.id,
    member: row.membershipId,
    name: row.member.user.displayName,
    types: typesOf(row),
    batch: row.batch,
    lastPosition: exits[0]?.lastPosition ?? "",
    reason: exits[0]?.reason ?? "",
    exitedOn: exits[0] ? day(exits[0].effectiveOn) : "",
    guardianManaged: !row.adultVerifiedAt,
    account: accountOf(row),
    consent: consented(row),
    visibility: row.visibility,
    profileUpdatedAt: row.profileUpdatedAt?.toISOString() ?? null,
    reminderSentAt: row.reminderSentAt?.toISOString() ?? null,
    completeness: completenessOf(row),
  };
}

/**
 * The school's view of one alumnus: the record, plus their self-reported
 * profile only while they (or a guardian) consent; their personal contact
 * details only when they allow the school to contact them.
 */
function adminView(row: Row) {
  const shared = consented(row) && !row.erasedAt;
  const mine = selfReported(row);
  return {
    ...record(row),
    selfReported: shared
      ? {
          ...mine,
          contactEmail:
            row.schoolMayContact && row.contactEmailVerified ? mine.contactEmail : "",
          contactPhone:
            row.schoolMayContact && row.contactPhoneVerified ? mine.contactPhone : "",
        }
      : null,
    schoolMayContact: shared && row.schoolMayContact,
  };
}

@Injectable()
export class AlumniService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly lifecycle: LifecycleService,
  ) {}

  private async rows(scoped: SchoolDb, where: Prisma.AlumniProfileWhereInput = {}) {
    return scoped.alumniProfile.findMany({
      where,
      orderBy: [{ batch: "desc" }, { createdAt: "asc" }],
      select: profileSelect,
    });
  }

  private async row(scoped: SchoolDb, where: Prisma.AlumniProfileWhereInput) {
    const found = await scoped.alumniProfile.findFirst({ where, select: profileSelect });
    if (!found) throw new NotFoundException("Not found.");
    return found;
  }

  private isOffice(auth: AuthContext) {
    return auth.role === "school-admin" || !!auth.support;
  }

  private office(auth: AuthContext, ...codes: string[]) {
    if (!this.isOffice(auth) || !can(auth, ...codes)) deny();
  }

  // ---------- School Admin: directory, statistics, detail ----------

  async directory(auth: AuthContext, query: DirectoryQuery) {
    await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.read");
    const all = (await this.rows(this.prisma.forRequest(auth))).filter(
      (row) => !row.erasedAt || openExits(row).length,
    );
    const offer = query.offer as OfferKey | undefined;
    const filtered = all.filter((row) => {
      const shared = consented(row);
      const text = (value: string | undefined, fields: string[]) =>
        !value || (shared && fields.some((field) => has(field, value)));
      const education = Array.isArray(row.education)
        ? (row.education as Record<string, string>[]).flatMap((item) => [
            item.institution ?? "",
            item.qualification ?? "",
            item.field ?? "",
          ])
        : [];
      return (
        (!query.q || has(row.member.user.displayName, query.q)) &&
        (!query.batch || row.batch === query.batch) &&
        (!query.type || typesOf(row).includes(query.type as Capacity)) &&
        text(query.location, [row.city, row.state, row.country]) &&
        text(query.education, education) &&
        text(query.industry, [row.industry]) &&
        text(query.employer, [row.company]) &&
        (!offer || (offer in offers && shared && !!row[offers[offer]])) &&
        (!query.account || accountOf(row) === query.account)
      );
    });
    const pageSize = Math.min(Math.max(Number(query.pageSize) || 20, 5), 50);
    const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const page = Math.min(Math.max(Number(query.page) || 1, 1), pages);
    return {
      total: filtered.length,
      page,
      pages,
      pageSize,
      batches: [...new Set(all.map((row) => row.batch).filter(Boolean))].sort().reverse(),
      rows: filtered
        .slice((page - 1) * pageSize, page * pageSize)
        .map((row) => {
          const view = adminView(row);
          return {
            ...record(row),
            city: view.selfReported?.city ?? "",
            country: view.selfReported?.country ?? "",
            company: view.selfReported?.company ?? "",
            designation: view.selfReported?.designation ?? "",
            industry: view.selfReported?.industry ?? "",
          };
        }),
    };
  }

  async stats(auth: AuthContext) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.read");
    const today = clockOf(school).today;
    const rows = (await this.rows(this.prisma.forRequest(auth))).filter(
      (row) => openExits(row).length && !row.erasedAt,
    );
    const shared = rows.filter(consented);
    const tally = (values: string[]) =>
      Object.entries(
        values.reduce<Record<string, number>>((acc, value) => {
          if (value) acc[value] = (acc[value] ?? 0) + 1;
          return acc;
        }, {}),
      )
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    const stale = new Date(asDate(today).getTime() - staleDays * 86_400_000);
    return {
      total: rows.length,
      students: rows.filter((row) => typesOf(row).includes("student")).length,
      staff: rows.filter((row) => typesOf(row).includes("staff")).length,
      guardianManaged: rows.filter((row) => !row.adultVerifiedAt).length,
      signedUp: rows.filter((row) => accountOf(row) === "active").length,
      consented: shared.length,
      outOfDate: rows.filter(
        (row) => !row.profileUpdatedAt || row.profileUpdatedAt < stale,
      ).length,
      averageCompleteness: rows.length
        ? Math.round(
            rows.reduce((sum, row) => sum + completenessOf(row).percent, 0) /
              rows.length,
          )
        : 0,
      // Self-reported distributions count only those who consent.
      byIndustry: tally(shared.map((row) => row.industry)).slice(0, 12),
      byEmployer: tally(shared.map((row) => row.company)).slice(0, 12),
      byEmployment: tally(shared.map((row) => row.employmentStatus)),
      byCountry: tally(shared.map((row) => row.country)).slice(0, 12),
      byBatch: tally(rows.map((row) => row.batch)).sort((a, b) =>
        b.label.localeCompare(a.label),
      ),
      contributions: Object.entries(offers).map(([key, column]) => ({
        label: key,
        count: shared.filter((row) => row[column]).length,
      })),
    };
  }

  async detail(auth: AuthContext, id: string) {
    await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.read");
    const scoped = this.prisma.forRequest(auth);
    const row = await this.row(scoped, { id });
    const [responses, offered] = await Promise.all([
      scoped.alumniPostResponse.findMany({
        where: { profileId: id },
        select: { response: true, post: { select: { title: true } } },
      }),
      scoped.alumniOpportunityResponse.findMany({
        where: { profileId: id },
        select: { status: true, opportunity: { select: { title: true } } },
      }),
    ]);
    const shared = consented(row) && !row.erasedAt;
    return {
      ...adminView(row),
      photo: shared ? await this.photoOf(scoped, id) : "",
      dateOfBirth: row.dateOfBirth ? day(row.dateOfBirth) : "",
      history: row.member.exits.map((exit) => ({
        capacity: exit.capacity,
        reason: exit.reason,
        effectiveOn: day(exit.effectiveOn),
        lastPosition: exit.lastPosition,
        rejoined: !!exit.reversedAt,
      })),
      events: shared
        ? responses.map((item) => ({ title: item.post.title, response: item.response }))
        : [],
      opportunities: shared
        ? offered.map((item) => ({ title: item.opportunity.title, status: item.status }))
        : [],
    };
  }

  private async photoOf(scoped: SchoolDb, profileId: string) {
    const photo = await scoped.alumniPhoto.findFirst({
      where: { profileId },
      select: { data: true },
    });
    return photo?.data ?? "";
  }

  // ---------- School Admin: account management ----------

  /** Verifies an alumnus is an adult (from their date of birth). */
  async verifyAdult(
    auth: AuthContext,
    id: string,
    dateOfBirth: string,
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const today = clockOf(school).today;
    const problem = birthProblem(dateOfBirth, today);
    rule(!problem, problem);
    rule(
      isAdult(dateOfBirth, today),
      "They are under 18, so their profile stays guardian-managed.",
    );
    const scoped = this.prisma.forRequest(auth);
    const membershipId = await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "alumni");
      const row = await work.alumniProfile.findFirst({
        where: { id },
        select: { membershipId: true, adultVerifiedAt: true },
      });
      if (!row) throw new NotFoundException("Not found.");
      rule(!row.adultVerifiedAt, "Already verified as an adult.");
      await work.alumniProfile.update({
        where: { id },
        data: {
          dateOfBirth: asDate(dateOfBirth),
          adultVerifiedAt: new Date(),
          adultVerifiedBy: auth.membershipId,
        },
      });
      const access = await syncAlumniAccess(work, school.id, row.membershipId);
      if (access.opened)
        await notify(work, school.id, {
          recipient: row.membershipId,
          role: "alumni",
          event: "adult:" + id,
          title: "Your alumni profile is now yours",
          body: "Sign in to review your alumni profile and choose what you share.",
          href: portal,
          context: id,
        });
      return row.membershipId;
    });
    await this.audit.record({
      action: "alumni.adult_verified",
      ...auditActor(auth, meta),
      detail: { profile: id, member: membershipId },
    });
    return this.detail(auth, id);
  }

  /**
   * Invites an adult alumnus to sign in: an email setup link (proves they
   * own the address), or a school-issued code for their student number,
   * handed over after the office checks their identity. Never automatic.
   */
  async invite(auth: AuthContext, id: string, meta: RequestMeta) {
    const school = await this.schoolCard(auth);
    this.office(auth, "alumni.manage");
    const scoped = this.prisma.forRequest(auth);
    const row = await this.row(scoped, { id });
    const state = accountOf(row);
    rule(
      ["not-invited", "invited"].includes(state),
      state === "active"
        ? "They already sign in."
        : state === "guardian-managed"
          ? "Verify they are 18 or over first."
          : state === "no-sign-in-details"
            ? "They have no email address or student number to sign in with."
            : "Their alumni access isn't open.",
    );
    const role = row.member.roles[0];
    let code = "";
    if (row.member.user.email) {
      const userId = (
        await scoped.schoolMembership.findFirstOrThrow({
          where: { id: row.membershipId },
          select: { userId: true },
        })
      ).userId;
      await this.auth.inviteStaff({ userId, school, roleName: "Alumni" });
    } else {
      const { userId } = await scoped.schoolMembership.findFirstOrThrow({
        where: { id: row.membershipId },
        select: { userId: true },
      });
      code = await this.auth.activationCode(userId, school.id);
    }
    await scoped.membershipRole.updateMany({
      where: { id: role.id },
      data: { invitedAt: new Date() },
    });
    await this.audit.record({
      action: code ? "alumni.activation_code_issued" : "alumni.invited",
      ...auditActor(auth, meta),
      detail: { profile: id },
    });
    return {
      sent: !code,
      code,
      studentNumber: code ? (row.member.studentNumber ?? "") : "",
    };
  }

  /** Suspends or restores an alumnus's access (and clears their own switch-off). */
  async setAccess(
    auth: AuthContext,
    id: string,
    active: boolean,
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const scoped = this.prisma.forRequest(auth);
    await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "alumni");
      const row = await work.alumniProfile.findFirst({
        where: { id },
        select: { membershipId: true },
      });
      if (!row) throw new NotFoundException("Not found.");
      await work.alumniProfile.update({
        where: { id },
        data: active
          ? { suspendedAt: null, accessDeactivatedAt: null, erasedAt: null }
          : { suspendedAt: new Date() },
      });
      await syncAlumniAccess(work, school.id, row.membershipId);
    });
    await this.audit.record({
      action: active ? "alumni.access_restored" : "alumni.access_suspended",
      ...auditActor(auth, meta),
      detail: { profile: id },
    });
    return this.detail(auth, id);
  }

  /** In-app reminders to update a profile (adults with open access only). */
  async remind(auth: AuthContext, ids: string[] | undefined, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const today = clockOf(school).today;
    const stale = new Date(asDate(today).getTime() - staleDays * 86_400_000);
    const scoped = this.prisma.forRequest(auth);
    const rows = (await this.rows(scoped)).filter((row) =>
      ids?.length
        ? ids.includes(row.id)
        : !row.profileUpdatedAt || row.profileUpdatedAt < stale,
    );
    let sent = 0;
    for (const row of rows) {
      if (!row.member.roles[0]?.isActive) continue;
      await notify(scoped, school.id, {
        recipient: row.membershipId,
        role: "alumni",
        event: "reminder:" + row.id + ":" + today,
        title: "Please update your alumni profile",
        body:
          "Keep your " +
          school.name +
          " alumni profile current: your city, work or studies, and how you'd like to help.",
        href: portal,
        context: row.id,
      });
      await scoped.alumniProfile.update({
        where: { id: row.id },
        data: { reminderSentAt: new Date() },
      });
      sent += 1;
    }
    await this.audit.record({
      action: "alumni.reminders_sent",
      ...auditActor(auth, meta),
      detail: { sent, skipped: rows.length - sent },
    });
    return { sent, skipped: rows.length - sent };
  }

  /**
   * The filtered directory as CSV. Self-reported columns only for those who
   * consent; personal contact details only for those who allow the school
   * to contact them. Audited (counts and filters, never the data).
   */
  async exportCsv(auth: AuthContext, query: DirectoryQuery, meta: RequestMeta) {
    await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.export");
    const ids = new Set((await this.allMatching(auth, query)).map((row) => row.id));
    const rows = (await this.rows(this.prisma.forRequest(auth))).filter((row) =>
      ids.has(row.id),
    );
    const lines = [
      csvLine([
        "Name",
        "Type",
        "Batch",
        "Last class or role",
        "Exit",
        "Guardian-managed",
        "City",
        "State",
        "Country",
        "Employment",
        "Company",
        "Designation",
        "Industry",
        "Mentoring",
        "Guest lectures",
        "Internships",
        "Jobs",
        "School support",
        "Email (shared)",
        "Mobile (shared)",
        "Profile last updated",
      ]),
      ...rows.map((row) => {
        const view = adminView(row);
        const mine = view.selfReported;
        const yes = (value: boolean | undefined) => (value ? "Yes" : "");
        return csvLine([
          view.name,
          view.types.join(" and "),
          view.batch,
          view.lastPosition,
          view.reason,
          view.guardianManaged ? "Yes" : "",
          mine?.city,
          mine?.state,
          mine?.country,
          mine?.employmentStatus,
          mine?.company,
          mine?.designation,
          mine?.industry,
          yes(mine?.offers.mentoring),
          yes(mine?.offers["guest-lectures"]),
          yes(mine?.offers.internships),
          yes(mine?.offers.jobs),
          yes(mine?.offers["school-support"]),
          mine?.contactEmail,
          mine?.contactPhone,
          view.profileUpdatedAt ? view.profileUpdatedAt.slice(0, 10) : "",
        ]);
      }),
    ];
    await this.audit.record({
      action: "alumni.exported",
      ...auditActor(auth, meta),
      detail: {
        rows: rows.length,
        filters: Object.fromEntries(
          Object.entries(query).filter(([key, value]) => value && key !== "page"),
        ) as Prisma.InputJsonObject,
      },
    });
    return { filename: "alumni.csv", csv: lines.join("\r\n") + "\r\n" };
  }

  private async allMatching(auth: AuthContext, query: DirectoryQuery) {
    const first = await this.directory(auth, { ...query, page: "1", pageSize: "50" });
    const rows = [...first.rows];
    for (let page = 2; page <= first.pages; page += 1)
      rows.push(
        ...(await this.directory(auth, { ...query, page: String(page), pageSize: "50" }))
          .rows,
      );
    return rows;
  }

  private async schoolCard(auth: AuthContext) {
    await clientSchool(this.prisma, auth);
    return this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: { id: true, name: true, code: true, slug: true, timeZone: true },
    });
  }

  // ---------- School Admin: CSV import of historical alumni ----------

  /** Checks a file against this school's records: nothing is saved. */
  async importPreview(auth: AuthContext, csv: string) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const rows = await this.checkImport(
      this.prisma.forRequest(auth),
      school,
      readImport(csv, clockOf(school).today),
    );
    return {
      rows,
      ready: rows.filter((row) => !row.problems.length).length,
      blocked: rows.filter((row) => row.problems.length).length,
    };
  }

  private async checkImport(scoped: SchoolDb, school: CareSchool, rows: ImportRow[]) {
    const emails = rows.map((row) => row.email).filter(Boolean);
    const numbers = rows.map((row) => row.studentNumber).filter(Boolean);
    const [accounts, numbered, existing] = await Promise.all([
      this.prisma.db.user.findMany({
        where: { email: { in: emails } },
        select: {
          email: true,
          passwordHash: true,
          phoneVerifiedAt: true,
          schoolMemberships: {
            where: { schoolId: school.id },
            select: { id: true },
          },
        },
      }),
      scoped.schoolMembership.findMany({
        where: { studentNumber: { in: numbers, mode: "insensitive" } },
        select: { studentNumber: true },
      }),
      scoped.alumniProfile.findMany({
        select: { batch: true, member: { select: { user: { select: { displayName: true } } } } },
      }),
    ]);
    const seen = new Map<string, number>();
    for (const row of rows) {
      const keys = [
        row.email && "e:" + row.email,
        row.studentNumber && "n:" + row.studentNumber.toLowerCase(),
        row.phone && "p:" + row.phone,
      ].filter(Boolean) as string[];
      for (const key of keys) {
        if (seen.has(key))
          row.problems.push("Same details as line " + seen.get(key) + " in this file.");
        else seen.set(key, row.line);
      }
      const account = accounts.find((item) => item.email === row.email);
      if (account?.schoolMemberships.length)
        row.problems.push(
          "Already in this school: record their exit from Exits & graduation instead.",
        );
      else if (account) {
        if (!account.passwordHash && !account.phoneVerifiedAt)
          row.problems.push(
            "This email belongs to an LessonBox account that hasn't been activated. Leave the email out or ask them to activate it.",
          );
        else
          row.warnings.push(
            "This email has an LessonBox account: the alumni profile opens once its owner accepts it.",
          );
      }
      if (
        row.studentNumber &&
        numbered.some(
          (item) => item.studentNumber?.toLowerCase() === row.studentNumber.toLowerCase(),
        )
      )
        row.problems.push("This student number is already used in this school.");
      if (
        existing.some(
          (item) =>
            item.batch === row.batch &&
            item.member.user.displayName.toLowerCase() === row.name.toLowerCase(),
        )
      )
        row.warnings.push("Possible duplicate: an alumnus with this name and batch exists.");
    }
    return rows;
  }

  /**
   * Imports the file after its preview was confirmed. All or nothing: any
   * row with a problem stops it. Imported people get no access until the
   * school verifies and invites them.
   */
  async importConfirm(auth: AuthContext, csv: string, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const today = clockOf(school).today;
    const scoped = this.prisma.forRequest(auth);
    const created = await scoped.$transaction(
      async (tx) => {
        const work = tx as unknown as SchoolDb;
        await lockSchool(work, school.id, "lifecycle");
        const rows = await this.checkImport(work, school, readImport(csv, today));
        const blocked = rows.filter((row) => row.problems.length);
        rule(
          !blocked.length,
          "Fix the rows with problems first (lines " +
            blocked.map((row) => row.line).join(", ") +
            ").",
        );
        let count = 0;
        for (const row of rows) {
          const account = row.email
            ? await work.user.findUnique({
                where: { email: row.email },
                select: { id: true },
              })
            : null;
          const userId =
            account?.id ??
            (
              await work.user.create({
                data: { displayName: row.name, email: row.email || null },
                select: { id: true },
              })
            ).id;
          const member = await work.schoolMembership.create({
            data: {
              schoolId: school.id,
              userId,
              isActive: true,
              studentNumber: row.studentNumber || null,
            },
            select: { id: true },
          });
          await work.memberExit.create({
            data: {
              schoolId: school.id,
              membershipId: member.id,
              capacity: row.type,
              reason: row.reason,
              effectiveOn: asDate(row.batch + "-03-31" <= today ? row.batch + "-03-31" : today),
              lastPosition: row.lastPosition,
              source: "import",
              recordedByMembershipId: auth.membershipId,
            },
          });
          await this.lifecycle.ensureProfile(work, school, auth, {
            member: member.id,
            capacity: row.type,
            batch: row.batch,
            dateOfBirth: row.dateOfBirth || undefined,
            confirmFirst: !!account,
          });
          if (row.phone)
            await work.alumniProfile.update({
              where: {
                schoolId_membershipId: { schoolId: school.id, membershipId: member.id },
              },
              data: { contactPhone: row.phone },
            });
          count += 1;
        }
        return count;
      },
      { timeout: 60_000 },
    );
    await this.audit.record({
      action: "alumni.imported",
      ...auditActor(auth, meta),
      detail: { rows: created },
    });
    return { imported: created };
  }

  // ---------- School Admin: posts (announcements, events, reunions) ----------

  async posts(auth: AuthContext) {
    await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.read");
    const scoped = this.prisma.forRequest(auth);
    const [posts, opportunities] = await Promise.all([
      scoped.alumniPost.findMany({
        orderBy: { createdAt: "desc" },
        include: { responses: { select: { response: true } } },
      }),
      scoped.alumniOpportunity.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          responses: {
            select: {
              profileId: true,
              message: true,
              status: true,
              createdAt: true,
              profile: {
                select: {
                  batch: true,
                  member: { select: { user: { select: { displayName: true } } } },
                },
              },
            },
          },
        },
      }),
    ]);
    return {
      posts: posts.map((post) => ({
        ...this.postShape(post),
        responses: Object.fromEntries(
          eventResponses.map((value) => [
            value,
            post.responses.filter((item) => item.response === value).length,
          ]),
        ),
      })),
      opportunities: opportunities.map((item) => ({
        ...this.opportunityShape(item),
        responses: item.responses.map((response) => ({
          profile: response.profileId,
          name: response.profile.member.user.displayName,
          batch: response.profile.batch,
          message: response.message,
          status: response.status,
          at: response.createdAt.toISOString(),
        })),
      })),
    };
  }

  private postShape(post: {
    id: string;
    kind: string;
    title: string;
    body: string;
    eventDate: Date | null;
    eventTime: string;
    location: string;
    batches: unknown;
    status: string;
    publishedAt: Date | null;
  }) {
    return {
      id: post.id,
      kind: post.kind,
      title: post.title,
      body: post.body,
      eventDate: post.eventDate ? day(post.eventDate) : "",
      eventTime: post.eventTime,
      location: post.location,
      batches: Array.isArray(post.batches) ? (post.batches as string[]) : [],
      status: post.status,
      publishedAt: post.publishedAt?.toISOString() ?? null,
    };
  }

  private opportunityShape(item: {
    id: string;
    kind: string;
    title: string;
    details: string;
    closesOn: Date | null;
    status: string;
  }) {
    return {
      id: item.id,
      kind: item.kind,
      title: item.title,
      details: item.details,
      closesOn: item.closesOn ? day(item.closesOn) : "",
      status: item.status,
    };
  }

  private postData(input: {
    kind: string;
    title: string;
    body: string;
    eventDate?: string;
    eventTime?: string;
    location?: string;
    batches?: string[];
  }) {
    rule((postKinds as readonly string[]).includes(input.kind), "Choose a kind of post.");
    const title = trimmed(input.title, 200);
    const body = trimmed(input.body, 4000);
    rule(title.length >= 3, "Give it a title.");
    rule(body.length >= 3, "Add the details.");
    const event = input.kind !== "announcement";
    if (event) rule(isDate(input.eventDate ?? ""), "Choose the event date.");
    const time = input.eventTime ?? "";
    rule(!time || /^([01]\d|2[0-3]):[0-5]\d$/.test(time), "Enter the time as HH:MM.");
    const batches = [...new Set((input.batches ?? []).map((item) => item.trim()))];
    rule(batches.every((item) => /^\d{4}$/.test(item)), "Batches are years, e.g. 2016.");
    return {
      kind: input.kind,
      title,
      body,
      eventDate: event ? asDate(input.eventDate!) : null,
      eventTime: event ? time : "",
      location: event ? trimmed(input.location, 200) : "",
      batches,
    };
  }

  async createPost(auth: AuthContext, input: Parameters<AlumniService["postData"]>[0]) {
    await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const data = this.postData(input);
    const scoped = this.prisma.forRequest(auth);
    await scoped.alumniPost.create({
      data: {
        ...data,
        schoolId: auth.schoolId!,
        status: "Draft",
        createdByMembershipId: auth.membershipId,
      },
    });
    return this.posts(auth);
  }

  async updatePost(
    auth: AuthContext,
    id: string,
    input: Parameters<AlumniService["postData"]>[0],
  ) {
    await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const data = this.postData(input);
    const scoped = this.prisma.forRequest(auth);
    const post = await scoped.alumniPost.findFirst({ where: { id }, select: { status: true } });
    if (!post) throw new NotFoundException("Not found.");
    rule(post.status !== "Cancelled", "This post was cancelled.");
    await scoped.alumniPost.update({ where: { id }, data });
    return this.posts(auth);
  }

  /** Publishes a post and notifies the alumni it is for (their choices apply). */
  async setPostStatus(
    auth: AuthContext,
    id: string,
    status: "Published" | "Cancelled",
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const scoped = this.prisma.forRequest(auth);
    const post = await scoped.alumniPost.findFirst({ where: { id } });
    if (!post) throw new NotFoundException("Not found.");
    rule(
      status === "Published" ? post.status === "Draft" : post.status !== "Cancelled",
      status === "Published" ? "Only a draft can be published." : "Already cancelled.",
    );
    await scoped.alumniPost.update({
      where: { id },
      data: { status, ...(status === "Published" ? { publishedAt: new Date() } : {}) },
    });
    const batches = Array.isArray(post.batches) ? (post.batches as string[]) : [];
    const recipients = await this.audience(scoped, (row) =>
      (!batches.length || batches.includes(row.batch)) &&
      (post.kind === "announcement" ? row.notifyAnnouncements : row.notifyEvents),
    );
    const label = post.kind === "reunion" ? "Reunion" : post.kind === "event" ? "Alumni event" : "Alumni announcement";
    for (const row of recipients)
      await notify(scoped, school.id, {
        recipient: row.membershipId,
        role: "alumni",
        event: "post:" + id + ":" + status,
        title: (status === "Cancelled" ? "Cancelled: " : label + ": ") + post.title,
        body: post.body.slice(0, 300),
        href: portal + "/alumni-events",
        context: row.id,
      });
    return this.posts(auth);
  }

  /** Adults with open alumni access who match. */
  private async audience(
    scoped: SchoolDb,
    match: (row: {
      id: string;
      membershipId: string;
      batch: string;
      notifyAnnouncements: boolean;
      notifyEvents: boolean;
      notifyOpportunities: boolean;
    }) => boolean,
  ) {
    const rows = await scoped.alumniProfile.findMany({
      where: {
        member: { roles: { some: { isActive: true, role: { code: "alumni" } } } },
      },
      select: {
        id: true,
        membershipId: true,
        batch: true,
        notifyAnnouncements: true,
        notifyEvents: true,
        notifyOpportunities: true,
      },
    });
    return rows.filter(match);
  }

  // ---------- School Admin: opportunities ----------

  private opportunityData(input: { kind: string; title: string; details: string; closesOn?: string }) {
    rule(
      (opportunityKinds as readonly string[]).includes(input.kind),
      "Choose a kind of opportunity.",
    );
    const title = trimmed(input.title, 200);
    const details = trimmed(input.details, 4000);
    rule(title.length >= 3, "Give it a title.");
    rule(details.length >= 3, "Add the details.");
    rule(!input.closesOn || isDate(input.closesOn), "Choose a valid closing date.");
    return { kind: input.kind, title, details, closesOn: input.closesOn ? asDate(input.closesOn) : null };
  }

  async createOpportunity(
    auth: AuthContext,
    input: { kind: string; title: string; details: string; closesOn?: string },
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const scoped = this.prisma.forRequest(auth);
    const data = this.opportunityData(input);
    const row = await scoped.alumniOpportunity.create({
      data: { ...data, schoolId: school.id, status: "Open", createdByMembershipId: auth.membershipId },
      select: { id: true },
    });
    const column = {
      mentoring: "offersMentoring",
      "guest-lecture": "offersGuestLectures",
      internship: "offersInternships",
      job: "offersJobs",
      "school-support": "offersSchoolSupport",
    }[data.kind] as (typeof offers)[OfferKey];
    // Alumni who opted in to this kind of help hear about it first.
    const keen = new Set(
      (
        await scoped.alumniProfile.findMany({
          where: { [column]: true, consentAt: { not: null }, consentWithdrawnAt: null },
          select: { id: true },
        })
      ).map((item) => item.id),
    );
    const recipients = await this.audience(scoped, (item) => item.notifyOpportunities && keen.has(item.id));
    for (const item of recipients)
      await notify(scoped, school.id, {
        recipient: item.membershipId,
        role: "alumni",
        event: "opportunity:" + row.id,
        title: "The school would value your help: " + data.title,
        body: data.details.slice(0, 300),
        href: portal + "/alumni-opportunities",
        context: item.id,
      });
    return this.posts(auth);
  }

  async updateOpportunity(
    auth: AuthContext,
    id: string,
    input: { kind: string; title: string; details: string; closesOn?: string; status?: string },
  ) {
    await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    const scoped = this.prisma.forRequest(auth);
    const data = this.opportunityData(input);
    rule(!input.status || ["Open", "Closed"].includes(input.status), "Choose Open or Closed.");
    const { count } = await scoped.alumniOpportunity.updateMany({
      where: { id },
      data: { ...data, ...(input.status ? { status: input.status } : {}) },
    });
    if (!count) throw new NotFoundException("Not found.");
    return this.posts(auth);
  }

  /** The office accepts or declines an alumnus's offer to help. */
  async decideResponse(
    auth: AuthContext,
    opportunityId: string,
    profileId: string,
    status: "Accepted" | "Declined",
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.office(auth, "alumni.manage");
    rule(status === "Accepted" || status === "Declined", "Choose Accepted or Declined.");
    const scoped = this.prisma.forRequest(auth);
    const response = await scoped.alumniOpportunityResponse.findFirst({
      where: { opportunityId, profileId },
      select: {
        status: true,
        opportunity: { select: { title: true } },
        profile: { select: { membershipId: true } },
      },
    });
    if (!response) throw new NotFoundException("Not found.");
    rule(response.status !== "Withdrawn", "They withdrew this offer.");
    await scoped.alumniOpportunityResponse.updateMany({
      where: { opportunityId, profileId },
      data: { status },
    });
    await notify(scoped, school.id, {
      recipient: response.profile.membershipId,
      role: "alumni",
      event: "offer:" + opportunityId + ":" + profileId + ":" + status,
      title:
        status === "Accepted"
          ? "The school accepted your offer: " + response.opportunity.title
          : "Update on your offer: " + response.opportunity.title,
      body:
        status === "Accepted"
          ? "The school office will contact you through the details you share with them."
          : "Thank you for offering. The school has made other arrangements this time.",
      href: portal + "/alumni-opportunities",
      context: profileId,
    });
    return this.posts(auth);
  }

  // ---------- The alumnus: their own portal ----------

  private async mine(auth: AuthContext) {
    if (auth.role !== "alumni" || !auth.membershipId || !can(auth, "alumni.self")) deny();
    const scoped = this.prisma.forRequest(auth);
    return { scoped, row: await this.row(scoped, { membershipId: auth.membershipId }) };
  }

  async me(auth: AuthContext) {
    const school = await clientSchool(this.prisma, auth);
    const { scoped, row } = await this.mine(auth);
    const today = clockOf(school).today;
    const [posts, opportunities, myPosts, myOffers, photo] = await Promise.all([
      scoped.alumniPost.findMany({
        where: { status: { in: ["Published", "Cancelled"] } },
        orderBy: [{ eventDate: "asc" }, { publishedAt: "desc" }],
      }),
      scoped.alumniOpportunity.findMany({
        where: { status: "Open" },
        orderBy: { createdAt: "desc" },
      }),
      scoped.alumniPostResponse.findMany({
        where: { profileId: row.id },
        select: { postId: true, response: true },
      }),
      scoped.alumniOpportunityResponse.findMany({
        where: { profileId: row.id },
        select: { opportunityId: true, status: true, message: true },
      }),
      this.photoOf(scoped, row.id),
    ]);
    return {
      today,
      school: school.name,
      profile: {
        ...record(row),
        ...selfReported(row),
        photo,
        visibility: row.visibility,
        schoolMayContact: row.schoolMayContact,
        notify: {
          announcements: row.notifyAnnouncements,
          events: row.notifyEvents,
          opportunities: row.notifyOpportunities,
        },
        consentAt: row.consentAt?.toISOString() ?? null,
        consentWithdrawnAt: row.consentWithdrawnAt?.toISOString() ?? null,
        signInEmail: row.member.user.email ?? "",
        canUseForSignIn:
          row.member.user._count.schoolMemberships === 1 && !row.member.user.platformRole,
      },
      posts: posts
        .filter((post) => {
          const batches = Array.isArray(post.batches) ? (post.batches as string[]) : [];
          return !batches.length || batches.includes(row.batch);
        })
        .map((post) => ({
          ...this.postShape(post),
          myResponse: myPosts.find((item) => item.postId === post.id)?.response ?? "",
          past: !!post.eventDate && day(post.eventDate) < today,
        })),
      opportunities: opportunities
        .filter((item) => !item.closesOn || day(item.closesOn) >= today)
        .map((item) => {
          const offer = myOffers.find((response) => response.opportunityId === item.id);
          return {
            ...this.opportunityShape(item),
            myStatus: offer?.status ?? "",
            myMessage: offer?.message ?? "",
          };
        }),
    };
  }

  /** Saves self-reported fields (needs consent). Contact changes need a new code. */
  private async save(
    scoped: SchoolDb,
    row: Row,
    input: ProfileInput,
    who: "self" | "guardian",
  ) {
    rule(consented(row), "Agree to the school keeping your alumni profile first.");
    rule(!row.erasedAt || who === "self", "This profile was erased.");
    const text = (key: keyof ProfileInput, max: number) =>
      input[key] === undefined ? undefined : trimmed(input[key], max);
    const data: Prisma.AlumniProfileUpdateInput = {};
    const set = (key: string, value: unknown) => {
      if (value !== undefined) (data as Record<string, unknown>)[key] = value;
    };
    set("bio", text("bio", 2000));
    set("city", text("city", 80));
    set("state", text("state", 80));
    set("country", text("country", 80));
    if (input.education !== undefined)
      set("education", cleanList(input.education, educationFields, 10));
    if (input.achievements !== undefined)
      set("achievements", cleanList(input.achievements, achievementFields, 20));
    set("notifyAnnouncements", input.notifyAnnouncements);
    set("notifyEvents", input.notifyEvents);
    // A guardian keeps a minor's profile private and simple.
    if (who === "self") {
      if (input.employmentStatus !== undefined) {
        rule(
          (employmentStatuses as readonly string[]).includes(input.employmentStatus),
          "Choose an employment status.",
        );
        set("employmentStatus", input.employmentStatus);
      }
      set("company", text("company", 120));
      set("designation", text("designation", 120));
      set("industry", text("industry", 60));
      if (input.career !== undefined) set("career", cleanList(input.career, careerFields, 15));
      for (const key of ["linkedin", "portfolio", "website"] as const) {
        const value = text(key, 300);
        if (value !== undefined) {
          const problem = linkProblem(value);
          rule(!problem, problem);
          set(key, value);
        }
      }
      for (const key of [
        "offersMentoring",
        "offersGuestLectures",
        "offersInternships",
        "offersJobs",
        "offersSchoolSupport",
        "schoolMayContact",
        "notifyOpportunities",
      ] as const)
        set(key, input[key]);
      if (input.visibility !== undefined) {
        rule(["school", "alumni"].includes(input.visibility), "Choose who can see your profile.");
        rule(
          input.visibility === "school" || !!row.adultVerifiedAt,
          "Only adults can be listed for fellow alumni.",
        );
        set("visibility", input.visibility);
      }
    }
    // Contact details: a change clears verification until a code confirms it.
    if (input.contactEmail !== undefined) {
      const email = trimmed(input.contactEmail, 254).toLowerCase();
      rule(!email || emailOk(email), "Check the email address.");
      if (email !== row.contactEmail) {
        set("contactEmail", email);
        set("contactEmailVerified", null);
      }
    }
    if (input.contactPhone !== undefined) {
      const raw = trimmed(input.contactPhone, 20);
      const phone = raw ? normalizePhone(raw) : "";
      rule(!raw || phone, "Enter a valid mobile number.");
      if ((phone ?? "") !== row.contactPhone) {
        set("contactPhone", phone ?? "");
        set("contactPhoneVerified", null);
      }
    }
    data.profileUpdatedAt = new Date();
    data.erasedAt = null;
    await scoped.alumniProfile.update({ where: { id: row.id }, data });
    return {
      emailChanged: data.contactEmail !== undefined,
      phoneChanged: data.contactPhone !== undefined,
    };
  }

  async updateMe(auth: AuthContext, input: ProfileInput, meta: RequestMeta) {
    await clientSchool(this.prisma, auth);
    const { scoped, row } = await this.mine(auth);
    const changed = await this.save(scoped, row, input, "self");
    if (changed.emailChanged) await this.auth.forgetContactCodes(auth.userId, "email");
    if (changed.phoneChanged) await this.auth.forgetContactCodes(auth.userId, "phone");
    await this.audit.record({
      action: "alumni.profile_updated",
      ...auditActor(auth, meta),
      // Which fields changed, never their values.
      detail: { profile: row.id, fields: Object.keys(input).sort() },
    });
    return this.me(auth);
  }

  async setPhoto(auth: AuthContext, photo: string, meta: RequestMeta, profileId?: string) {
    const school = await clientSchool(this.prisma, auth);
    const { scoped, row } = profileId
      ? await this.guardianRow(auth, profileId)
      : await this.mine(auth);
    rule(consented(row), "Agree to the school keeping your alumni profile first.");
    if (photo) {
      const problem = photoProblem(photo);
      rule(!problem, problem);
      await scoped.alumniPhoto.upsert({
        where: { schoolId_profileId: { schoolId: school.id, profileId: row.id } },
        create: {
          schoolId: school.id,
          profileId: row.id,
          data: photo,
          bytes: Math.floor((photo.split(",")[1].length * 3) / 4),
        },
        update: { data: photo, bytes: Math.floor((photo.split(",")[1].length * 3) / 4) },
      });
    } else await scoped.alumniPhoto.deleteMany({ where: { profileId: row.id } });
    await scoped.alumniProfile.update({
      where: { id: row.id },
      data: { profileUpdatedAt: new Date() },
    });
    await this.audit.record({
      action: photo ? "alumni.photo_set" : "alumni.photo_removed",
      ...auditActor(auth, meta),
      detail: { profile: row.id },
    });
    return profileId ? this.guardianView(auth) : this.me(auth);
  }

  /** Sends a code to the new personal email or mobile number. */
  async sendContactCode(auth: AuthContext, channel: "email" | "phone") {
    const school = await clientSchool(this.prisma, auth);
    const { row } = await this.mine(auth);
    const to = channel === "email" ? row.contactEmail : row.contactPhone;
    rule(to, channel === "email" ? "Save your email address first." : "Save your mobile number first.");
    rule(
      !(channel === "email" ? row.contactEmailVerified : row.contactPhoneVerified),
      "Already confirmed.",
    );
    const sent = await this.auth.sendContactCode(auth.userId, school, channel, to);
    rule(sent, "A code was sent a moment ago. Wait a minute before asking again.");
    return { sent: true };
  }

  async verifyContact(
    auth: AuthContext,
    channel: "email" | "phone",
    code: string,
    meta: RequestMeta,
  ) {
    await clientSchool(this.prisma, auth);
    const { scoped, row } = await this.mine(auth);
    await this.auth.confirmContactCode(auth.userId, channel, code, meta);
    await scoped.alumniProfile.update({
      where: { id: row.id },
      data:
        channel === "email"
          ? { contactEmailVerified: new Date() }
          : { contactPhoneVerified: new Date() },
    });
    await this.audit.record({
      action: "alumni.contact_verified",
      ...auditActor(auth, meta),
      detail: { profile: row.id, channel },
    });
    return this.me(auth);
  }

  /**
   * Long-term access: a verified personal email becomes the sign-in email,
   * so password reset reaches them after they leave. Only for an account
   * used at this school alone (as identity changes in People).
   */
  async useEmailForSignIn(auth: AuthContext, meta: RequestMeta) {
    await clientSchool(this.prisma, auth);
    const { row } = await this.mine(auth);
    rule(row.contactEmail && row.contactEmailVerified, "Confirm your personal email first.");
    rule(
      row.member.user._count.schoolMemberships === 1 && !row.member.user.platformRole,
      "You use LessonBox elsewhere too, so your sign-in email can't be changed here. Contact LessonBox support.",
    );
    const taken = await this.prisma.db.user.findUnique({
      where: { email: row.contactEmail },
      select: { id: true },
    });
    rule(!taken || taken.id === auth.userId, "This email is already used by another account.");
    await this.prisma.db.user.update({
      where: { id: auth.userId },
      data: { email: row.contactEmail },
    });
    await this.audit.record({
      action: "alumni.sign_in_email_changed",
      ...auditActor(auth, meta),
      detail: { profile: row.id },
    });
    return this.me(auth);
  }

  /** Gives or withdraws consent. Withdrawing hides the profile from everyone. */
  async setConsent(auth: AuthContext, consent: boolean, meta: RequestMeta, profileId?: string) {
    await clientSchool(this.prisma, auth);
    const { scoped, row } = profileId
      ? await this.guardianRow(auth, profileId)
      : await this.mine(auth);
    await scoped.alumniProfile.update({
      where: { id: row.id },
      data: consent
        ? { consentAt: new Date(), consentWithdrawnAt: null, erasedAt: null }
        : {
            consentWithdrawnAt: new Date(),
            visibility: "school",
            schoolMayContact: false,
          },
    });
    await this.audit.record({
      action: consent ? "alumni.consent_given" : "alumni.consent_withdrawn",
      ...auditActor(auth, meta),
      detail: { profile: row.id, by: profileId ? "guardian" : "self" },
    });
    return profileId ? this.guardianView(auth) : this.me(auth);
  }

  /** The alumnus switches their own alumni access off (the school can restore it). */
  async deactivate(auth: AuthContext, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    const { scoped, row } = await this.mine(auth);
    await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await work.alumniProfile.update({
        where: { id: row.id },
        data: { accessDeactivatedAt: new Date() },
      });
      await syncAlumniAccess(work, school.id, row.membershipId);
    });
    await this.audit.record({
      action: "alumni.access_deactivated",
      ...auditActor(auth, meta),
      detail: { profile: row.id },
    });
    return { deactivated: true };
  }

  /** Erases the self-reported profile now; the school's exit record stays. */
  async erase(auth: AuthContext, meta: RequestMeta, profileId?: string) {
    const school = await clientSchool(this.prisma, auth);
    const { scoped, row } = profileId
      ? await this.guardianRow(auth, profileId)
      : await this.mine(auth);
    await scoped.$transaction(async (tx) =>
      eraseAlumniProfile(tx as unknown as SchoolDb, school.id, row.membershipId),
    );
    await this.audit.record({
      action: "alumni.profile_erased",
      ...auditActor(auth, meta),
      detail: { profile: row.id, by: profileId ? "guardian" : "self" },
    });
    return profileId ? this.guardianView(auth) : { erased: true };
  }

  /** A copy of everything the alumni portal holds about them. */
  async exportMine(auth: AuthContext) {
    const view = await this.me(auth);
    return {
      profile: view.profile,
      eventReplies: view.posts
        .filter((post) => post.myResponse)
        .map((post) => ({ title: post.title, response: post.myResponse })),
      offers: view.opportunities
        .filter((item) => item.myStatus)
        .map((item) => ({ title: item.title, status: item.myStatus, message: item.myMessage })),
    };
  }

  async respondToPost(auth: AuthContext, postId: string, response: string) {
    const school = await clientSchool(this.prisma, auth);
    const { scoped, row } = await this.mine(auth);
    rule((eventResponses as readonly string[]).includes(response), "Choose Going, Maybe or Not going.");
    const post = await scoped.alumniPost.findFirst({
      where: { id: postId, status: "Published", kind: { in: ["event", "reunion"] } },
      select: { eventDate: true, batches: true },
    });
    if (!post) throw new NotFoundException("Not found.");
    const batches = Array.isArray(post.batches) ? (post.batches as string[]) : [];
    if (batches.length && !batches.includes(row.batch)) throw new NotFoundException("Not found.");
    rule(day(post.eventDate!) >= clockOf(school).today, "This event has passed.");
    await scoped.alumniPostResponse.upsert({
      where: { schoolId_postId_profileId: { schoolId: school.id, postId, profileId: row.id } },
      create: { schoolId: school.id, postId, profileId: row.id, response },
      update: { response },
    });
    return this.me(auth);
  }

  async respondToOpportunity(
    auth: AuthContext,
    opportunityId: string,
    input: { message?: string; withdraw?: boolean },
  ) {
    const school = await clientSchool(this.prisma, auth);
    const { scoped, row } = await this.mine(auth);
    rule(consented(row), "Agree to the school keeping your alumni profile first.");
    const item = await scoped.alumniOpportunity.findFirst({
      where: { id: opportunityId, status: "Open" },
      select: { title: true },
    });
    if (!item) throw new NotFoundException("Not found.");
    const key = { schoolId_opportunityId_profileId: { schoolId: school.id, opportunityId, profileId: row.id } };
    if (input.withdraw) {
      await scoped.alumniOpportunityResponse.updateMany({
        where: { opportunityId, profileId: row.id },
        data: { status: "Withdrawn" },
      });
      return this.me(auth);
    }
    const message = trimmed(input.message, 1000);
    await scoped.alumniOpportunityResponse.upsert({
      where: key,
      create: { schoolId: school.id, opportunityId, profileId: row.id, message, status: "Offered" },
      update: { message, status: "Offered" },
    });
    await notify(scoped, school.id, {
      recipient: null,
      role: "school-admin",
      event: "offered:" + opportunityId + ":" + row.id,
      title: "An alumnus offered to help: " + item.title,
      body: row.member.user.displayName + " (batch " + row.batch + ") responded.",
      href: office,
      context: row.id,
    });
    return this.me(auth);
  }

  /** Fellow alumni who chose to be listed: a summary, never contact details. */
  async peers(auth: AuthContext, query: { q?: string; batch?: string; page?: string }) {
    await clientSchool(this.prisma, auth);
    const { scoped, row: me } = await this.mine(auth);
    const rows = (
      await this.rows(scoped, {
        visibility: "alumni",
        adultVerifiedAt: { not: null },
        consentAt: { not: null },
        consentWithdrawnAt: null,
        erasedAt: null,
        member: { roles: { some: { isActive: true, role: { code: "alumni" } } } },
      })
    ).filter(
      (row) =>
        row.id !== me.id &&
        (!query.q || has(row.member.user.displayName, query.q)) &&
        (!query.batch || row.batch === query.batch),
    );
    const pageSize = 20;
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    const page = Math.min(Math.max(Number(query.page) || 1, 1), pages);
    return {
      total: rows.length,
      page,
      pages,
      listed: me.visibility === "alumni",
      rows: rows.slice((page - 1) * pageSize, page * pageSize).map((row) => ({
        id: row.id,
        name: row.member.user.displayName,
        types: typesOf(row),
        batch: row.batch,
        city: row.city,
        country: row.country,
        company: row.company,
        designation: row.designation,
        industry: row.industry,
        offers: Object.entries(offers)
          .filter(([, column]) => row[column])
          .map(([key]) => key),
      })),
    };
  }

  // ---------- Guardians of minor alumni ----------

  /** Guardian-managed profiles (no adult verification yet) of the parent's children. */
  private async guardianRow(auth: AuthContext, profileId: string) {
    if (auth.role !== "parent" || !auth.membershipId) deny();
    const scoped = this.prisma.forRequest(auth);
    const row = await scoped.alumniProfile.findFirst({
      where: {
        id: profileId,
        adultVerifiedAt: null,
        member: { guardians: { some: { parentMembershipId: auth.membershipId } } },
      },
      select: profileSelect,
    });
    // An adult alumnus's profile is private to them, even from a parent.
    if (!row) throw new NotFoundException("Not found.");
    return { scoped, row };
  }

  async guardianView(auth: AuthContext) {
    if (auth.role !== "parent" || !auth.membershipId) deny();
    await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const rows = await this.rows(scoped, {
      adultVerifiedAt: null,
      member: { guardians: { some: { parentMembershipId: auth.membershipId } } },
    });
    return {
      children: await Promise.all(
        rows.map(async (row) => ({
          ...record(row),
          bio: row.bio,
          city: row.city,
          state: row.state,
          country: row.country,
          education: row.education,
          achievements: row.achievements,
          notify: { announcements: row.notifyAnnouncements, events: row.notifyEvents },
          consentAt: row.consentAt?.toISOString() ?? null,
          consentWithdrawnAt: row.consentWithdrawnAt?.toISOString() ?? null,
          photo: await this.photoOf(scoped, row.id),
        })),
      ),
    };
  }

  async guardianUpdate(auth: AuthContext, profileId: string, input: ProfileInput, meta: RequestMeta) {
    await clientSchool(this.prisma, auth);
    const { scoped, row } = await this.guardianRow(auth, profileId);
    await this.save(scoped, row, input, "guardian");
    await this.audit.record({
      action: "alumni.profile_updated",
      ...auditActor(auth, meta),
      detail: { profile: row.id, by: "guardian", fields: Object.keys(input).sort() },
    });
    return this.guardianView(auth);
  }
}

