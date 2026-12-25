import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from "class-validator";
import type { Request } from "express";
import { NotificationsModule } from "../notifications/notifications.module";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  Public,
  RequireModule,
  RequirePermissions,
} from "../auth/decorators";
import { CrmJobsService } from "./crm-jobs.service";
import { CrmPublicService } from "./crm-public.service";
import { CrmService } from "./crm.service";

// ---------- Website (public) ----------

/** The website's newsletter form, accepted exactly as it sends it. */
class SignupDto {
  @IsString() @MaxLength(320) email!: string;
  @IsOptional() @IsString() @MaxLength(200) firstName?: string;
  @IsOptional() @IsString() @MaxLength(100) consent?: string;
  @IsOptional() @IsString() @MaxLength(100) source?: string;
  /** Hidden field: bots fill it in, people don't. */
  @IsOptional() @IsString() @MaxLength(500) website?: string;
}
class ResendDto {
  @IsString() @MaxLength(320) email!: string;
}
class TokenDto {
  @IsString() @MaxLength(200) token!: string;
}
class UnsubscribeDto extends TokenDto {
  /** "one-click" when a mail app's unsubscribe button sent it. */
  @IsOptional() @IsIn(["link", "one-click"]) method?: "link" | "one-click";
}

/**
 * Called by the school website's server with its key in X-Site-Key. The
 * key decides the school; limits are per key, per visitor (X-Visitor-IP)
 * and per email address (crm-public.service.ts).
 */
@Public()
@SkipThrottle({ default: true, ip: true })
@Controller("public/crm")
export class CrmPublicController {
  constructor(private readonly site: CrmPublicService) {}

  @Post("subscribers")
  @HttpCode(HttpStatus.ACCEPTED)
  async subscribe(@Body() body: SignupDto, @Req() request: Request) {
    const site = await this.site.site(request);
    return this.site.once(site, "subscribe", request, () =>
      this.site.subscribe(site, body),
    );
  }

  @Post("subscribers/resend")
  @HttpCode(HttpStatus.ACCEPTED)
  async resend(@Body() body: ResendDto, @Req() request: Request) {
    const site = await this.site.site(request);
    return this.site.once(site, "resend", request, () =>
      this.site.resend(site, body.email),
    );
  }

  @Post("subscribers/confirm")
  @HttpCode(HttpStatus.OK)
  async confirm(@Body() body: TokenDto, @Req() request: Request) {
    const site = await this.site.site(request);
    return this.site.confirm(site, body.token);
  }

  @Post("subscribers/unsubscribe")
  @HttpCode(HttpStatus.OK)
  async unsubscribe(@Body() body: UnsubscribeDto, @Req() request: Request) {
    const site = await this.site.site(request);
    return this.site.unsubscribe(site, body.token, body.method ?? "link");
  }
}

// ---------- School office ----------

class LeadDto {
  @IsString() @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(24) phone?: string;
  @IsOptional() @IsString() @MaxLength(10) preferredChannel?: string;
  @IsString() @MaxLength(20) intent!: string;
  @IsString() @MaxLength(20) source!: string;
  @IsOptional() @IsString() @MaxLength(80) programme?: string;
  @IsOptional() @IsString() @MaxLength(30) ageBand?: string;
  @IsOptional() @IsString() @MaxLength(200) page?: string;
  @IsOptional() @IsString() @MaxLength(80) campaign?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsOptional() @IsString() @MaxLength(40) owner?: string;
}
class LeadChangeDto {
  @IsOptional() @IsString() @MaxLength(30) stage?: string;
  @IsOptional() @ValidateIf((_, value) => value !== null) @IsString() @MaxLength(40) owner?: string | null;
  @IsOptional() @IsString() @MaxLength(200) nextAction?: string;
  @IsOptional() @ValidateIf((_, value) => value !== null) @IsString() @MaxLength(40) nextActionDue?: string | null;
  @IsOptional() @IsString() @MaxLength(80) programme?: string;
  @IsOptional() @IsString() @MaxLength(30) ageBand?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}
class ActivityDto {
  @IsIn(["note", "call"]) kind!: "note" | "call";
  @IsString() @MaxLength(2000) body!: string;
}
class NoteDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
class JobActionDto {
  @IsIn(["retry", "sent", "cancel"]) action!: "retry" | "sent" | "cancel";
}
class SettingsDto {
  @IsOptional() @IsString() @MaxLength(200) websiteUrl?: string;
  @IsOptional() @IsString() @MaxLength(20) releaseStage?: string;
  @IsOptional() @IsBoolean() intakeOpen?: boolean;
  @IsOptional() @IsString() @MaxLength(120) contactHours?: string;
  @IsOptional() @IsString() @MaxLength(60) brandName?: string;
  @IsOptional() @IsString() @MaxLength(60) senderName?: string;
  @IsOptional() @IsString() @MaxLength(254) senderEmail?: string;
  @IsOptional() @IsString() @MaxLength(254) replyTo?: string;
}
class EmailDto {
  @IsString() @MaxLength(150) subject!: string;
  @IsString() @MaxLength(5000) body!: string;
  @IsBoolean() approved!: boolean;
}
class KeyDto {
  @IsOptional() @IsString() @MaxLength(60) label?: string;
}

