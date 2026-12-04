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
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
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
import { PickupService } from "./pickup.service";

class PersonDto {
  @IsUUID() student!: string;
  @IsString() @MaxLength(160) name!: string;
  @IsString() @MaxLength(80) relation!: string;
  @IsString() @MaxLength(20) phone!: string;
  /** A data URL, validated against its own file signature. */
  @IsOptional() @IsString() @MaxLength(280_000) photo?: string;
}

class PassDto {
  @IsUUID() student!: string;
  @IsString() @MaxLength(10) date!: string;
  @IsString() @MaxLength(5) time!: string;
  @IsString() @MaxLength(160) name!: string;
  @IsString() @MaxLength(80) relation!: string;
  @IsString() @MaxLength(20) phone!: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

class ReasonDto {
  @IsString() @MaxLength(300) reason!: string;
}

class CheckInDto {
  @IsUUID() student!: string;
  @IsIn(["Parent", "Authorised person", "School bus"])
  method!: "Parent" | "Authorised person" | "School bus";
  @IsOptional() @IsUUID() collector?: string;
}

class CheckOutDto {
  @IsUUID() student!: string;
  @IsUUID() collector!: string;
  @IsBoolean() idChecked!: boolean;
}

class VerifyDto {
  @IsUUID() student!: string;
  @IsString() @MaxLength(120) secret!: string;
  @IsBoolean() idChecked!: boolean;
}

class CorrectionDto {
  @IsString() @MaxLength(300) reason!: string;
  @IsOptional() @IsBoolean() voided?: boolean;
  @IsOptional() @IsString() @MaxLength(5) time?: string;
  @IsOptional() @IsString() @MaxLength(200) person?: string;
}

class SettingsDto {
  @IsInt() passWindowMinutes!: number;
}

class RetentionDto {
  @IsBoolean() apply!: boolean;
}

/** Wrong codes are limited per person and per address, besides the per-pass lock. */
const verifyLimit = {
  default: { limit: 20, ttl: 60_000 },
  ip: { limit: 120, ttl: 60_000 },
};

/**
 * Phase 4B.4 check-in, pickup and the gate log (module "pickup"). Which
 * children a profile may act for is checked in the service.
 */
@RequireModule("pickup")
@Controller("school/pickup")
export class PickupController {
  constructor(private readonly pickup: PickupService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext, @Query("from") from?: string) {
    return this.pickup.view(auth, from);
  }

  /** A child's pickup records for a privacy export. */
  @Get("export/:student")
  exportFor(
    @CurrentAuth() auth: AuthContext,
    @Param("student", ParseUUIDPipe) student: string,
  ) {
    return this.pickup.exportFor(auth, student);
  }

  @SchoolSession()
  @Post("people")
  @HttpCode(HttpStatus.OK)
  addPerson(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: PersonDto,
    @Req() request: Request,
  ) {
    return this.pickup.addPerson(auth, dto, requestMeta(request));
  }

  @RequirePermissions("pickup.manage")
  @Post("people/:id/approve")
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    return this.pickup.approvePerson(auth, id, requestMeta(request));
  }

  @SchoolSession()
  @Delete("people/:id")
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    return this.pickup.removePerson(auth, id, requestMeta(request));
  }

  @SchoolSession()
  @Post("passes")
  @HttpCode(HttpStatus.OK)
  createPass(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: PassDto,
    @Req() request: Request,
  ) {
    return this.pickup.createPass(auth, dto, requestMeta(request));
  }

  @SchoolSession()
  @Post("passes/:id/cancel")
  @HttpCode(HttpStatus.OK)
  cancelPass(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    return this.pickup.cancelPass(auth, id, requestMeta(request));
  }

  @SchoolSession()
  @Post("passes/:id/reissue")
  @HttpCode(HttpStatus.OK)
  reissuePass(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    return this.pickup.reissuePass(auth, id, requestMeta(request));
  }

  @RequirePermissions("pickup.manage")
  @Post("passes/:id/unlock")
  @HttpCode(HttpStatus.OK)
  unlockPass(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ReasonDto,
    @Req() request: Request,
  ) {
    return this.pickup.unlockPass(auth, id, dto.reason, requestMeta(request));
  }

  @RequirePermissions("pickup.verify")
  @Post("gate/check-in")
  @HttpCode(HttpStatus.OK)
  checkIn(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CheckInDto,
    @Req() request: Request,
  ) {
    return this.pickup.checkIn(auth, dto, requestMeta(request));
  }

  @RequirePermissions("pickup.verify")
  @Post("gate/check-out")
  @HttpCode(HttpStatus.OK)
  checkOut(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CheckOutDto,
    @Req() request: Request,
  ) {
    return this.pickup.checkOut(auth, dto, requestMeta(request));
  }

  @Throttle(verifyLimit)
  @RequirePermissions("pickup.verify")
  @Post("gate/verify")
  @HttpCode(HttpStatus.OK)
  verify(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: VerifyDto,
    @Req() request: Request,
  ) {
    return this.pickup.verifyPass(auth, dto, requestMeta(request));
  }

  @RequirePermissions("pickup.manage")
  @Post("gate/:id/correct")
  @HttpCode(HttpStatus.OK)
  correct(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: CorrectionDto,
    @Req() request: Request,
  ) {
    return this.pickup.correct(auth, id, dto, requestMeta(request));
  }

  @RequirePermissions("pickup.manage")
  @Put("settings")
  settings(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: SettingsDto,
    @Req() request: Request,
  ) {
    return this.pickup.saveSettings(
      auth,
      dto.passWindowMinutes,
      requestMeta(request),
    );
  }

  @RequirePermissions("pickup.manage")
  @Post("retention")
  @HttpCode(HttpStatus.OK)
  retention(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: RetentionDto,
    @Req() request: Request,
  ) {
    return this.pickup.retention(auth, dto.apply, requestMeta(request));
  }
}

@Module({
  controllers: [PickupController],
  providers: [PickupService],
  exports: [PickupService],
})
export class PickupModule {}
