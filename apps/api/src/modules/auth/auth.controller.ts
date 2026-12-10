import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import type { AuthConfiguration } from "../../config/auth.config";
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  OtpRequestDto,
  OtpVerifyDto,
  ResetPasswordDto,
  SelectSchoolDto,
  SwitchSchoolDto,
} from "./auth.dto";
import { messages, refreshCookieName, refreshCookiePath } from "./auth.policy";
import { AuthService, type SignedIn } from "./auth.service";
import { requestMeta, type AuthContext } from "./auth.types";
import { CurrentAuth, Public } from "./decorators";

/**
 * Endpoints that check passwords or codes: 10 a minute for each account
 * from one address, and 300 a minute per address across accounts.
 */
const sensitive = {
  default: { limit: 10, ttl: 60_000 },
  ip: { limit: 300, ttl: 60_000 },
};

/**
 * Access tokens go in the response body (keep them in memory, send as
 * `Authorization: Bearer`). The refresh token is an httpOnly cookie scoped to
 * /api/auth, so page scripts can never read it.
 */
@Controller("auth")
export class AuthController {
  private readonly secureCookies: boolean;

  constructor(
    private readonly auth: AuthService,
    config: ConfigService,
  ) {
    this.secureCookies =
      config.getOrThrow<AuthConfiguration>("auth").secureCookies;
  }

  @Public()
  @Throttle(sensitive)
  @Post("login")
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(dto, requestMeta(request));
    if ("chooseSchool" in result) {
      response.setHeader("Cache-Control", "no-store");
      return result;
    }
    return this.signedIn(response, result);
  }

  /** Step two of an email sign-in that opened several schools. */
  @Public()
  @Throttle(sensitive)
  @Post("select")
  @HttpCode(HttpStatus.OK)
  async select(
    @Body() dto: SelectSchoolDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.signedIn(
      response,
      await this.auth.select(
        dto.selectionToken,
        { school: dto.school, profile: dto.profile },
        requestMeta(request),
      ),
    );
  }

  /**
   * Profiles the signed-in user can switch to: their roles in each school,
   * and the platform console for Super Admins.
   */
  @Get(["schools", "profiles"])
  async profiles(@CurrentAuth() auth: AuthContext) {
    return {
      current: auth.profileId,
      options: await this.auth.switchOptions(auth),
    };
  }

  /** Profiles schools linked to this account, waiting for the owner. */
  @Get("invitations")
  invitations(@CurrentAuth() auth: AuthContext) {
    return this.auth.invitations(auth);
  }

  @Throttle(sensitive)
  @Post("invitations/:id/accept")
  @HttpCode(HttpStatus.NO_CONTENT)
  async acceptInvitation(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    await this.auth.acceptInvitation(auth, id, requestMeta(request));
  }

  @Throttle(sensitive)
  @Post("switch")
  @HttpCode(HttpStatus.OK)
  async switchSchool(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: SwitchSchoolDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.signedIn(
      response,
      await this.auth.switchProfile(
        auth,
        { school: dto.school, profile: dto.profile },
        requestMeta(request),
      ),
    );
  }

  /**
   * First password with a setup code: staff from their invite email,
   * students with their student number and the school's activation code.
   */
  @Public()
  @Throttle(sensitive)
  @Post("account/setup")
  @HttpCode(HttpStatus.NO_CONTENT)
  async setupAccount(@Body() dto: ResetPasswordDto, @Req() request: Request) {
    await this.auth.setupAccount(dto, requestMeta(request));
  }

  /** Ends a Super Admin support session and returns to the platform. */
  @Post("support/end")
  @HttpCode(HttpStatus.OK)
  async endSupport(
    @CurrentAuth() auth: AuthContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return accessTokenResponse(
      response,
      await this.auth.endSupport(auth, requestMeta(request)),
    );
  }

  @Public()
  @Throttle(sensitive)
  @Post("otp/request")
  @HttpCode(HttpStatus.ACCEPTED)
  requestOtp(@Body() dto: OtpRequestDto, @Req() request: Request) {
    return this.auth.requestOtp(dto, requestMeta(request));
  }

  @Public()
  @Throttle(sensitive)
  @Post("otp/verify")
  @HttpCode(HttpStatus.OK)
  async verifyOtp(
    @Body() dto: OtpVerifyDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.signedIn(
      response,
      await this.auth.verifyOtp(dto, requestMeta(request)),
    );
  }

  @Public()
  @Throttle(sensitive)
  @Post("password/forgot")
  @HttpCode(HttpStatus.ACCEPTED)
  forgotPassword(@Body() dto: ForgotPasswordDto, @Req() request: Request) {
    return this.auth.forgotPassword(dto, requestMeta(request));
  }

  @Public()
  @Throttle(sensitive)
  @Post("password/reset")
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() request: Request) {
    await this.auth.resetPassword(dto, requestMeta(request));
  }

  @Throttle(sensitive)
  @Post("password/change")
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
  ) {
    await this.auth.changePassword(auth, dto, requestMeta(request));
  }

  /** Swaps the refresh cookie for a new access token (and a new cookie). */
  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const token = this.cookie(request);
    if (!token) throw new UnauthorizedException(messages.sessionEnded);
    try {
      return this.signedIn(response, await this.auth.refresh(token));
    } catch (error) {
      this.clearCookie(response);
      throw error;
    }
  }

  @Public()
  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.logout(this.cookie(request), requestMeta(request));
    this.clearCookie(response);
  }

  @Get("me")
  me(@CurrentAuth() auth: AuthContext) {
    return this.auth.profile(auth);
  }

  private signedIn(response: Response, result: SignedIn) {
    response.cookie(refreshCookieName, result.refreshToken, {
      httpOnly: true,
      secure: this.secureCookies,
      sameSite: "lax",
      path: refreshCookiePath,
      expires: result.refreshExpiresAt,
    });
    response.setHeader("Cache-Control", "no-store");
    return {
      accessToken: result.accessToken,
      expiresIn: result.profile.session.accessTokenExpiresIn,
      ...result.profile,
    };
  }

  private clearCookie(response: Response) {
    response.clearCookie(refreshCookieName, {
      httpOnly: true,
      secure: this.secureCookies,
      sameSite: "lax",
      path: refreshCookiePath,
    });
  }

  private cookie(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[refreshCookieName];
    return typeof value === "string" && value ? value : undefined;
  }
}

/** A new access token for the same session (the refresh cookie stays). */
export function accessTokenResponse(
  response: Response,
  result: { accessToken: string; profile: SignedIn["profile"] },
) {
  response.setHeader("Cache-Control", "no-store");
  return {
    accessToken: result.accessToken,
    expiresIn: result.profile.session.accessTokenExpiresIn,
    ...result.profile,
  };
}
