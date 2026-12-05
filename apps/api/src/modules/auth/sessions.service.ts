import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { SignInMethod } from "../../generated/prisma/client";
import { PrismaService } from "../../database/prisma.service";
import {
  authPolicy,
  messages,
  selectionAudience,
  tokenAudience,
  tokenIssuer,
} from "./auth.policy";
import { ConfigService } from "@nestjs/config";
import type { ApiConfiguration } from "../../config/api.config";
import { effectiveFeatures, featureKeys } from "../platform/features";
import { accessibleModules, moduleKeys } from "../platform/modules";
import {
  effectiveExperience,
  productOf,
  roleSignsIn,
} from "../platform/products";
import { isPlatformAdmin } from "./permissions";
import type {
  AccessTokenPayload,
  AuthContext,
  RequestMeta,
  SupportAccess,
} from "./auth.types";
import { primaryRole, schoolRoles } from "./permissions";
import { newRefreshToken, sha256Hex } from "./tokens";

const minute = 60_000;
/** Don't write lastUsedAt on every request; once a minute is enough. */
const touchEveryMs = minute;

export interface OpenedSession {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
  userId: string;
  schoolId: string | null;
  /** The profile (role assignment) a school session acts as. */
  profileId: string | null;
  support?: SupportAccess | null;
}

function supportOf(session: {
  supportSchoolId: string | null;
  supportReason: string | null;
  supportEndsAt: Date | null;
}): SupportAccess | null {
  return session.supportSchoolId && session.supportEndsAt
    ? {
        schoolId: session.supportSchoolId,
        reason: session.supportReason ?? "",
        endsAt: session.supportEndsAt,
      }
    : null;
}

