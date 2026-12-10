import {
  createParamDecorator,
  SetMetadata,
  UnauthorizedException,
  type ExecutionContext,
} from "@nestjs/common";
import type { ModuleKey } from "../platform/modules";
import type { AuthContext, AuthedRequest } from "./auth.types";
import type { PermissionCode } from "./permissions";

export const IS_PUBLIC = "auth:isPublic";
export const REQUIRED_PERMISSIONS = "auth:permissions";
export const ALLOW_PLATFORM = "auth:allowPlatform";
export const PLATFORM_ONLY = "auth:platformOnly";
export const SCHOOL_SESSION = "auth:schoolSession";
export const REQUIRED_MODULE = "auth:module";
export const PLATFORM_OWNER_ONLY = "auth:platformOwnerOnly";

/** The route needs no sign-in. Every other route does. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * The route acts in the signed-in school, and the user must hold every
 * listed permission there. Platform sessions are refused unless the route
 * also has @AllowPlatform().
 */
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

/** A route with @RequirePermissions that a platform session may also use. */
export const AllowPlatform = () => SetMetadata(ALLOW_PLATFORM, true);

/** Super Admin platform sessions only (not while supporting a school). */
export const PlatformOnly = () => SetMetadata(PLATFORM_ONLY, true);

/** Any signed-in school session, including a support session. */
export const SchoolSession = () => SetMetadata(SCHOOL_SESSION, true);

/**
 * The module must be switched on for the school (always enforced), and in
 * its plan when ENTITLEMENTS_ENFORCED=true. See modules/platform/modules.ts.
 */
export const RequireModule = (module: ModuleKey) =>
  SetMetadata(REQUIRED_MODULE, module);

/** The Platform Owner only, e.g. to add or remove Super Admins. */
export const PlatformOwnerOnly = () => SetMetadata(PLATFORM_OWNER_ONLY, true);

/** The signed-in user's AuthContext. */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const auth = context.switchToHttp().getRequest<AuthedRequest>().auth;
    if (!auth) throw new UnauthorizedException();
    return auth;
  },
);
