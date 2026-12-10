import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import {
  ArrayMaxSize,
  IsArray,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  RequireModule,
  RequirePermissions,
  SchoolSession,
} from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import { HealthService } from "./health.service";

/** A child's whole profile; the care model checks every rule. */
class ProfileDto {
  @IsString()
  @MaxLength(20)
  bloodGroup!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  conditions?: string;

  @IsArray()
  @ArrayMaxSize(100)
  allergies!: unknown[];

  @IsArray()
  @ArrayMaxSize(100)
  medicines!: unknown[];

  @IsArray()
  @ArrayMaxSize(100)
  vaccinations!: unknown[];

  @IsObject()
  doctor!: Record<string, unknown>;
}

class IncidentDto {
  @IsString()
  @MaxLength(40)
  student!: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  date?: string;

  @IsString()
  @MaxLength(5)
  time!: string;

  @IsString()
  @MaxLength(40)
  kind!: string;

  @IsString()
  @MaxLength(2000)
  description!: string;

  @IsString()
  @MaxLength(2000)
  action!: string;
}

class NoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(600)
  note?: string;
}

/** Health and medical records (4B.3, services/care/health-model.ts). */
@RequireModule("health")
@Controller("school/health")
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** What this profile may see; checked in the service. */
  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.health.view(auth);
  }

  /** One child's card (staff reads are audited). */
  @RequirePermissions("health.read")
  @Get("cards/:student")
  card(
    @CurrentAuth() auth: AuthContext,
    @Param("student") student: string,
    @Req() request: Request,
  ) {
    return this.health.card(auth, student, requestMeta(request));
  }

  /** The child's health section of a privacy export. */
  @SchoolSession()
  @Get("export/:student")
  exportFor(
    @CurrentAuth() auth: AuthContext,
    @Param("student") student: string,
    @Req() request: Request,
  ) {
    return this.health.exportFor(auth, student, requestMeta(request));
  }

  @RequirePermissions("health.manage")
  @Put("profiles/:student")
  save(
    @CurrentAuth() auth: AuthContext,
    @Param("student") student: string,
    @Body() body: ProfileDto,
    @Req() request: Request,
  ) {
    return this.health.saveProfile(auth, student, body, requestMeta(request));
  }

  @RequirePermissions("health.manage")
  @HttpCode(HttpStatus.OK)
  @Post("profiles/:student/medicines/:medicine/authorise")
  authorise(
    @CurrentAuth() auth: AuthContext,
    @Param("student") student: string,
    @Param("medicine") medicine: string,
    @Req() request: Request,
  ) {
    return this.health.authorise(auth, student, medicine, requestMeta(request));
  }

  @RequirePermissions("incidents.report")
  @Post("incidents")
  report(
    @CurrentAuth() auth: AuthContext,
    @Body() body: IncidentDto,
    @Req() request: Request,
  ) {
    return this.health.report(auth, body, requestMeta(request));
  }

  @RequirePermissions("health.read")
  @HttpCode(HttpStatus.OK)
  @Post("incidents/:id/acknowledge")
  acknowledge(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body() body: NoteDto,
    @Req() request: Request,
  ) {
    return this.health.acknowledge(
      auth,
      id,
      body.note ?? "",
      requestMeta(request),
    );
  }

  @RequirePermissions("incidents.report")
  @Post("incidents/:id/corrections")
  correct(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body() body: NoteDto,
    @Req() request: Request,
  ) {
    return this.health.correct(auth, id, body.note ?? "", requestMeta(request));
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
