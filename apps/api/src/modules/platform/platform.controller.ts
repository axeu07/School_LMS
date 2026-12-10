import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  Res,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { accessTokenResponse } from "../auth/auth.controller";
import { AuthService } from "../auth/auth.service";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  PlatformOnly,
  PlatformOwnerOnly,
} from "../auth/decorators";
import { BrandingDto } from "../institutions/branding.dto";
import {
  AddPlatformAdminDto,
  ConfirmPasswordDto,
  CreateSchoolDto,
  InviteDto,
  StartSupportDto,
  UpdateSchoolDto,
} from "./platform.dto";
import { PlatformAdminsService } from "./platform-admins.service";
import { PlatformService } from "./platform.service";

/** Super Admin console. Platform sessions only; every change is audited. */
@PlatformOnly()
@Controller("platform")
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly auth: AuthService,
    private readonly admins_: PlatformAdminsService,
  ) {}

  @Get("catalog")
  catalog() {
    return this.platform.catalog();
  }

  @Get("schools")
  list() {
    return this.platform.list();
  }

  @Post("schools")
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateSchoolDto,
    @Req() request: Request,
  ) {
    return this.platform.create(dto, auth, requestMeta(request));
  }

  @Patch("schools/:id")
  update(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateSchoolDto,
    @Req() request: Request,
  ) {
    return this.platform.update(id, dto, auth, requestMeta(request));
  }

  @Put("schools/:id/branding")
  branding(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: BrandingDto,
    @Req() request: Request,
  ) {
    return this.platform.updateBranding(id, dto, auth, requestMeta(request));
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("schools/:id/invite")
  @HttpCode(HttpStatus.ACCEPTED)
  invite(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: InviteDto,
    @Req() request: Request,
  ) {
    return this.platform.resendInvite(
      id,
      dto.email,
      auth,
      requestMeta(request),
    );
  }

  @Get("admins")
  admins() {
    return this.admins_.list();
  }

  /** Platform Owner only; asks for the owner's password again. */
  @PlatformOwnerOnly()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("admins")
  addAdmin(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: AddPlatformAdminDto,
    @Req() request: Request,
  ) {
    return this.admins_.add(auth, dto, requestMeta(request));
  }

  @PlatformOwnerOnly()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("admins/:id/remove")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeAdmin(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ConfirmPasswordDto,
    @Req() request: Request,
  ) {
    await this.admins_.remove(
      auth,
      id,
      dto.currentPassword,
      requestMeta(request),
    );
  }

  /** Start acting as a school's School Admin (time-limited, audited). */
  @Post("support")
  @HttpCode(HttpStatus.OK)
  async support(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: StartSupportDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return accessTokenResponse(
      response,
      await this.auth.startSupport(
        auth,
        dto.schoolId,
        dto.reason,
        requestMeta(request),
      ),
    );
  }
}
