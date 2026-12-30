import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  CodePurpose,
  SchoolPlan,
  SignInMethod,
} from "../../generated/prisma/client";
import type { ApiConfiguration } from "../../config/api.config";
import type { AuthConfiguration } from "../../config/auth.config";
import { brandingOf, brandingSelect } from "../institutions/branding.rules";
import {
  effectiveExperience,
  roleSignsIn,
  type Experience,
  type ProductType,
} from "../platform/products";
import { plans } from "../platform/features";
import { accessibleModules } from "../platform/modules";
import {
  isPlatformAdmin,
  primaryRole,
  schoolRoles,
  type AppRole,
} from "./permissions";
import { AuditService } from "../../common/audit.service";
import { PrismaService } from "../../database/prisma.service";
import { DeliveryService } from "../notifications/delivery.service";
import { authPolicy, lockedMessage, messages } from "./auth.policy";
import type {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  OtpRequestDto,
  OtpVerifyDto,
  ResetPasswordDto,
} from "./auth.dto";
import type { AuthContext, RequestMeta } from "./auth.types";
import { afterFailedAttempt, minutesLocked, unlocked } from "./lockout";
import {
  hashPassword,
  passwordProblem,
  verifyAgainstDummy,
  verifyPassword,
} from "./password";
import { normalizePhone } from "./phone";
import { SessionsService } from "./sessions.service";
import { SmsOtpService } from "./sms-otp";
import { codeDigest, newCode, sameHex } from "./tokens";

const accountSelect = {
  id: true,
  email: true,
  passwordHash: true,
  failedLoginCount: true,
  lockedUntil: true,
} as const;
type Account = {
  id: string;
  email: string | null;
  passwordHash: string | null;
  failedLoginCount: number;
  lockedUntil: Date | null;
};

export interface SignedIn {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  profile: Profile;
}

/**
 * A sign-in that opens several profiles (schools, or roles within a school):
 * the user picks one with the selection token.
 */
export interface ChooseSchool {
  chooseSchool: true;
  selectionToken: string;
  options: SignInChoice[];
}

/**
 * A profile to enter: one role someone holds in one school, or the platform
 * console (`school` and `profile` null).
 */
export interface SignInChoice {
  school: (ReturnType<typeof brandingOf> & { id: string }) | null;
  /** The role assignment (profile) ID; null for the platform console. */
  profile: string | null;
  /** The workspace it opens. */
  role: AppRole;
  /** e.g. "Teacher", or a custom role's name. */
  roleName: string;
  /** `[role]`, for clients that read a list. */
  roles: AppRole[];
}

/** Which profiles a sign-in or switch may offer. */
interface ProfileFilter {
  /** Only this school's profiles (a sign-in at the school's own page). */
  schoolId?: string | null;
  /**
   * A parent's phone code proves less than a password, so such a session
   * may only open parent profiles.
   */
  method?: SignInMethod;
}

/** The person (or their sign-in) picked a role: open it directly. */
interface RoleRequest {
  role?: AppRole;
  /** Only that role (a student number signs in as the student). */
  only?: boolean;
  /** Other roles the same sign-in may open (a former student: Alumni). */
  also?: AppRole[];
}

const workspaceOrder = (role: AppRole) =>
  role === "super-admin" ? -1 : schoolRoles.indexOf(role);

export interface Profile {
  user: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    studentNumber: string | null;
  };
  school: {
    id: string;
    code: string;
    slug: string;
    name: string;
    /** Demo schools keep their records in the browser demo. */
    isDemo: boolean;
  } | null;
  /** The person in this school (their record ID in people lists). */
  membershipId: string | null;
  /**
   * The profile (role assignment) this session acts as; null for platform
   * and support sessions.
   */
  profileId: string | null;
  role: string;
  /** The role's name, e.g. "Teacher" or a custom role's name. */
  roleName: string;
  /** A custom role: the web app shows only the pages it is allowed. */
  customRole: boolean;
  roles: string[];
  permissions: string[];
  plan: { code: SchoolPlan; name: string } | null;
  features: string[];
  entitlementsEnforced: boolean;
  /** The user may open the platform console (Super Admin). */
  canUsePlatform: boolean;
  /** May add and remove Super Admins. */
  isPlatformOwner: boolean;
  /** Modules switched on for this school; the app hides the rest. */
  modules: string[];
  /** The school's product (defaults only); null on the platform. */
  product: ProductType | null;
  /** Who signs in at the school and which dashboard opens. */
  experience: Experience | null;
  /** Set while a Super Admin supports this school. */
  support: { reason: string; endsAt: string } | null;
  session: {
    id: string;
    accessTokenExpiresIn: number;
  };
}

export interface SchoolInvite {
  userId: string;
  email: string;
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  slug: string;
}

/** Someone a school added, and the profile they were added to. */
export interface ProfileInvite {
  userId: string;
  school: { id: string; name: string; code: string; slug: string };
  /** e.g. "Teacher", or a custom role's name. */
  roleName: string;
}