@Injectable()
export class SessionsService {
  private readonly entitlementsEnforced: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.entitlementsEnforced =
      config.getOrThrow<ApiConfiguration>("api").entitlementsEnforced;
  }

  async open(
    userId: string,
    schoolId: string | null,
    profileId: string | null,
    method: SignInMethod,
    meta: RequestMeta,
    now = new Date(),
  ): Promise<OpenedSession> {
    const refreshToken = newRefreshToken();
    const expiresAt = new Date(
      now.getTime() + authPolicy.sessionMaxHours * 60 * minute,
    );
    const session = await this.prisma.db.authSession.create({
      data: {
        userId,
        schoolId,
        membershipRoleId: profileId,
        method,
        refreshTokenHash: sha256Hex(refreshToken),
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        lastUsedAt: now,
        expiresAt,
      },
      select: { id: true },
    });
    return {
      sessionId: session.id,
      refreshToken,
      expiresAt,
      userId,
      schoolId,
      profileId,
    };
  }

  /**
   * Moves an open session to another school or profile (in-app switching),
   * keeping its absolute end, and replaces its refresh token. Access tokens
   * issued before the move stop working: they name the old profile.
   */
  async move(
    sessionId: string,
    schoolId: string | null,
    profileId: string | null,
    now = new Date(),
  ): Promise<OpenedSession> {
    const next = newRefreshToken();
    const { count } = await this.prisma.db.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: {
        schoolId,
        membershipRoleId: profileId,
        supportSchoolId: null,
        supportReason: null,
        supportEndsAt: null,
        refreshTokenHash: sha256Hex(next),
        lastUsedAt: now,
      },
    });
    if (count !== 1) throw new UnauthorizedException(messages.sessionEnded);
    const session = await this.prisma.db.authSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { userId: true, expiresAt: true },
    });
    return {
      sessionId,
      refreshToken: next,
      expiresAt: session.expiresAt,
      userId: session.userId,
      schoolId,
      profileId,
    };
  }

  /**
   * Swaps a refresh token for a new one. Each token works once; a second use
   * (or a concurrent refresh that lost the race) is rejected.
   */
  async rotate(refreshToken: string, now = new Date()): Promise<OpenedSession> {
    const oldHash = sha256Hex(refreshToken);
    const session = await this.prisma.db.authSession.findUnique({
      where: { refreshTokenHash: oldHash },
    });
    if (!session) throw new UnauthorizedException(messages.sessionEnded);
    await this.assertOpen(session, now);

    const next = newRefreshToken();
    const { count } = await this.prisma.db.authSession.updateMany({
      where: { id: session.id, refreshTokenHash: oldHash, revokedAt: null },
      data: { refreshTokenHash: sha256Hex(next), lastUsedAt: now },
    });
    if (count !== 1) throw new UnauthorizedException(messages.sessionEnded);
    return {
      sessionId: session.id,
      refreshToken: next,
      expiresAt: session.expiresAt,
      userId: session.userId,
      schoolId: session.schoolId,
      profileId: session.membershipRoleId,
      support: supportOf(session),
    };
  }

  /**
   * Builds the request's AuthContext, or rejects if the session has ended or
   * the token was issued for a different school, role or profile than the
   * session now has (e.g. before a profile switch).
   */
  async resolve(
    token: AccessTokenPayload,
    now = new Date(),
  ): Promise<AuthContext> {
    const session = await this.prisma.db.authSession.findUnique({
      where: { id: token.sid },
    });
    if (!session || session.userId !== token.sub)
      throw new UnauthorizedException(messages.sessionEnded);
    await this.assertOpen(session, now);
    const context = await this.context(
      token.sub,
      session.schoolId,
      session.id,
      supportOf(session),
      now,
      session.membershipRoleId,
    );
    if (
      context.schoolId !== token.sch ||
      context.profileId !== (token.prf ?? null) ||
      context.role !== token.rol
    )
      throw new UnauthorizedException(messages.sessionEnded);
    if (now.getTime() - session.lastUsedAt.getTime() > touchEveryMs) {
      await this.prisma.db.authSession.update({
        where: { id: session.id },
        data: { lastUsedAt: now },
      });
    }
    return context;
  }

  async revokeByToken(refreshToken: string, now = new Date()) {
    const session = await this.prisma.db.authSession.findUnique({
      where: { refreshTokenHash: sha256Hex(refreshToken) },
      select: { id: true, userId: true, schoolId: true },
    });
    if (!session) return null;
    await this.revoke(session.id, now);
    return session;
  }

  async revoke(sessionId: string, now = new Date()) {
    await this.prisma.db.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  /** Signs the user out everywhere, optionally keeping the current device. */
  async revokeAll(userId: string, exceptSessionId?: string, now = new Date()) {
    await this.prisma.db.authSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: now },
    });
  }

  /**
   * After an email sign-in that opens several schools, this short-lived
   * token lets the user pick one without typing the password again.
   */
  selectionToken(
    userId: string,
    method: SignInMethod,
    schoolId: string | null = null,
  ): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, mth: method, sch: schoolId },
      {
        expiresIn: authPolicy.selectionMinutes * 60,
        issuer: tokenIssuer,
        audience: selectionAudience,
      },
    );
  }

  async readSelectionToken(token: string) {
    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        mth: SignInMethod;
        sch?: string | null;
      }>(token, {
        algorithms: ["HS256"],
        issuer: tokenIssuer,
        audience: selectionAudience,
      });
      // A sign-in at one school's page chooses among that school's profiles.
      return {
        userId: payload.sub,
        method: payload.mth,
        schoolId: payload.sch ?? null,
      };
    } catch {
      throw new UnauthorizedException(messages.selectionExpired);
    }
  }

  accessToken(context: AuthContext): Promise<string> {
    const payload: AccessTokenPayload = {
      sub: context.userId,
      sid: context.sessionId,
      sch: context.schoolId,
      prf: context.profileId,
      rol: context.role,
    };
    return this.jwt.signAsync(payload, {
      expiresIn: authPolicy.accessTokenMinutes * 60,
      issuer: tokenIssuer,
      audience: tokenAudience,
    });
  }

  /** Starts or ends support mode on a platform session. */
  async setSupport(sessionId: string, support: SupportAccess | null) {
    await this.prisma.db.authSession.update({
      where: { id: sessionId },
      data: {
        supportSchoolId: support?.schoolId ?? null,
        supportReason: support?.reason ?? null,
        supportEndsAt: support?.endsAt ?? null,
      },
    });
  }

  /**
   * What the session may do: the permissions and record access of its one
   * profile (role assignment) in the session's school. Someone holding
   * several roles never gets them combined; they switch profiles instead.
   * A platform session holds no school permissions; during an unexpired
   * support session it acts as that school's School Admin.
   */
  async context(
    userId: string,
    schoolId: string | null,
    sessionId: string,
    support: SupportAccess | null = null,
    now = new Date(),
    profileId: string | null = null,
  ): Promise<AuthContext> {
    const user = await this.prisma.db.user.findUnique({
      where: { id: userId },
      select: { isActive: true, platformRole: true },
    });
    if (!user?.isActive) throw new UnauthorizedException(messages.sessionEnded);

    if (!schoolId) {
      if (!isPlatformAdmin(user.platformRole))
        throw new UnauthorizedException(messages.sessionEnded);
      const isPlatformOwner = user.platformRole === "PLATFORM_OWNER";
      const supported =
        support && support.endsAt > now
          ? await this.supportContext(userId, sessionId, support)
          : null;
      return (
        supported ?? {
          userId,
          sessionId,
          schoolId: null,
          membershipId: null,
          profileId: null,
          role: "super-admin",
          roles: ["super-admin"],
          roleName: isPlatformOwner ? "Platform Owner" : "Super Admin",
          customRole: false,
          permissions: new Set(),
          features: new Set(featureKeys),
          modules: new Set(moduleKeys),
          product: null,
          experience: null,
          isSuperAdmin: true,
          isPlatformOwner,
          support: null,
        }
      );
    }

    // A school session always names its profile.
    if (!profileId) throw new UnauthorizedException(messages.sessionEnded);
    const assignment = await this.prisma.db.membershipRole.findUnique({
      where: { id: profileId },
      select: {
        schoolId: true,
        confirmationRequestedAt: true,
        isActive: true,
        membership: {
          select: {
            id: true,
            userId: true,
            isActive: true,
            school: {
              select: {
                isActive: true,
                plan: true,
                featureOverrides: true,
                moduleSwitches: true,
                productType: true,
                experience: true,
              },
            },
          },
        },
        role: {
          select: {
            code: true,
            name: true,
            baseRole: true,
            isActive: true,
            permissions: {
              select: { permission: { select: { code: true } } },
            },
          },
        },
      },
    });
    // A custom role opens the workspace of its base role.
    const role = assignment
      ? primaryRole([assignment.role.baseRole ?? assignment.role.code])
      : undefined;
    if (
      !assignment ||
      !role ||
      assignment.schoolId !== schoolId ||
      assignment.membership.userId !== userId ||
      !assignment.isActive ||
      // A link to an existing account opens once its owner accepts it.
      assignment.confirmationRequestedAt ||
      !assignment.role.isActive ||
      !assignment.membership.isActive ||
      !assignment.membership.school.isActive
    )
      throw new UnauthorizedException(messages.sessionEnded);

    const school = assignment.membership.school;
    // A role that doesn't sign in at this school (e.g. children at a
    // preschool) ends its sessions at the next request.
    const experience = effectiveExperience(
      school.productType,
      school.experience,
    );
    if (!roleSignsIn(experience, role))
      throw new UnauthorizedException(messages.sessionEnded);
    // Alumni sessions end when the school switches the alumni module off.
    if (
      role === "alumni" &&
      !accessibleModules(school, this.entitlementsEnforced).includes("alumni")
    )
      throw new UnauthorizedException(messages.sessionEnded);
    return {
      userId,
      sessionId,
      schoolId,
      membershipId: assignment.membership.id,
      profileId,
      role,
      roles: [role],
      roleName: assignment.role.name,
      customRole: !(schoolRoles as readonly string[]).includes(
        assignment.role.code,
      ),
      permissions: new Set(
        assignment.role.permissions.map(({ permission }) => permission.code),
      ),
      features: new Set(
        effectiveFeatures(school.plan, school.featureOverrides),
      ),
      modules: new Set(accessibleModules(school, this.entitlementsEnforced)),
      product: productOf(school.productType),
      experience,
      isSuperAdmin: false,
      isPlatformOwner: false,
      support: null,
    };
  }

  /** School Admin access to the supported school, or null if it's closed. */
  private async supportContext(
    userId: string,
    sessionId: string,
    support: SupportAccess,
  ): Promise<AuthContext | null> {
    const school = await this.prisma.db.school.findUnique({
      where: { id: support.schoolId },
      select: {
        isActive: true,
        plan: true,
        featureOverrides: true,
        moduleSwitches: true,
        productType: true,
        experience: true,
        roles: {
          where: { code: "school-admin", isActive: true },
          select: {
            permissions: { select: { permission: { select: { code: true } } } },
          },
        },
      },
    });
    const adminRole = school?.roles[0];
    if (!school?.isActive || !adminRole) return null;
    return {
      userId,
      sessionId,
      schoolId: support.schoolId,
      membershipId: null,
      profileId: null,
      role: "school-admin",
      roles: ["school-admin"],
      roleName: "School Admin",
      customRole: false,
      permissions: new Set(
        adminRole.permissions.map(({ permission }) => permission.code),
      ),
      features: new Set(
        effectiveFeatures(school.plan, school.featureOverrides),
      ),
      modules: new Set(accessibleModules(school, this.entitlementsEnforced)),
      product: productOf(school.productType),
      experience: effectiveExperience(school.productType, school.experience),
      isSuperAdmin: false,
      isPlatformOwner: false,
      support,
    };
  }

  private async assertOpen(
    session: {
      id: string;
      revokedAt: Date | null;
      expiresAt: Date;
      lastUsedAt: Date;
    },
    now: Date,
  ) {
    if (session.revokedAt)
      throw new UnauthorizedException(messages.sessionEnded);
    if (session.expiresAt <= now) {
      await this.revoke(session.id, now);
      throw new UnauthorizedException(messages.sessionEnded);
    }
    const idleMs = now.getTime() - session.lastUsedAt.getTime();
    if (idleMs >= authPolicy.idleTimeoutMinutes * minute) {
      await this.revoke(session.id, now);
      throw new UnauthorizedException(messages.sessionIdle);
    }
  }
}
