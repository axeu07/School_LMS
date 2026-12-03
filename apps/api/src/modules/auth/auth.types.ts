import type { Request } from "express";
import type { AppRole } from "./permissions";
import type { Experience, ProductType } from "../platform/products";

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
  /**
   * The profile (role assignment) this session acts as. Someone with several
   * roles in a school (e.g. Teacher and Parent) picks one; permissions and
   * record access come from that role only, never from a combination.
   * Null for platform and support sessions.
   */
  profileId: string | null;
  /** The workspace the profile opens. */
  role: AppRole;
  /** Always just `role`: kept for code that checks a list of roles. */
  roles: AppRole[];
  /** The role's name, e.g. "Teacher" or a custom role such as "Exam Lead". */
  roleName: string;
  /**
   * A school's custom role (it opens a built-in workspace, see baseRole):
   * the web app shows only the pages its permissions allow.
   */
  customRole: boolean;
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
  /** The school's product (sets defaults only); null on the platform. */
  product: ProductType | null;
  /** Who signs in and which dashboard opens; null on the platform. */
  experience: Experience | null;
  /** A platform session that is not supporting a school. */
  isSuperAdmin: boolean;
  /** The Platform Owner, who alone may add or remove Super Admins. */
  isPlatformOwner: boolean;
  /** Set while a Super Admin supports a school. */
  support: SupportAccess | null;
}

/**
 * The token names the session and the school, role and profile it was
 * issued for; each request checks them against the session (so a token from
 * before a profile switch stops working).
 */
export interface AccessTokenPayload {
  sub: string;
  sid: string;
  sch: string | null;
  /** Profile (role assignment) ID; null for platform and support sessions. */
  prf: string | null;
  rol: string;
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