/** The CRM pages in the School Admin menu (crm.service.ts). */
@RequireModule("crm")
@Controller("school/crm")
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @RequirePermissions("crm.read")
  @Get("overview")
  overview(@CurrentAuth() auth: AuthContext) {
    return this.crm.overview(auth);
  }

  @RequirePermissions("crm.read")
  @Get("leads")
  leads(@CurrentAuth() auth: AuthContext) {
    return this.crm.leads(auth);
  }

  @RequirePermissions("crm.manage")
  @Post("leads")
  @HttpCode(HttpStatus.CREATED)
  addLead(@CurrentAuth() auth: AuthContext, @Body() body: LeadDto, @Req() request: Request) {
    return this.crm.addLead(auth, body, requestMeta(request));
  }

  @RequirePermissions("crm.read")
  @Get("leads/:id")
  lead(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.crm.lead(auth, id);
  }

  @RequirePermissions("crm.manage")
  @Patch("leads/:id")
  changeLead(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: LeadChangeDto,
    @Req() request: Request,
  ) {
    return this.crm.changeLead(auth, id, body, requestMeta(request));
  }

  @RequirePermissions("crm.manage")
  @Post("leads/:id/activities")
  @HttpCode(HttpStatus.OK)
  activity(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: ActivityDto,
  ) {
    return this.crm.addActivity(auth, id, body);
  }

  @RequirePermissions("crm.read")
  @Get("contacts/:id")
  contact(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.crm.contactView(auth, id);
  }

  @RequirePermissions("crm.manage")
  @Post("contacts/:id/reviewed")
  @HttpCode(HttpStatus.OK)
  reviewed(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: NoteDto,
    @Req() request: Request,
  ) {
    return this.crm.reviewed(auth, id, body.note ?? "", requestMeta(request));
  }

  @RequirePermissions("crm.manage")
  @Get("contacts/:id/export")
  exportContact(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    return this.crm.exportContact(auth, id, requestMeta(request));
  }

  @RequirePermissions("crm.manage")
  @Delete("contacts/:id")
  erase(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    return this.crm.eraseContact(auth, id, requestMeta(request));
  }

  @RequirePermissions("crm.read")
  @Get("newsletter")
  newsletter(@CurrentAuth() auth: AuthContext) {
    return this.crm.newsletter(auth);
  }

  @RequirePermissions("crm.manage")
  @Post("subscribers/:id/bounced")
  @HttpCode(HttpStatus.OK)
  bounced(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: NoteDto,
    @Req() request: Request,
  ) {
    return this.crm.markBounced(auth, id, body.note ?? "", requestMeta(request));
  }

  @RequirePermissions("crm.manage")
  @Post("subscribers/:id/unsubscribe")
  @HttpCode(HttpStatus.OK)
  unsubscribe(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    return this.crm.unsubscribe(auth, id, requestMeta(request));
  }

  @RequirePermissions("crm.manage")
  @Post("jobs/:id")
  @HttpCode(HttpStatus.OK)
  job(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: JobActionDto,
    @Req() request: Request,
  ) {
    return this.crm.jobAction(auth, id, body.action, requestMeta(request));
  }

  @RequirePermissions("crm.settings")
  @Get("settings")
  settings(@CurrentAuth() auth: AuthContext) {
    return this.crm.settings(auth);
  }

  @RequirePermissions("crm.settings")
  @Put("settings")
  saveSettings(@CurrentAuth() auth: AuthContext, @Body() body: SettingsDto, @Req() request: Request) {
    return this.crm.saveSettings(auth, body, requestMeta(request));
  }

  @RequirePermissions("crm.settings")
  @Put("settings/emails/:key")
  saveEmail(
    @CurrentAuth() auth: AuthContext,
    @Param("key") key: string,
    @Body() body: EmailDto,
    @Req() request: Request,
  ) {
    return this.crm.saveEmail(auth, key, body, requestMeta(request));
  }

  @RequirePermissions("crm.settings")
  @Post("keys")
  @HttpCode(HttpStatus.CREATED)
  createKey(@CurrentAuth() auth: AuthContext, @Body() body: KeyDto, @Req() request: Request) {
    return this.crm.createKey(auth, body.label ?? "", requestMeta(request));
  }

  @RequirePermissions("crm.settings")
  @Post("keys/:id/revoke")
  @HttpCode(HttpStatus.OK)
  revokeKey(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    return this.crm.revokeKey(auth, id, requestMeta(request));
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [CrmPublicController, CrmController],
  providers: [CrmService, CrmPublicService, CrmJobsService],
  exports: [CrmJobsService],
})
export class CrmModule {}
