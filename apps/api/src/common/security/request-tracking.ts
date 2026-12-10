import { ArgumentsHost, Catch, HttpException, Logger } from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/**
 * Rate-limit keys (StudioDeck's per-account throttling, adapted):
 * - a signed-in request counts against its user, so a whole school behind
 *   one network address isn't limited as one person;
 * - a sign-in attempt counts against the IP *and* the account it names, so
 *   one family's attempts don't block the rest of the school;
 * - a token refresh (or another call carrying the refresh cookie) counts
 *   against that session, so a school's reloads don't share one limit;
 * - anything else counts against the IP.
 * A separate per-IP ceiling (the "ip" throttler) still caps each address.
 */
export function accountTracker(secret: string) {
  const key = Buffer.from(secret);
  return (request: Record<string, unknown>): string => {
    const req = request as unknown as Request;
    const ip = req.ip ?? "unknown";
    const user = verifiedSubject(req.headers.authorization, key);
    if (user) return "user:" + user;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const named = [body.identifier, body.phone, body.email].find(
      (value): value is string => typeof value === "string" && value !== "",
    );
    if (named)
      return (
        "ip:" +
        ip +
        ":account:" +
        createHash("sha256").update(named.trim().toLowerCase()).digest("hex")
      );
    const session = refreshCookie.exec(String(req.headers.cookie ?? ""))?.[1];
    if (session)
      return "session:" + createHash("sha256").update(session).digest("hex");
    return "ip:" + ip;
  };
}

const refreshCookie = /(?:^|;\s*)acadmaxis_rt=([^;]+)/;

export const ipTracker = (request: Record<string, unknown>) =>
  "ip:" + ((request as unknown as Request).ip ?? "unknown");

/** The `sub` of a valid, unexpired HS256 access token, else null. */
function verifiedSubject(header: unknown, key: Buffer): string | null {
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return null;
  const [head, payload, signature] = header.slice(7).split(".");
  if (!head || !payload || !signature) return null;
  const expected = createHmac("sha256", key)
    .update(head + "." + payload)
    .digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  try {
    const claims = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { sub?: unknown; exp?: unknown };
    if (typeof claims.exp === "number" && claims.exp * 1000 < Date.now())
      return null;
    return typeof claims.sub === "string" ? claims.sub : null;
  } catch {
    return null;
  }
}

const requestIdPattern = /^[A-Za-z0-9-]{8,64}$/;

/** Gives each request an ID (or keeps a well-formed incoming one). */
export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.headers["x-request-id"];
  const id =
    typeof incoming === "string" && requestIdPattern.test(incoming)
      ? incoming
      : randomUUID();
  (req as Request & { id?: string }).id = id;
  res.setHeader("x-request-id", id);
  next();
}

/**
 * Logs unexpected errors with the request ID; the client sees only Nest's
 * generic "Internal server error" plus the ID to quote to support.
 */
@Catch()
export class ErrorLoggingFilter extends BaseExceptionFilter {
  private readonly logger = new Logger("Errors");

  catch(exception: unknown, host: ArgumentsHost) {
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) {
      const req = host.switchToHttp().getRequest<Request & { id?: string }>();
      this.logger.error(
        req.method + " " + req.originalUrl + " [" + (req.id ?? "-") + "]",
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    super.catch(exception, host);
  }
}
