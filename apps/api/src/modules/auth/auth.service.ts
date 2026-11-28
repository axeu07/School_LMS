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
import { plans } from "../platform/features";
import { isPlatformAdmin, schoolRoles, type AppRole } from "./permissions";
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

/** An email sign-in that opens several schools: the user picks one. */
export interface ChooseSchool {
  chooseSchool: true;
  selectionToken: string;
  options: SignInOption[];
}

/** A school (or the platform console, when `school` is null) to enter. */
export interface SignInOption {
  school: ReturnType<typeof brandingOf> & { id: string };
  roles: AppRole[];
}
export type SignInChoice = Omit<SignInOption, "school"> & {
  school: SignInOption["school"] | null;
};

export interface Profile {
  user: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    studentNumber: string | null;
  };
  school: { id: string; code: string; slug: string; name: string } | null;
  role: string;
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
  /** Set while a Super Admin supports this school. */
  support: { reason: string; endsAt: string } | null;
  session: {
    id: string;
    idleTimeoutMinutes: number;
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
  ) {
    this.secret = config.getOrThrow<AuthConfiguration>("auth").secret;
    const api = config.getOrThrow<ApiConfiguration>("api");
    this.webAppUrl = api.webAppUrl;
    this.entitlementsEnforced = api.entitlementsEnforced;
  }

  // ---------- Password sign-in ----------

  /**
   * With a school code: signs in to that school. Without one: an email
   * sign-in that opens the user's only school (or the platform console), or
   * asks them to choose when they have several.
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

    if (school)
      return this.startSession(account.id, school.id, "PASSWORD", meta, now);
    return this.afterEmailSignIn(account.id, "PASSWORD", meta, now);
  }

  /** Step two of an email sign-in: enter the chosen school. */
  async select(
    selectionToken: string,
    choice: string,
    meta: RequestMeta,
  ): Promise<SignedIn> {
    const { userId, method } =
      await this.sessions.readSelectionToken(selectionToken);
    const option = this.pick(await this.signInOptions(userId), choice);
    return this.startSession(
      userId,
      option.school?.id ?? null,
      method,
      meta,
      new Date(),
    );
  }

  /** Schools (and the platform console) this user can enter. */
  async signInOptions(userId: string): Promise<SignInChoice[]> {
    const user = await this.prisma.db.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        platformRole: true,
        schoolMemberships: {
          where: { isActive: true, school: { isActive: true } },
          orderBy: { school: { name: "asc" } },
          select: {
            school: { select: brandingSelect },
            roles: {
              where: { role: { isActive: true } },
              select: { role: { select: { code: true } } },
            },
          },
        },
      },
    });
    if (!user?.isActive) return [];
    const options: SignInChoice[] = [];
    if (isPlatformAdmin(user.platformRole))
      options.push({ school: null, roles: ["super-admin"] });
    for (const membership of user.schoolMemberships) {
      const roles = schoolRoles.filter((code) =>
        membership.roles.some(({ role }) => role.code === code),
      );
      if (roles.length)
        options.push({
          school: {
            id: membership.school.id,
            ...brandingOf(membership.school),
          },
          roles,
        });
    }
    return options;
  }

  /** Moves a signed-in user to another of their schools (or the platform). */
  async switchSchool(
    auth: AuthContext,
    choice: string,
    meta: RequestMeta,
  ): Promise<SignedIn> {
    if (auth.support) throw new BadRequestException(messages.endSupportFirst);
    const option = this.pick(await this.signInOptions(auth.userId), choice);
    const current = await this.prisma.db.authSession.findUniqueOrThrow({
      where: { id: auth.sessionId },
      select: { method: true },
    });
    const now = new Date();
    await this.sessions.revoke(auth.sessionId, now);
    await this.audit.record({
      action: "auth.switched_school",
      schoolId: auth.schoolId,
      userId: auth.userId,
      meta,
      detail: { to: option.school?.code ?? "platform" },
    });
    return this.startSession(
      auth.userId,
      option.school?.id ?? null,
      current.method,
      meta,
      now,
    );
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
          " on ACADMAXIS. Sign in at " +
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
      subject: "Set up your ACADMAXIS account for " + invite.schoolName,
      text:
        invite.schoolName +
        " is ready on ACADMAXIS. Go to " +
        link +
        '?setup=1, choose "Set up your account" and enter your email and the code ' +
        code +
        ". The code expires in 72 hours. School code: " +
        invite.schoolCode +
        ".",
    });
    return "invited";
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
        subject: "You're now an ACADMAXIS Super Admin",
        text:
          "You've been made a Super Admin on ACADMAXIS. Sign in at " +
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
      subject: "Set up your ACADMAXIS Super Admin account",
      text:
        "You've been made a Super Admin on ACADMAXIS. Go to " +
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
      const code = await this.issueCode(
        parent.userId,
        parent.schoolId,
        "SIGN_IN_OTP",
      );
      if (code) {
        this.delivery.queueSms({
          to: parent.phone,
          text:
            code +
            " is your ACADMAXIS sign-in code. It expires in " +
            authPolicy.codeMinutes +
            " minutes. Don't share it with anyone.",
        });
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
    return this.startSession(
      parent.userId,
      parent.schoolId,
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
          subject: "Reset your ACADMAXIS password",
          text:
            "Use code " +
            code +
            " to reset your ACADMAXIS password. It expires in " +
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
    if (!account?.email) throw new BadRequestException(messages.codeInvalid);
    await this.consumeCode(account.id, purpose, dto.code, meta);
    await this.setPassword(account.id, dto.newPassword);
    await this.sessions.revokeAll(account.id);
    if (purpose === "PASSWORD_RESET") this.passwordChangedEmail(account.email);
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
          }
        : null,
      role: context.role,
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
      support: context.support
        ? {
            reason: context.support.reason,
            endsAt: context.support.endsAt.toISOString(),
          }
        : null,
      session: {
        id: context.sessionId,
        idleTimeoutMinutes: authPolicy.idleTimeoutMinutes,
        accessTokenExpiresIn: authPolicy.accessTokenMinutes * 60,
      },
    };
  }

  // ---------- Helpers ----------

  private async startSession(
    userId: string,
    schoolId: string | null,
    method: SignInMethod,
    meta: RequestMeta,
    now: Date,
  ): Promise<SignedIn> {
    // A member with no active role can't use the app: close the new session
    // and report the normal sign-in error.
    const opened = await this.sessions.open(
      userId,
      schoolId,
      method,
      meta,
      now,
    );
    let context: AuthContext;
    try {
      context = await this.sessions.context(userId, schoolId, opened.sessionId);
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
      detail: { method },
    });
    return {
      accessToken: await this.sessions.accessToken(context),
      refreshToken: opened.refreshToken,
      refreshExpiresAt: opened.expiresAt,
      profile: await this.profile(context),
    };
  }

  /** After a correct email password: one place opens, several ask. */
  private async afterEmailSignIn(
    userId: string,
    method: SignInMethod,
    meta: RequestMeta,
    now: Date,
  ): Promise<SignedIn | ChooseSchool> {
    const options = await this.signInOptions(userId);
    if (!options.length) {
      await this.audit.record({
        action: "auth.sign_in_failed",
        userId,
        meta,
        detail: { reason: "no_active_school" },
      });
      throw new UnauthorizedException(messages.signInFailed);
    }
    if (options.length === 1)
      return this.startSession(
        userId,
        options[0].school?.id ?? null,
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
      selectionToken: await this.sessions.selectionToken(userId, method),
      options: options as SignInOption[],
    };
  }

  /** The option matching a school ID, or "platform". */
  private pick(options: SignInChoice[], choice: string) {
    const option = options.find((item) =>
      choice === "platform" ? !item.school : item.school?.id === choice,
    );
    if (!option) throw new ForbiddenException(messages.noSuchSchool);
    return option;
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
   * may enter is decided afterwards (signInOptions).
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
    const membership = await this.prisma.db.schoolMembership.findFirst({
      where: {
        schoolId: school.id,
        isActive: true,
        user: { isActive: true, phone },
        roles: { some: { role: { code: "parent", isActive: true } } },
      },
      select: { userId: true },
    });
    return membership
      ? { userId: membership.userId, schoolId: school.id, phone }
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
    const latest = await this.prisma.db.oneTimeCode.findFirst({
      where: { userId, purpose, consumedAt: null },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (
      !force &&
      latest &&
      now.getTime() - latest.createdAt.getTime() <
        authPolicy.resendSeconds * 1000
    )
      return null;
    const code = newCode();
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
          expiresAt: new Date(now.getTime() + minutes * 60_000),
          createdAt: now,
        },
      }),
    ]);
    return code;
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

    if (
      !sameHex(entry.codeHash, codeDigest(this.secret, userId, purpose, code))
    ) {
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
      subject: "Your ACADMAXIS password was changed",
      text: "Your ACADMAXIS password was changed. If this wasn't you, contact your school office.",
    });
  }
}
