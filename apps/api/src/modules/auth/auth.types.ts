import type { Request } from "express";
import type { AppRole } from "./permissions";

/** A Super Admin working inside one school (an audited support session). */
export interface SupportAccess {
  schoolId: string;
  reason: string;
  endsAt: Date;
}

/** Who is making the request. Set by AccessTokenGuard. */
export interface AuthContext {
  userId: string;
  sessionId: string;
  /**
   * The school this request acts in. Null for a platform (Super Admin)
   * session; the supported school during a support session.
   */
  schoolId: string | null;
  membershipId: string | null;
  role: AppRole;
  roles: AppRole[];
  /** School permissions. A platform session holds none: see PlatformOnly. */
  permissions: ReadonlySet<string>;
  /** Plan features (future commercial use; every feature on the platform). */
  features: ReadonlySet<string>;
  /**
   * Modules the school's users may open: the Super Admin's switches for the
   * school (always enforced), narrowed by the plan only when entitlements
   * are enforced. Every module on the platform.
   */
  modules: ReadonlySet<string>;
  /** A platform session that is not supporting a school. */
  isSuperAdmin: boolean;
  /** The Platform Owner, who alone may add or remove Super Admins. */
  isPlatformOwner: boolean;
  /** Set while a Super Admin supports a school. */
  support: SupportAccess | null;
}

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  sch: string | null;
}

export type AuthedRequest = Request & { auth?: AuthContext };

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export function requestMeta(request: Request): RequestMeta {
  const agent = request.headers["user-agent"];
  return {
    ipAddress: request.ip?.slice(0, 64) ?? null,
    userAgent: typeof agent === "string" ? agent.slice(0, 400) : null,
  };
}

/** Audit fields for an action taken by this session. */
export function auditActor(auth: AuthContext, meta: RequestMeta) {
  return {
    schoolId: auth.schoolId,
    userId: auth.userId,
    meta,
    supportSessionId: auth.support ? auth.sessionId : undefined,
  };
}
