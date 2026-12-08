import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
  Req,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { PrismaService } from "../../database/prisma.service";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  Public,
  RequirePermissions,
  SchoolSession,
} from "../auth/decorators";
import { BrandingDto } from "./branding.dto";
import { brandingOf, brandingSelect, type Theme } from "./branding.rules";
import { BrandingService } from "./branding.service";

const publicLookup = { default: { limit: 30, ttl: 60_000 } };

@Controller("schools")
export class SchoolsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Public branding for a school's sign-in page, found by its code. */
  @Public()
  @Throttle(publicLookup)
  @Get("by-code/:code")
  async byCode(@Param("code") code: string) {
    const value = code.trim().toUpperCase();
    const school = /^[A-Z0-9-]{2,16}$/.test(value)
      ? await this.prisma.db.school.findFirst({
          where: { code: value, isActive: true },
          select: {
            code: true,
            slug: true,
            name: true,
            logoUrl: true,
            theme: true,
          },
        })
      : null;
    if (!school)
      throw new NotFoundException("We couldn't find a school with that code.");
    const theme = (school.theme ?? {}) as Theme;
    return {
      code: school.code,
      slug: school.slug,
      name: school.name,
      logoUrl: school.logoUrl,
      primary: theme.primary ?? null,
      tagline: theme.tagline ?? null,
      welcome: theme.welcome ?? null,
    };
  }

  /**
   * Public branding in the web app's shape, found the way "Find your school"
   * finds it: by code, subdomain (optionally with the domain) or sign-in
   * address (slug). Only active schools are found.
   */
  @Public()
  @Throttle(publicLookup)
  @Get("lookup/:key")
  async lookup(@Param("key") key: string) {
    const value = key
      .trim()
      .toLowerCase()
      .replace(/\.(?:lessonbox|acadmaxis)\.[a-z.]+$/, "");
    const school = /^[a-z0-9-]{2,80}$/.test(value)
      ? await this.prisma.db.school.findFirst({
          where: {
            isActive: true,
            OR: [
              { code: value.toUpperCase() },
              { subdomain: value },
              { slug: value },
            ],
          },
          select: brandingSelect,
        })
      : null;
    if (!school)
      throw new NotFoundException(
        "We couldn't find a school with that code. Check it with your school office.",
      );
    return brandingOf(school);
  }
}

/** The signed-in school's own settings. */
@Controller("school")
export class SchoolSettingsController {
  constructor(private readonly branding: BrandingService) {}

  @SchoolSession()
  @Get("branding")
  get(@CurrentAuth() auth: AuthContext) {
    return this.branding.get(auth.schoolId!);
  }

  @RequirePermissions("school.settings.manage")
  @Put("branding")
  update(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: BrandingDto,
    @Req() request: Request,
  ) {
    return this.branding.update(auth.schoolId!, dto, {
      userId: auth.userId,
      meta: requestMeta(request),
      supportSessionId: auth.support ? auth.sessionId : undefined,
    });
  }
}