@Injectable()
export class AuthService {
  private readonly secret: string;
  private readonly webAppUrl: string;
  private readonly entitlementsEnforced: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly delivery: DeliveryService,
    private readonly audit: AuditService,
    config: ConfigService,
    private readonly smsOtp: SmsOtpService,
  ) {
    this.secret = config.getOrThrow<AuthConfiguration>("auth").secret;
    const api = config.getOrThrow<ApiConfiguration>("api");
    this.webAppUrl = api.webAppUrl;
    this.entitlementsEnforced = api.entitlementsEnforced;
  }

  // ---------- Password sign-in ----------

  /**
   * With a school code: signs in to that school. Without one: an email
   * sign-in. Someone with one profile goes straight to it; someone with
   * several (schools, or roles such as Teacher and Parent) chooses one,
   * unless the sign-in already chose a role (`role`, or a student number).
   */
  async login(
    dto: LoginDto,
    meta: RequestMeta,
  ): Promise<SignedIn | ChooseSchool> {
    const now = new Date();
    const school = dto.schoolCode
      ? await this.schoolByCode(dto.schoolCode)
      : null;
    const account =
      dto.schoolCode && !school
        ? null
        : await this.findAccount(school?.id ?? null, dto.identifier);

    if (!account?.passwordHash) {
      await verifyAgainstDummy(dto.password);
      await this.audit.record({
        action: "auth.sign_in_failed",
        schoolId: school?.id,
        meta,
        detail: { reason: "unknown_account" },
      });
      throw new UnauthorizedException(messages.signInFailed);
    }

    const locked = minutesLocked(account, now);
    if (locked)
      throw new HttpException(
        lockedMessage(locked),
        HttpStatus.TOO_MANY_REQUESTS,
      );

    if (!(await verifyPassword(dto.password, account.passwordHash))) {
      const next = afterFailedAttempt(account, now);
      await this.prisma.db.user.update({
        where: { id: account.id },
        data: next,
      });
      await this.audit.record({
        action: next.lockedUntil
          ? "auth.account_locked"
          : "auth.sign_in_failed",
        schoolId: school?.id,
        userId: account.id,
        meta,
        detail: { reason: "wrong_password", failures: next.failedLoginCount },
      });
      if (next.lockedUntil)
        throw new HttpException(
          lockedMessage(minutesLocked(next, now)),
          HttpStatus.TOO_MANY_REQUESTS,
        );
      throw new UnauthorizedException(messages.signInFailed);
    }

    // A student number can only open that student's own profile.
    const studentNumber = !!school && !dto.identifier.includes("@");
    return this.enter(
      account.id,
      "PASSWORD",
      meta,
      now,
      { schoolId: school?.id ?? null },
      studentNumber
        ? // Phase 4C: a former student keeps their number for the Alumni profile.
          { role: "student", only: true, also: ["alumni"] }
        : { role: dto.role as AppRole | undefined },
    );
  }

  /** Step two of a sign-in with several profiles: enter the chosen one. */
  async select(
    selectionToken: string,
    choice: { school?: string; profile?: string },
    meta: RequestMeta,
  ): Promise<SignedIn> {
    const { userId, method, schoolId } =
      await this.sessions.readSelectionToken(selectionToken);
    const option = this.pick(
      await this.profileOptions(userId, { schoolId, method }),
      choice,
    );
    return this.startSession(
      userId,
      option.school?.id ?? null,
      option.profile,
      method,
      meta,
      new Date(),
    );
  }

  /**
   * Every profile this user can open: one per active role in each active
   * school (a custom role opens its base role's workspace), plus the
   * platform console for Super Admins.
   */
  async profileOptions(
    userId: string,
    filter: ProfileFilter = {},
  ): Promise<SignInChoice[]> {
    const user = await this.prisma.db.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        platformRole: true,
        schoolMemberships: {
          where: {
            isActive: true,
            school: { isActive: true },
            ...(filter.schoolId ? { schoolId: filter.schoolId } : {}),
          },
          orderBy: { school: { name: "asc" } },
          select: {
            school: {
              select: {
                ...brandingSelect,
                productType: true,
                experience: true,
                moduleSwitches: true,
                plan: true,
                featureOverrides: true,
              },
            },
            roles: {
              where: {
                isActive: true,
                confirmationRequestedAt: null,
                role: { isActive: true },
              },
              orderBy: { createdAt: "asc" },
              select: {
                id: true,
                role: { select: { code: true, name: true, baseRole: true } },
              },
            },
          },
        },
      },
    });
    if (!user?.isActive) return [];
    const options: SignInChoice[] = [];
    if (isPlatformAdmin(user.platformRole) && !filter.schoolId)
      options.push({
        school: null,
        profile: null,
        role: "super-admin",
        roleName:
          user.platformRole === "PLATFORM_OWNER"
            ? "Platform Owner"
            : "Super Admin",
        roles: ["super-admin"],
      });
    for (const membership of user.schoolMemberships) {
      const school = {
        id: membership.school.id,
        ...brandingOf(membership.school),
      };
      const profiles: SignInChoice[] = [];
      // Roles that don't sign in at this school (e.g. children at a
      // preschool) are never offered.
      const experience = effectiveExperience(
        membership.school.productType,
        membership.school.experience,
      );
      for (const { id, role } of membership.roles) {
        const base = primaryRole([role.baseRole ?? role.code]);
        // An Alumni profile opens only while the alumni module is on.
        if (
          base === "alumni" &&
          !accessibleModules(
            membership.school,
            this.entitlementsEnforced,
          ).includes("alumni")
        )
          continue;
        if (base && roleSignsIn(experience, base))
          profiles.push({
            school,
            profile: id,
            role: base,
            roleName: role.name,
            roles: [base],
          });
      }
      profiles.sort(
        (a, b) =>
          workspaceOrder(a.role) - workspaceOrder(b.role) ||
          a.roleName.localeCompare(b.roleName),
      );
      options.push(...profiles);
    }
    return filter.method === "OTP"
      ? options.filter((option) => option.role === "parent")
      : options;
  }

  /** Profiles this session may switch to (none during a support session). */
  async switchOptions(auth: AuthContext) {
    if (auth.support) return [];
    const session = await this.prisma.db.authSession.findUnique({
      where: { id: auth.sessionId },
      select: { method: true },
    });
    return this.profileOptions(auth.userId, { method: session?.method });
  }

  /**
   * Moves a signed-in user to another profile: another role in this school
   * or another school (or the platform), without signing in again. The
   * session keeps its absolute end; tokens for the old profile stop working.
   */
  async switchProfile(
    auth: AuthContext,
    choice: { school?: string; profile?: string },
    meta: RequestMeta,
  ): Promise<SignedIn> {
    if (auth.support) throw new BadRequestException(messages.endSupportFirst);
    const option = this.pick(await this.switchOptions(auth), choice);
    const now = new Date();
    const moved = await this.sessions.move(
      auth.sessionId,
      option.school?.id ?? null,
      option.profile,
      now,
    );
    const context = await this.sessions.context(
      auth.userId,
      moved.schoolId,
      moved.sessionId,
      null,
      now,
      moved.profileId,
    );
    const from = { role: auth.role, profile: auth.profileId };
    const to = {
      school: option.school?.code ?? "platform",
      role: option.role,
      profile: option.profile,
    };
    if (auth.schoolId !== context.schoolId)
      await this.audit.record({
        action: "auth.switched_school",
        schoolId: auth.schoolId,
        userId: auth.userId,
        meta,
        detail: { to: to.school },
      });
    await this.audit.record({
      action: "auth.switched_profile",
      schoolId: context.schoolId,
      userId: auth.userId,
      meta,
      detail: { from, to },
    });
    return {
      accessToken: await this.sessions.accessToken(context),
      refreshToken: moved.refreshToken,
      refreshExpiresAt: moved.expiresAt,
      profile: await this.profile(context),
    };
  }

  // ---------- Super Admin support sessions ----------

  /** Lets a Super Admin act as one school's School Admin for a while. */
  async startSupport(
    auth: AuthContext,
    schoolId: string,
    reason: string,
    meta: RequestMeta,
  ) {
    const school = await this.prisma.db.school.findUnique({
      where: { id: schoolId },
      select: { id: true, isActive: true },
    });
    if (!school) throw new NotFoundException("School not found.");
    if (!school.isActive)
      throw new BadRequestException(
        "This school is deactivated. Reactivate it first.",
      );
    const now = new Date();
    const support = {
      schoolId,
      reason: reason.trim(),
      endsAt: new Date(now.getTime() + authPolicy.supportMaxMinutes * 60_000),
    };
    await this.sessions.setSupport(auth.sessionId, support);
    const context = await this.sessions.context(
      auth.userId,
      null,
      auth.sessionId,
      support,
      now,
    );
    if (!context.support)
      throw new BadRequestException("This school has no School Admin role.");
    await this.audit.record({
      action: "platform.support_started",
      schoolId,
      userId: auth.userId,
      meta,
      supportSessionId: auth.sessionId,
      detail: { reason: support.reason, endsAt: support.endsAt.toISOString() },
    });
    return this.withAccessToken(context);
  }

  async endSupport(auth: AuthContext, meta: RequestMeta) {
    if (auth.support) {
      await this.sessions.setSupport(auth.sessionId, null);
      await this.audit.record({
        action: "platform.support_ended",
        schoolId: auth.support.schoolId,
        userId: auth.userId,
        meta,
        supportSessionId: auth.sessionId,
      });
    }
    const context = await this.sessions.context(
      auth.userId,
      auth.support ? null : auth.schoolId,
      auth.sessionId,
      null,
      new Date(),
      auth.support ? null : auth.profileId,
    );
    return this.withAccessToken(context);
  }

  private async withAccessToken(context: AuthContext) {
    return {
      accessToken: await this.sessions.accessToken(context),
      profile: await this.profile(context),
    };
  }

  // ---------- School onboarding invites ----------

  /**
   * Emails a new School Admin. Without a password yet, they get a 72-hour
   * setup code to choose one; otherwise a note that they've been added.
   */
  async inviteSchoolAdmin(invite: SchoolInvite): Promise<"invited" | "added"> {
    const user = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: invite.userId },
      select: { passwordHash: true },
    });
    const link = this.webAppUrl + "/login/" + invite.slug;
    if (user.passwordHash) {
      this.delivery.queueEmail({
        to: invite.email,
        subject: "You're a School Admin of " + invite.schoolName,
        text:
          "You've been added as School Admin of " +
          invite.schoolName +
          " on LessonBox. Sign in at " +
          link +
          " (school code " +
          invite.schoolCode +
          ") with your existing password.",
      });
      return "added";
    }
    const code = await this.issueCode(
      invite.userId,
      invite.schoolId,
      "ACCOUNT_SETUP",
      authPolicy.setupCodeMinutes,
      true,
    );
    this.delivery.queueEmail({
      to: invite.email,
      subject: "Set up your LessonBox account for " + invite.schoolName,
      text:
        invite.schoolName +
        " is ready on LessonBox. Go to " +
        link +
        '?setup=1, choose "Set up your account" and enter your email and the code ' +
        code +
        ". The code expires in 72 hours. School code: " +
        invite.schoolCode +
        ".",
    });
    return "invited";
  }

  // ---------- Account activation for people a school adds ----------

  /**
   * Teachers and custom staff: an email with a 72-hour code to choose their
   * first password, or, when they already have one, a note that they've
   * been added. An existing password is never reset.
   */
  async inviteStaff(invite: ProfileInvite): Promise<"invited" | "added"> {
    const user = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: invite.userId },
      select: { email: true, passwordHash: true },
    });
    if (!user.email)
      throw new BadRequestException("Add an email address to invite them.");
    const link = this.webAppUrl + "/login/" + invite.school.slug;
    if (user.passwordHash) {
      this.delivery.queueEmail({
        to: user.email,
        subject: "You've been added to " + invite.school.name,
        text:
          "You've been added as " +
          invite.roleName +
          " at " +
          invite.school.name +
          " on LessonBox. Sign in at " +
          link +
          " with your existing password and choose the " +
          invite.roleName +
          " profile.",
      });
      return "added";
    }
    const code = await this.issueCode(
      invite.userId,
      invite.school.id,
      "ACCOUNT_SETUP",
      authPolicy.setupCodeMinutes,
      true,
    );
    this.delivery.queueEmail({
      to: user.email,
      subject: "Set up your LessonBox account for " + invite.school.name,
      text:
        invite.school.name +
        " has added you as " +
        invite.roleName +
        " on LessonBox. Go to " +
        link +
        '?setup=1, choose "Set up your account" and enter your email and the code ' +
        code +
        ". The code expires in 72 hours. School code: " +
        invite.school.code +
        ".",
    });
    return "invited";
  }

  /**
   * A school linked someone's existing account (from another school): the
   * new profile stays closed until the owner signs in with their own
   * credentials and accepts it, so a matching email alone never adds a
   * profile. Nothing about the account is changed.
   */
  async askToConfirm(invite: ProfileInvite) {
    const user = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: invite.userId },
      select: { email: true },
    });
    if (!user.email) return;
    this.delivery.queueEmail({
      to: user.email,
      subject: invite.school.name + " wants to add you on LessonBox",
      text:
        invite.school.name +
        " has asked to add you as " +
        invite.roleName +
        ". Sign in to LessonBox the way you usually do and accept it from your profile menu (Invitations). If you don't know this school, ignore this email: nothing changes until you accept.",
    });
  }

  /** Profiles schools have linked to this account that wait for its owner. */
  async invitations(auth: AuthContext) {
    if (auth.support) return [];
    const rows = await this.prisma.db.membershipRole.findMany({
      where: {
        confirmationRequestedAt: { not: null },
        role: { isActive: true },
        membership: {
          userId: auth.userId,
          isActive: true,
          school: { isActive: true },
        },
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        role: { select: { name: true } },
        membership: {
          select: { school: { select: { id: true, name: true } } },
        },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      school: row.membership.school.name,
      roleName: row.role.name,
    }));
  }

  /** The owner accepts a profile a school linked to their account. */
  async acceptInvitation(auth: AuthContext, id: string, meta: RequestMeta) {
    if (auth.support) throw new ForbiddenException(messages.noSuchProfile);
    const row = await this.prisma.db.membershipRole.findFirst({
      where: {
        id,
        confirmationRequestedAt: { not: null },
        membership: { userId: auth.userId, isActive: true },
      },
      select: { id: true, schoolId: true },
    });
    if (!row) throw new NotFoundException(messages.noSuchProfile);
    await this.prisma.db.membershipRole.update({
      where: { id: row.id },
      data: { confirmationRequestedAt: null },
    });
    await this.audit.record({
      action: "auth.profile_accepted",
      schoolId: row.schoolId,
      userId: auth.userId,
      meta,
      detail: { profile: row.id },
    });
  }

  /**
   * Parents and guardians sign in with their mobile number and a code
   * texted to it; their account is active once that number is verified.
   * Someone who already has a password gets a note by email instead.
   */
  async inviteParent(invite: ProfileInvite): Promise<"invited" | "added"> {
    const user = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: invite.userId },
      select: { email: true, phone: true, passwordHash: true },
    });
    const link = this.webAppUrl + "/login/" + invite.school.slug;
    if (user.passwordHash && user.email) {
      this.delivery.queueEmail({
        to: user.email,
        subject: "You've been added to " + invite.school.name,
        text:
          "You've been added as a parent or guardian at " +
          invite.school.name +
          " on LessonBox. Sign in at " +
          link +
          " with your existing password and choose the " +
          invite.roleName +
          " profile" +
          (user.phone
            ? ", or with your mobile number and a texted code."
            : "."),
      });
      return "added";
    }
    if (!user.phone)
      throw new BadRequestException("Add a mobile number to invite them.");
    this.delivery.queueSms({
      to: user.phone,
      text:
        invite.school.name +
        " has added you as a parent or guardian on LessonBox. Sign in at " +
        link +
        " with this mobile number (school code " +
        invite.school.code +
        "). We'll text you a sign-in code.",
    });
    return "invited";
  }

  /**
   * A student's activation code. The school hands it to the student, who
   * enters it with their student number to choose a password, so a code is
   * never a password. Unique to the student, it expires in 72 hours and
   * replaces any earlier code.
   */
  async activationCode(userId: string, schoolId: string): Promise<string> {
    const code = await this.issueCode(
      userId,
      schoolId,
      "ACCOUNT_SETUP",
      authPolicy.setupCodeMinutes,
      true,
    );
    return code!;
  }

  /**
   * Phase 4C: a code proving the signed-in alumnus owns a new personal email
   * or mobile number, sent there. False while the resend wait runs. Changing
   * the address invalidates earlier codes (forgetContactCodes).
   */
  async sendContactCode(
    userId: string,
    school: { id: string; name: string },
    channel: "email" | "phone",
    to: string,
  ): Promise<boolean> {
    const text = (code: string) =>
      "Your LessonBox code " +
      code +
      " confirms this " +
      (channel === "email" ? "email address" : "mobile number") +
      " for your " +
      school.name +
      " alumni profile. It expires in " +
      authPolicy.codeMinutes +
      " minutes.";
    if (channel === "phone")
      return this.textCode(userId, school.id, "CONTACT_PHONE", to, text);
    const code = await this.issueCode(userId, school.id, "CONTACT_EMAIL");
    if (!code) return false;
    this.delivery.queueEmail({
      to,
      subject: "Confirm your email for " + school.name + " alumni",
      text: text(code),
    });
    return true;
  }

  /** Checks a contact code (attempt limits and audit as every code). */
  async confirmContactCode(
    userId: string,
    channel: "email" | "phone",
    code: string,
    meta: RequestMeta,
  ) {
    await this.consumeCode(
      userId,
      channel === "email" ? "CONTACT_EMAIL" : "CONTACT_PHONE",
      code,
      meta,
    );
  }

  /** A changed address: codes sent to the old one stop working. */
  async forgetContactCodes(userId: string, channel: "email" | "phone") {
    await this.prisma.db.oneTimeCode.updateMany({
      where: {
        userId,
        purpose: channel === "email" ? "CONTACT_EMAIL" : "CONTACT_PHONE",
        consumedAt: null,
      },
      data: { consumedAt: new Date() },
    });
  }

  /** Emails a new Super Admin: a 72-hour setup code, or a note if they have a password. */
  async invitePlatformAdmin(userId: string, email: string) {
    const user = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true },
    });
    const link = this.webAppUrl + "/login/platform";
    if (user.passwordHash) {
      this.delivery.queueEmail({
        to: email,
        subject: "You're now an LessonBox Super Admin",
        text:
          "You've been made a Super Admin on LessonBox. Sign in at " +
          link +
          " with your existing password.",
      });
      return "added" as const;
    }
    const code = await this.issueCode(
      userId,
      null,
      "ACCOUNT_SETUP",
      authPolicy.setupCodeMinutes,
      true,
    );
    this.delivery.queueEmail({
      to: email,
      subject: "Set up your LessonBox Super Admin account",
      text:
        "You've been made a Super Admin on LessonBox. Go to " +
        link +
        '?setup=1, choose "Set up your account" and enter your email and the code ' +
        code +
        ". The code expires in 72 hours.",
    });
    return "invited" as const;
  }

  /**
   * Asks for the signed-in user's password again before a sensitive action.
   * Wrong answers count towards the normal lockout and are audited.
   */
  async reauthenticate(auth: AuthContext, password: string, meta: RequestMeta) {
    const now = new Date();
    const account = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: auth.userId },
      select: accountSelect,
    });
    const locked = minutesLocked(account, now);
    if (locked)
      throw new HttpException(
        lockedMessage(locked),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (
      account.passwordHash &&
      (await verifyPassword(password, account.passwordHash))
    ) {
      if (account.failedLoginCount)
        await this.prisma.db.user.update({
          where: { id: account.id },
          data: unlocked,
        });
      return;
    }
    const next = afterFailedAttempt(account, now);
    await this.prisma.db.user.update({
      where: { id: account.id },
      data: next,
    });
    await this.audit.record({
      action: "auth.reauth_failed",
      userId: auth.userId,
      meta,
      detail: { failures: next.failedLoginCount },
    });
    if (next.lockedUntil) {
      await this.sessions.revokeAll(auth.userId);
      throw new HttpException(
        lockedMessage(minutesLocked(next, now)),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    // 403, not 401: the session itself is still valid.
    throw new ForbiddenException(messages.wrongPassword);
  }

  /** Sets the first password with an onboarding code. */
  async setupAccount(dto: ResetPasswordDto, meta: RequestMeta) {
    await this.completeWithCode(dto, meta, "ACCOUNT_SETUP");
  }

  // ---------- Parent sign-in with a one-time code ----------

  async requestOtp(dto: OtpRequestDto, meta: RequestMeta) {
    const parent = await this.findParentByPhone(dto.schoolCode, dto.phone);
    if (parent) {
      const sent = await this.textCode(
        parent.userId,
        parent.schoolId,
        "SIGN_IN_OTP",
        parent.phone,
        (code) =>
          code +
          " is your LessonBox sign-in code. It expires in " +
          authPolicy.codeMinutes +
          " minutes. Don't share it with anyone.",
      );
      if (sent) {
        await this.audit.record({
          action: "auth.otp_sent",
          schoolId: parent.schoolId,
          userId: parent.userId,
          meta,
        });
      }
    }
    return { message: messages.codeSent };
  }

  async verifyOtp(dto: OtpVerifyDto, meta: RequestMeta): Promise<SignedIn> {
    const parent = await this.findParentByPhone(dto.schoolCode, dto.phone);
    if (!parent) throw new BadRequestException(messages.codeInvalid);
    await this.consumeCode(parent.userId, "SIGN_IN_OTP", dto.code, meta);
    // The code reached this phone, so the parent's number is verified.
    await this.prisma.db.user.updateMany({
      where: { id: parent.userId, phoneVerifiedAt: null },
      data: { phoneVerifiedAt: new Date() },
    });
    // A phone code signs in as the parent: open that profile directly.
    return this.startSession(
      parent.userId,
      parent.schoolId,
      parent.profileId,
      "OTP",
      meta,
      new Date(),
    );
  }

  // ---------- Forgotten and changed passwords ----------

  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMeta) {
    const school = dto.schoolCode
      ? await this.schoolByCode(dto.schoolCode)
      : null;
    const account =
      dto.schoolCode && !school
        ? null
        : await this.findAccount(school?.id ?? null, dto.identifier);
    if (account?.email) {
      const code = await this.issueCode(
        account.id,
        school?.id ?? null,
        "PASSWORD_RESET",
      );
      if (code) {
        this.delivery.queueEmail({
          to: account.email,
          subject: "Reset your LessonBox password",
          text:
            "Use code " +
            code +
            " to reset your LessonBox password. It expires in " +
            authPolicy.codeMinutes +
            " minutes. If you didn't ask for this, you can ignore this email.",
        });
        await this.audit.record({
          action: "auth.password_reset_requested",
          schoolId: school?.id,
          userId: account.id,
          meta,
        });
      }
    }
    return { message: messages.codeSent };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta) {
    await this.completeWithCode(dto, meta, "PASSWORD_RESET");
  }

  private async completeWithCode(
    dto: ResetPasswordDto,
    meta: RequestMeta,
    purpose: "PASSWORD_RESET" | "ACCOUNT_SETUP",
  ) {
    const problem = passwordProblem(dto.newPassword, dto.identifier);
    if (problem) throw new BadRequestException(problem);
    const school = dto.schoolCode
      ? await this.schoolByCode(dto.schoolCode)
      : null;
    const account =
      dto.schoolCode && !school
        ? null
        : await this.findAccount(school?.id ?? null, dto.identifier);
    // Students have no email: with their school's code and student number,
    // they activate with the code the school gave them.
    if (
      !account ||
      (!account.email && !(purpose === "ACCOUNT_SETUP" && school))
    )
      throw new BadRequestException(messages.codeInvalid);
    await this.consumeCode(account.id, purpose, dto.code, meta);
    // A setup code never replaces a password someone already chose.
    if (purpose === "ACCOUNT_SETUP" && account.passwordHash)
      throw new BadRequestException(messages.alreadySetUp);
    await this.setPassword(account.id, dto.newPassword);
    await this.sessions.revokeAll(account.id);
    if (purpose === "PASSWORD_RESET" && account.email)
      this.passwordChangedEmail(account.email);
    await this.audit.record({
      action:
        purpose === "PASSWORD_RESET"
          ? "auth.password_reset"
          : "auth.account_setup",
      schoolId: school?.id,
      userId: account.id,
      meta,
    });
  }

  async changePassword(
    auth: AuthContext,
    dto: ChangePasswordDto,
    meta: RequestMeta,
  ) {
    const user = await this.prisma.db.user.findUniqueOrThrow({
      where: { id: auth.userId },
      select: { email: true, passwordHash: true },
    });
    if (
      !user.passwordHash ||
      !(await verifyPassword(dto.currentPassword, user.passwordHash))
    )
      throw new BadRequestException(messages.wrongPassword);
    const problem = passwordProblem(dto.newPassword, user.email ?? "");
    if (problem) throw new BadRequestException(problem);
    await this.setPassword(auth.userId, dto.newPassword);
    await this.sessions.revokeAll(auth.userId, auth.sessionId);
    if (user.email) this.passwordChangedEmail(user.email);
    await this.audit.record({
      action: "auth.password_changed",
      schoolId: auth.schoolId,
      userId: auth.userId,
      meta,
    });
  }

  // ---------- Sessions ----------

  async refresh(refreshToken: string): Promise<SignedIn> {
    const opened = await this.sessions.rotate(refreshToken);
    const context = await this.sessions.context(
      opened.userId,
      opened.schoolId,
      opened.sessionId,
      opened.support,
      new Date(),
      opened.profileId,
    );
    return {
      accessToken: await this.sessions.accessToken(context),
      refreshToken: opened.refreshToken,
      refreshExpiresAt: opened.expiresAt,
      profile: await this.profile(context),
    };
  }

  async logout(refreshToken: string | undefined, meta: RequestMeta) {
    if (!refreshToken) return;
    const session = await this.sessions.revokeByToken(refreshToken);
    if (session)
      await this.audit.record({
        action: "auth.signed_out",
        schoolId: session.schoolId,
        userId: session.userId,
        meta,
      });
  }

  async profile(context: AuthContext): Promise<Profile> {
    const [user, school, membership] = await Promise.all([
      this.prisma.db.user.findUniqueOrThrow({
        where: { id: context.userId },
        select: {
          id: true,
          displayName: true,
          email: true,
          phone: true,
          platformRole: true,
        },
      }),
      context.schoolId
        ? this.prisma.db.school.findUnique({
            where: { id: context.schoolId },
            select: {
              id: true,
              code: true,
              slug: true,
              name: true,
              plan: true,
              isDemo: true,
            },
          })
        : null,
      context.membershipId
        ? this.prisma.db.schoolMembership.findUnique({
            where: { id: context.membershipId },
            select: { studentNumber: true },
          })
        : null,
    ]);
    return {
      user: {
        id: user.id,
        name: user.displayName,
        email: user.email,
        phone: user.phone,
        studentNumber: membership?.studentNumber ?? null,
      },
      school: school
        ? {
            id: school.id,
            code: school.code,
            slug: school.slug,
            name: school.name,
            isDemo: school.isDemo,
          }
        : null,
      membershipId: context.membershipId,
      profileId: context.profileId,
      role: context.role,
      roleName: context.roleName,
      customRole: context.customRole,
      roles: context.roles,
      permissions: [...context.permissions].sort(),
      plan: school
        ? { code: school.plan, name: plans[school.plan].name }
        : null,
      features: [...context.features],
      entitlementsEnforced: this.entitlementsEnforced,
      canUsePlatform: isPlatformAdmin(user.platformRole),
      isPlatformOwner: context.isPlatformOwner,
      modules: [...context.modules],
      product: context.product,
      experience: context.experience,
      support: context.support
        ? {
            reason: context.support.reason,
            endsAt: context.support.endsAt.toISOString(),
          }
        : null,
      session: {
        id: context.sessionId,
        accessTokenExpiresIn: authPolicy.accessTokenMinutes * 60,
      },
    };
  }

  // ---------- Helpers ----------

  private async startSession(
    userId: string,
    schoolId: string | null,
    profileId: string | null,
    method: SignInMethod,
    meta: RequestMeta,
    now: Date,
  ): Promise<SignedIn> {
    // A profile that can't be opened (e.g. just deactivated): close the new
    // session and report the normal sign-in error.
    const opened = await this.sessions.open(
      userId,
      schoolId,
      profileId,
      method,
      meta,
      now,
    );
    let context: AuthContext;
    try {
      context = await this.sessions.context(
        userId,
        schoolId,
        opened.sessionId,
        null,
        now,
        profileId,
      );
    } catch {
      await this.sessions.revoke(opened.sessionId, now);
      throw new UnauthorizedException(messages.signInFailed);
    }
    await this.prisma.db.user.update({
      where: { id: userId },
      data: { ...unlocked, lastSignInAt: now },
    });
    await this.audit.record({
      action: "auth.signed_in",
      schoolId,
      userId,
      meta,
      detail: { method, role: context.role, profile: profileId },
    });
    return {
      accessToken: await this.sessions.accessToken(context),
      refreshToken: opened.refreshToken,
      refreshExpiresAt: opened.expiresAt,
      profile: await this.profile(context),
    };
  }

  /**
   * After a correct password (or code): one profile opens, several ask.
   * A role the sign-in asked for opens directly when the user holds it.
   */
  private async enter(
    userId: string,
    method: SignInMethod,
    meta: RequestMeta,
    now: Date,
    filter: ProfileFilter,
    request: RoleRequest = {},
  ): Promise<SignedIn | ChooseSchool> {
    const all = await this.profileOptions(userId, { ...filter, method });
    const asked = request.role
      ? all.filter(
          (option) =>
            option.role === request.role ||
            !!request.also?.includes(option.role),
        )
      : [];
    const options = asked.length || request.only ? asked : all;
    if (!options.length) {
      await this.audit.record({
        action: "auth.sign_in_failed",
        schoolId: filter.schoolId ?? undefined,
        userId,
        meta,
        detail: { reason: "no_active_profile" },
      });
      throw new UnauthorizedException(messages.signInFailed);
    }
    if (options.length === 1)
      return this.startSession(
        userId,
        options[0].school?.id ?? null,
        options[0].profile,
        method,
        meta,
        now,
      );
    await this.prisma.db.user.update({
      where: { id: userId },
      data: unlocked,
    });
    return {
      chooseSchool: true,
      selectionToken: await this.sessions.selectionToken(
        userId,
        method,
        filter.schoolId ?? null,
      ),
      options,
    };
  }

  /**
   * The profile matching a choice: a profile ID, or a school ID (or
   * "platform") where that school has just one profile for the user.
   */
  private pick(
    options: SignInChoice[],
    choice: { school?: string; profile?: string },
  ) {
    if (!choice.school && !choice.profile)
      throw new BadRequestException(messages.chooseProfile);
    const found = options.filter(
      (option) =>
        (!choice.profile || option.profile === choice.profile) &&
        (!choice.school ||
          (choice.school === "platform"
            ? !option.school
            : option.school?.id === choice.school)),
    );
    if (found.length > 1) throw new BadRequestException(messages.chooseProfile);
    if (!found.length) throw new ForbiddenException(messages.noSuchProfile);
    return found[0];
  }

  private schoolByCode(code: string) {
    return this.prisma.db.school.findFirst({
      where: { code: code.trim().toUpperCase(), isActive: true },
      select: { id: true },
    });
  }

  /**
   * Finds an account by email, or by student number within a school.
   * With no school, any active account is found by email; which schools it
   * may enter is decided afterwards (profileOptions).
   */
  private async findAccount(
    schoolId: string | null,
    identifier: string,
  ): Promise<Account | null> {
    const value = identifier.trim();
    if (!value) return null;
    if (!schoolId) {
      if (!value.includes("@")) return null;
      return this.prisma.db.user.findFirst({
        where: { email: value.toLowerCase(), isActive: true },
        select: accountSelect,
      });
    }
    const membership = await this.prisma.db.schoolMembership.findFirst({
      where: {
        schoolId,
        isActive: true,
        ...(value.includes("@")
          ? { user: { isActive: true, email: value.toLowerCase() } }
          : {
              user: { isActive: true },
              studentNumber: { equals: value, mode: "insensitive" },
            }),
      },
      select: { user: { select: accountSelect } },
    });
    return membership?.user ?? null;
  }

  private async findParentByPhone(schoolCode: string, input: string) {
    const phone = normalizePhone(input);
    const school = await this.schoolByCode(schoolCode);
    if (!phone || !school) return null;
    const parentRole = {
      isActive: true,
      confirmationRequestedAt: null,
      role: { code: "parent", isActive: true },
    };
    const membership = await this.prisma.db.schoolMembership.findFirst({
      where: {
        schoolId: school.id,
        isActive: true,
        user: { isActive: true, phone },
        roles: { some: parentRole },
      },
      select: {
        userId: true,
        roles: { where: parentRole, select: { id: true }, take: 1 },
      },
    });
    return membership?.roles[0]
      ? {
          userId: membership.userId,
          schoolId: school.id,
          profileId: membership.roles[0].id,
          phone,
        }
      : null;
  }

  /**
   * Creates a new code and cancels older ones. Returns null when a code was
   * sent less than resendSeconds ago, so repeated clicks don't spam.
   */
  private async issueCode(
    userId: string,
    schoolId: string | null,
    purpose: CodePurpose,
    minutes: number = authPolicy.codeMinutes,
    /** Skip the resend wait, e.g. when an admin resends an invite. */
    force = false,
  ): Promise<string | null> {
    const now = new Date();
    if (!force && (await this.resendWaitRunning(userId, purpose, now)))
      return null;
    const code = newCode();
    await this.storeCode(userId, schoolId, purpose, code, minutes, now);
    return code;
  }

  /**
   * Texts a code to a phone. With MSG91 on (SMS_PROVIDER=msg91), MSG91 makes,
   * texts and later checks the code and we keep its request id; otherwise we
   * make the code and send `text(code)` as an SMS. False while the resend
   * wait runs. Throws 503 if MSG91 fails, so nobody is told a code is on its
   * way when it isn't.
   */
  private async textCode(
    userId: string,
    schoolId: string | null,
    purpose: "SIGN_IN_OTP" | "CONTACT_PHONE",
    to: string,
    text: (code: string) => string,
  ): Promise<boolean> {
    if (!this.smsOtp.enabled) {
      const code = await this.issueCode(userId, schoolId, purpose);
      if (!code) return false;
      this.delivery.queueSms({ to, text: text(code) });
      return true;
    }
    const now = new Date();
    if (await this.resendWaitRunning(userId, purpose, now)) return false;
    const reqId = await this.smsOtp.send(to);
    // The real code is MSG91's. Our row stores a random one nobody knows,
    // so this row can only be used through MSG91's check.
    await this.storeCode(
      userId,
      schoolId,
      purpose,
      newCode(),
      authPolicy.codeMinutes,
      now,
      reqId,
    );
    return true;
  }

  private async resendWaitRunning(
    userId: string,
    purpose: CodePurpose,
    now: Date,
  ) {
    const latest = await this.prisma.db.oneTimeCode.findFirst({
      where: { userId, purpose, consumedAt: null },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    return Boolean(
      latest &&
      now.getTime() - latest.createdAt.getTime() <
        authPolicy.resendSeconds * 1000,
    );
  }

  /** Replaces any open code of this purpose with a new one. */
  private async storeCode(
    userId: string,
    schoolId: string | null,
    purpose: CodePurpose,
    code: string,
    minutes: number,
    now: Date,
    providerRef?: string,
  ) {
    await this.prisma.db.$transaction([
      this.prisma.db.oneTimeCode.updateMany({
        where: { userId, purpose, consumedAt: null },
        data: { consumedAt: now },
      }),
      this.prisma.db.oneTimeCode.create({
        data: {
          userId,
          schoolId,
          purpose,
          codeHash: codeDigest(this.secret, userId, purpose, code),
          providerRef: providerRef ?? null,
          expiresAt: new Date(now.getTime() + minutes * 60_000),
          createdAt: now,
        },
      }),
    ]);
  }

  /** Checks a code and marks it used. Throws with the reason if it fails. */
  private async consumeCode(
    userId: string,
    purpose: CodePurpose,
    code: string,
    meta: RequestMeta,
  ) {
    const now = new Date();
    const entry = await this.prisma.db.oneTimeCode.findFirst({
      where: { userId, purpose, consumedAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (!entry) throw new BadRequestException(messages.codeInvalid);
    if (entry.expiresAt <= now)
      throw new BadRequestException(messages.codeExpired);
    if (entry.attempts >= authPolicy.codeAttempts)
      throw new BadRequestException(messages.codeTooManyTries);

    const right = entry.providerRef
      ? // MSG91 made this code: only MSG91 can check it. If MSG91 fails, this
        // throws 503 and the try is not counted.
        await this.smsOtp.verify(entry.providerRef, code)
      : sameHex(entry.codeHash, codeDigest(this.secret, userId, purpose, code));
    if (!right) {
      const attempts = entry.attempts + 1;
      await this.prisma.db.oneTimeCode.update({
        where: { id: entry.id },
        data: { attempts },
      });
      await this.audit.record({
        action: "auth.code_failed",
        schoolId: entry.schoolId,
        userId,
        meta,
        detail: { purpose, attempts },
      });
      throw new BadRequestException(
        attempts >= authPolicy.codeAttempts
          ? messages.codeTooManyTries
          : "That code is incorrect.",
      );
    }

    const { count } = await this.prisma.db.oneTimeCode.updateMany({
      where: { id: entry.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (count !== 1) throw new BadRequestException(messages.codeInvalid);
  }

  private async setPassword(userId: string, password: string) {
    await this.prisma.db.user.update({
      where: { id: userId },
      data: {
        passwordHash: await hashPassword(password),
        passwordChangedAt: new Date(),
        ...unlocked,
      },
    });
  }

  private passwordChangedEmail(to: string) {
    this.delivery.queueEmail({
      to,
      subject: "Your LessonBox password was changed",
      text: "Your LessonBox password was changed. If this wasn't you, contact your school office.",
    });
  }
}
