import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import type { Request } from "express";
import { AuthModule } from "../auth/auth.module";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  RequireModule,
  RequirePermissions,
  SchoolSession,
} from "../auth/decorators";
import { AlumniService, type DirectoryQuery, type ProfileInput } from "./alumni.service";
import { LifecycleService } from "./lifecycle.service";

class ExitDto {
  @IsUUID() member!: string;
  @IsIn(["student", "staff"]) capacity!: "student" | "staff";
  @IsString() @MaxLength(16) reason!: string;
  @IsString() @MaxLength(10) effectiveOn!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsString() @MaxLength(10) dateOfBirth?: string;
}

class GraduateDto {
  @IsUUID() section!: string;
  @IsString() @MaxLength(10) effectiveOn!: string;
  @IsArray() @IsUUID("all", { each: true }) students!: string[];
}

class GraduatingDto {
  @IsBoolean() graduating!: boolean;
}

class AdultDto {
  @IsString() @MaxLength(10) dateOfBirth!: string;
}

class AccessDto {
  @IsBoolean() active!: boolean;
}

class RemindDto {
  @IsOptional() @IsArray() @IsUUID("all", { each: true }) ids?: string[];
}

class CsvDto {
  @IsString() @MaxLength(1_000_000) csv!: string;
}

class ConfirmCsvDto extends CsvDto {
  @IsIn([true]) confirm!: true;
}

class PostDto {
  @IsIn(["announcement", "event", "reunion"]) kind!: string;
  @IsString() @MaxLength(200) title!: string;
  @IsString() @MaxLength(4000) body!: string;
  @IsOptional() @IsString() @MaxLength(10) eventDate?: string;
  @IsOptional() @IsString() @MaxLength(5) eventTime?: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) @MaxLength(4, { each: true })
  batches?: string[];
}

class PostStatusDto {
  @IsIn(["Published", "Cancelled"]) status!: "Published" | "Cancelled";
}

class OpportunityDto {
  @IsIn(["mentoring", "guest-lecture", "internship", "job", "school-support"])
  kind!: string;
  @IsString() @MaxLength(200) title!: string;
  @IsString() @MaxLength(4000) details!: string;
  @IsOptional() @IsString() @MaxLength(10) closesOn?: string;
  @IsOptional() @IsIn(["Open", "Closed"]) status?: string;
}

class DecisionDto {
  @IsIn(["Accepted", "Declined"]) status!: "Accepted" | "Declined";
}

class ProfileDto implements ProfileInput {
  @IsOptional() @IsString() @MaxLength(2000) bio?: string;
  @IsOptional() @IsString() @MaxLength(254) contactEmail?: string;
  @IsOptional() @IsString() @MaxLength(20) contactPhone?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(80) state?: string;
  @IsOptional() @IsString() @MaxLength(80) country?: string;
  @IsOptional() @IsString() @MaxLength(24) employmentStatus?: string;
  @IsOptional() @IsString() @MaxLength(120) company?: string;
  @IsOptional() @IsString() @MaxLength(120) designation?: string;
  @IsOptional() @IsString() @MaxLength(60) industry?: string;
  @IsOptional() @IsArray() education?: unknown[];
  @IsOptional() @IsArray() career?: unknown[];
  @IsOptional() @IsArray() achievements?: unknown[];
  @IsOptional() @IsString() @MaxLength(300) linkedin?: string;
  @IsOptional() @IsString() @MaxLength(300) portfolio?: string;
  @IsOptional() @IsString() @MaxLength(300) website?: string;
  @IsOptional() @IsBoolean() offersMentoring?: boolean;
  @IsOptional() @IsBoolean() offersGuestLectures?: boolean;
  @IsOptional() @IsBoolean() offersInternships?: boolean;
  @IsOptional() @IsBoolean() offersJobs?: boolean;
  @IsOptional() @IsBoolean() offersSchoolSupport?: boolean;
  @IsOptional() @IsIn(["school", "alumni"]) visibility?: string;
  @IsOptional() @IsBoolean() schoolMayContact?: boolean;
  @IsOptional() @IsBoolean() notifyAnnouncements?: boolean;
  @IsOptional() @IsBoolean() notifyEvents?: boolean;
  @IsOptional() @IsBoolean() notifyOpportunities?: boolean;
}

