import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import type { AccessTokenPayload, AuthedRequest } from "./auth.types";
import { tokenAudience, tokenIssuer } from "./auth.policy";
import {
  ALLOW_PLATFORM,
  IS_PUBLIC,
  PLATFORM_ONLY,
  PLATFORM_OWNER_ONLY,
  REQUIRED_MODULE,
  REQUIRED_PERMISSIONS,
  SCHOOL_SESSION,
} from "./decorators";
import { SessionsService } from "./sessions.service";

/**
 * Applied to every route. Checks the bearer access token, then confirms the
 * session behind it is still open (not signed out, idle or expired).
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly sessions: SessionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token] = (request.headers.authorization ?? "").split(" ");
    if (scheme !== "Bearer" || !token) throw new UnauthorizedException();

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        algorithms: ["HS256"],
        issuer: tokenIssuer,
        audience: tokenAudience,
      });
    } catch {
      throw new UnauthorizedException();
    }

    request.auth = await this.sessions.resolve(payload);
    return true;
  }
}

const denied = "You don't have access to this.";

/**
 * Enforces @PlatformOnly, @PlatformOwnerOnly, @SchoolSession,
 * @RequirePermissions and @RequireModule. A platform role never implies
 * school permissions: a Super Admin reaches school routes only through an
 * audited support session or a route marked @AllowPlatform().
 */
const alumniRoute = /\/school\/(alumni|communication|branding|profile)(\/|$)/;
/** A vendor is an outside company: its orders and chat, and the school's look. */
const vendorRoute = /\/school\/(vendors|branding)(\/|$)/;

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const read = <T>(key: string) =>
      this.reflector.getAllAndOverride<T | undefined>(key, targets);
    const required = read<string[]>(REQUIRED_PERMISSIONS) ?? [];
    const platformOnly = read<boolean>(PLATFORM_ONLY) ?? false;
    const ownerOnly = read<boolean>(PLATFORM_OWNER_ONLY) ?? false;
    const schoolSession = read<boolean>(SCHOOL_SESSION) ?? false;
    const module = read<string>(REQUIRED_MODULE);
    if (
      !required.length &&
      !platformOnly &&
      !ownerOnly &&
      !schoolSession &&
      !module
    )
      return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const auth = request.auth;
    if (!auth) throw new UnauthorizedException();
    // Phase 4C: an Alumni profile reaches only its portal, the shared bell
    // and the school's branding, never a module built for current members.
    if (auth.role === "alumni" && !alumniRoute.test(request.path))
      throw new ForbiddenException(denied);
    if (auth.role === "vendor" && !vendorRoute.test(request.path))
      throw new ForbiddenException(denied);

    if (ownerOnly) {
      if (auth.isSuperAdmin && auth.isPlatformOwner) return true;
      throw new ForbiddenException(
        "Only the Platform Owner can manage Super Admins.",
      );
    }
    if (platformOnly) {
      if (auth.isSuperAdmin) return true;
      throw new ForbiddenException(denied);
    }
    if (auth.isSuperAdmin) {
      if (required.length && read<boolean>(ALLOW_PLATFORM)) return true;
      throw new ForbiddenException(denied);
    }
    if (!auth.schoolId) throw new ForbiddenException(denied);
    if (module && !auth.modules.has(module))
      throw new ForbiddenException(
        "This module isn't switched on for your school.",
      );
    if (!required.every((code) => auth.permissions.has(code)))
      throw new ForbiddenException(denied);
    return true;
  }
}
