import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import type { RequestMeta } from "../auth/auth.types";
import {
  brandingOf,
  brandingSelect,
  normalizeBranding,
  type BrandingInput,
  type Theme,
} from "./branding.rules";

export interface Actor {
  userId: string;
  meta: RequestMeta;
  supportSessionId?: string;
}

@Injectable()
export class BrandingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(schoolId: string) {
    const school = await this.prisma.db.school.findUnique({
      where: { id: schoolId },
      select: brandingSelect,
    });
    if (!school) throw new NotFoundException("School not found.");
    return brandingOf(school);
  }

  /**
   * Codes and subdomains are unique, and a subdomain may not match another
   * school's sign-in address (slug), so "find your school" is never ambiguous.
   */
  async assertAvailable(
    code: string,
    subdomain: string,
    exceptSchoolId?: string,
  ) {
    const clash = await this.prisma.db.school.findFirst({
      where: {
        ...(exceptSchoolId ? { id: { not: exceptSchoolId } } : {}),
        OR: [{ code }, { subdomain }, { slug: subdomain }],
      },
      select: { code: true },
    });
    if (!clash) return;
    throw new ConflictException(
      clash.code === code
        ? "Another school already uses this code."
        : "Another school already uses this subdomain.",
    );
  }

  async update(schoolId: string, input: BrandingInput, actor: Actor) {
    const next = normalizeBranding(input);
    const current = await this.prisma.db.school.findUnique({
      where: { id: schoolId },
      select: brandingSelect,
    });
    if (!current) throw new NotFoundException("School not found.");
    await this.assertAvailable(next.code, next.subdomain, schoolId);
    const theme = (current.theme ?? {}) as Theme & Record<string, unknown>;
    let updated;
    try {
      updated = await this.prisma.db.school.update({
        where: { id: schoolId },
        data: {
          name: next.displayName,
          code: next.code,
          subdomain: next.subdomain,
          logoUrl: next.logo || null,
          theme: {
            ...theme,
            primary: next.primary,
            tagline: next.tagline,
            welcome: next.welcome,
            subdomain: next.subdomain,
          },
        },
        select: brandingSelect,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new ConflictException(
          "Another school already uses this code or subdomain.",
        );
      throw error;
    }
    const before = brandingOf(current);
    const after = brandingOf(updated);
    await this.audit.record({
      action: "school.branding_updated",
      schoolId,
      userId: actor.userId,
      meta: actor.meta,
      supportSessionId: actor.supportSessionId,
      detail: {
        changed: (Object.keys(after) as (keyof typeof after)[]).filter(
          (key) => before[key] !== after[key],
        ),
        code: after.code,
        primary: after.primary,
      },
    });
    return after;
  }
}