class PhotoDto {
  /** A data URL validated against its file signature, or "" to remove. */
  @IsString() @MaxLength(280_000) photo!: string;
}

class ChannelDto {
  @IsIn(["email", "phone"]) channel!: "email" | "phone";
}

class VerifyDto extends ChannelDto {
  @IsString() @MaxLength(12) code!: string;
}

class ConsentDto {
  @IsBoolean() consent!: boolean;
}

class EraseDto {
  @IsIn(["ERASE"]) confirm!: "ERASE";
}

class ResponseDto {
  @IsIn(["Going", "Maybe", "Not going"]) response!: string;
}

class OfferDto {
  @IsOptional() @IsString() @MaxLength(1000) message?: string;
  @IsOptional() @IsBoolean() withdraw?: boolean;
}

/**
 * Phase 4C lifecycle: final-year classes, Graduate class, Record exit and
 * Rejoin. People actions: they work with the alumni module off.
 */
@RequirePermissions("people.manage")
@Controller("school/lifecycle")
export class LifecycleController {
  constructor(private readonly lifecycle: LifecycleService) {}

  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.lifecycle.view(auth);
  }

  @Get("graduate/:section")
  preview(
    @CurrentAuth() auth: AuthContext,
    @Param("section", ParseUUIDPipe) section: string,
  ) {
    return this.lifecycle.graduationPreview(auth, section);
  }

  @Put("classes/:id")
  graduating(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: GraduatingDto,
    @Req() request: Request,
  ) {
    return this.lifecycle.setGraduating(auth, id, dto.graduating, requestMeta(request));
  }

  @Post("graduate")
  @HttpCode(HttpStatus.OK)
  graduate(@CurrentAuth() auth: AuthContext, @Body() dto: GraduateDto, @Req() request: Request) {
    return this.lifecycle.graduate(auth, dto, requestMeta(request));
  }

  @Post("exits")
  @HttpCode(HttpStatus.OK)
  exit(@CurrentAuth() auth: AuthContext, @Body() dto: ExitDto, @Req() request: Request) {
    return this.lifecycle.recordExit(auth, dto, requestMeta(request));
  }

  @Post("exits/:id/rejoin")
  @HttpCode(HttpStatus.OK)
  rejoin(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    return this.lifecycle.rejoin(auth, id, requestMeta(request));
  }
}

/** Phase 4C alumni portal, guardians of minor alumni and the school office. */
@RequireModule("alumni")
@Controller("school/alumni")
export class AlumniController {
  constructor(private readonly alumni: AlumniService) {}

  // ----- School office -----

  @RequirePermissions("alumni.read")
  @Get("directory")
  directory(@CurrentAuth() auth: AuthContext, @Query() query: DirectoryQuery) {
    return this.alumni.directory(auth, query);
  }

  @RequirePermissions("alumni.read")
  @Get("stats")
  stats(@CurrentAuth() auth: AuthContext) {
    return this.alumni.stats(auth);
  }

  @RequirePermissions("alumni.read")
  @Get("profiles/:id")
  detail(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.alumni.detail(auth, id);
  }

  @RequirePermissions("alumni.manage")
  @Post("profiles/:id/adult")
  @HttpCode(HttpStatus.OK)
  adult(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AdultDto,
    @Req() request: Request,
  ) {
    return this.alumni.verifyAdult(auth, id, dto.dateOfBirth, requestMeta(request));
  }

  @RequirePermissions("alumni.manage")
  @Post("profiles/:id/invite")
  @HttpCode(HttpStatus.OK)
  invite(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    return this.alumni.invite(auth, id, requestMeta(request));
  }

  @RequirePermissions("alumni.manage")
  @Put("profiles/:id/access")
  access(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AccessDto,
    @Req() request: Request,
  ) {
    return this.alumni.setAccess(auth, id, dto.active, requestMeta(request));
  }

  @RequirePermissions("alumni.manage")
  @Post("reminders")
  @HttpCode(HttpStatus.OK)
  remind(@CurrentAuth() auth: AuthContext, @Body() dto: RemindDto, @Req() request: Request) {
    return this.alumni.remind(auth, dto.ids, requestMeta(request));
  }

  @RequirePermissions("alumni.export")
  @Get("export")
  exportCsv(
    @CurrentAuth() auth: AuthContext,
    @Query() query: DirectoryQuery,
    @Req() request: Request,
  ) {
    return this.alumni.exportCsv(auth, query, requestMeta(request));
  }

  @RequirePermissions("alumni.manage")
  @Post("import/preview")
  @HttpCode(HttpStatus.OK)
  importPreview(@CurrentAuth() auth: AuthContext, @Body() dto: CsvDto) {
    return this.alumni.importPreview(auth, dto.csv);
  }

  @RequirePermissions("alumni.manage")
  @Post("import/confirm")
  @HttpCode(HttpStatus.OK)
  importConfirm(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ConfirmCsvDto,
    @Req() request: Request,
  ) {
    return this.alumni.importConfirm(auth, dto.csv, requestMeta(request));
  }

  @RequirePermissions("alumni.read")
  @Get("posts")
  posts(@CurrentAuth() auth: AuthContext) {
    return this.alumni.posts(auth);
  }

  @RequirePermissions("alumni.manage")
  @Post("posts")
  @HttpCode(HttpStatus.OK)
  createPost(@CurrentAuth() auth: AuthContext, @Body() dto: PostDto) {
    return this.alumni.createPost(auth, dto);
  }

  @RequirePermissions("alumni.manage")
  @Put("posts/:id")
  updatePost(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: PostDto,
  ) {
    return this.alumni.updatePost(auth, id, dto);
  }

  @RequirePermissions("alumni.manage")
  @Put("posts/:id/status")
  postStatus(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: PostStatusDto,
  ) {
    return this.alumni.setPostStatus(auth, id, dto.status);
  }

  @RequirePermissions("alumni.manage")
  @Post("opportunities")
  @HttpCode(HttpStatus.OK)
  createOpportunity(@CurrentAuth() auth: AuthContext, @Body() dto: OpportunityDto) {
    return this.alumni.createOpportunity(auth, dto);
  }

  @RequirePermissions("alumni.manage")
  @Put("opportunities/:id")
  updateOpportunity(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: OpportunityDto,
  ) {
    return this.alumni.updateOpportunity(auth, id, dto);
  }

  @RequirePermissions("alumni.manage")
  @Put("opportunities/:id/responses/:profile")
  decide(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("profile", ParseUUIDPipe) profile: string,
    @Body() dto: DecisionDto,
  ) {
    return this.alumni.decideResponse(auth, id, profile, dto.status);
  }

  // ----- The alumnus -----

  @RequirePermissions("alumni.self")
  @Get("me")
  me(@CurrentAuth() auth: AuthContext) {
    return this.alumni.me(auth);
  }

  @RequirePermissions("alumni.self")
  @Put("me")
  updateMe(@CurrentAuth() auth: AuthContext, @Body() dto: ProfileDto, @Req() request: Request) {
    return this.alumni.updateMe(auth, dto, requestMeta(request));
  }

  @RequirePermissions("alumni.self")
  @Put("me/photo")
  photo(@CurrentAuth() auth: AuthContext, @Body() dto: PhotoDto, @Req() request: Request) {
    return this.alumni.setPhoto(auth, dto.photo, requestMeta(request));
  }

  @RequirePermissions("alumni.self")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("me/contact/send")
  @HttpCode(HttpStatus.OK)
  sendCode(@CurrentAuth() auth: AuthContext, @Body() dto: ChannelDto) {
    return this.alumni.sendContactCode(auth, dto.channel);
  }

  @RequirePermissions("alumni.self")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("me/contact/verify")
  @HttpCode(HttpStatus.OK)
  verify(@CurrentAuth() auth: AuthContext, @Body() dto: VerifyDto, @Req() request: Request) {
    return this.alumni.verifyContact(auth, dto.channel, dto.code, requestMeta(request));
  }

  @RequirePermissions("alumni.self")
  @Post("me/contact/sign-in-email")
  @HttpCode(HttpStatus.OK)
  signInEmail(@CurrentAuth() auth: AuthContext, @Req() request: Request) {
    return this.alumni.useEmailForSignIn(auth, requestMeta(request));
  }

  @RequirePermissions("alumni.self")
  @Put("me/consent")
  consent(@CurrentAuth() auth: AuthContext, @Body() dto: ConsentDto, @Req() request: Request) {
    return this.alumni.setConsent(auth, dto.consent, requestMeta(request));
  }

  @RequirePermissions("alumni.self")
  @Post("me/deactivate")
  @HttpCode(HttpStatus.OK)
  deactivate(@CurrentAuth() auth: AuthContext, @Req() request: Request) {
    return this.alumni.deactivate(auth, requestMeta(request));
  }

  @RequirePermissions("alumni.self")
  @Post("me/erase")
  @HttpCode(HttpStatus.OK)
  erase(@CurrentAuth() auth: AuthContext, @Body() _dto: EraseDto, @Req() request: Request) {
    return this.alumni.erase(auth, requestMeta(request));
  }

  @RequirePermissions("alumni.self")
  @Get("me/export")
  exportMine(@CurrentAuth() auth: AuthContext) {
    return this.alumni.exportMine(auth);
  }

  @RequirePermissions("alumni.self")
  @Get("peers")
  peers(
    @CurrentAuth() auth: AuthContext,
    @Query() query: { q?: string; batch?: string; page?: string },
  ) {
    return this.alumni.peers(auth, query);
  }

  @RequirePermissions("alumni.self")
  @Put("posts/:id/response")
  respond(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ResponseDto,
  ) {
    return this.alumni.respondToPost(auth, id, dto.response);
  }

  @RequirePermissions("alumni.self")
  @Put("opportunities/:id/offer")
  offer(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: OfferDto,
  ) {
    return this.alumni.respondToOpportunity(auth, id, dto);
  }

  // ----- Guardians of minor alumni (their linked children only) -----

  @SchoolSession()
  @Get("guardian")
  guardian(@CurrentAuth() auth: AuthContext) {
    return this.alumni.guardianView(auth);
  }

  @SchoolSession()
  @Put("guardian/:id")
  guardianUpdate(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ProfileDto,
    @Req() request: Request,
  ) {
    return this.alumni.guardianUpdate(auth, id, dto, requestMeta(request));
  }

  @SchoolSession()
  @Put("guardian/:id/photo")
  guardianPhoto(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: PhotoDto,
    @Req() request: Request,
  ) {
    return this.alumni.setPhoto(auth, dto.photo, requestMeta(request), id);
  }

  @SchoolSession()
  @Put("guardian/:id/consent")
  guardianConsent(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ConsentDto,
    @Req() request: Request,
  ) {
    return this.alumni.setConsent(auth, dto.consent, requestMeta(request), id);
  }

  @SchoolSession()
  @Post("guardian/:id/erase")
  @HttpCode(HttpStatus.OK)
  guardianErase(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() _dto: EraseDto,
    @Req() request: Request,
  ) {
    return this.alumni.erase(auth, requestMeta(request), id);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [LifecycleController, AlumniController],
  providers: [LifecycleService, AlumniService],
})
export class AlumniModule {}
