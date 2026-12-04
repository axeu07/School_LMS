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
  Req,
} from "@nestjs/common";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  RequireModule,
  RequirePermissions,
  SchoolSession,
} from "../auth/decorators";
import { TransportLocationService } from "./gps/location";
import { TransportService } from "./transport.service";

class VehicleDto {
  @IsString() @MaxLength(20) number!: string;
  @IsString() @MaxLength(60) label!: string;
  @IsIn(["Bus", "Van"]) kind!: string;
  @IsInt() capacity!: number;
  @IsString() @MaxLength(160) driver!: string;
  @IsString() @MaxLength(20) driverPhone!: string;
  @IsOptional() @IsString() @MaxLength(160) attendant?: string;
  @IsOptional() @IsString() @MaxLength(20) attendantPhone?: string;
  @IsOptional() @ValidateIf((_, value) => value !== null) @IsUUID() route?: string | null;
  @IsOptional() @IsIn(["none", "device", "vendor-api", "traccar"]) trackerProvider?: string;
  @IsOptional() @IsString() @MaxLength(80) trackerId?: string;
}

class StatusDto {
  @IsIn(["Active", "Maintenance"]) status!: "Active" | "Maintenance";
}

class RouteDto {
  @IsString() @MaxLength(120) name!: string;
  @IsInt() minutes!: number;
}

class StopDto {
  @IsUUID() route!: string;
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(5) am!: string;
  @IsString() @MaxLength(5) pm!: string;
  @IsOptional() @IsInt() position?: number;
  @IsOptional() @ValidateIf((_, value) => value !== null) @IsNumber() latitude?: number | null;
  @IsOptional() @ValidateIf((_, value) => value !== null) @IsNumber() longitude?: number | null;
}

class RiderDto {
  @IsUUID() student!: string;
  @ValidateIf((_, value) => value !== null) @IsUUID() vehicle!: string | null;
  @IsOptional() @IsUUID() stop?: string;
}

class TripDto {
  @IsUUID() student!: string;
  @IsIn(["Boarded", "Reached school", "Left school", "Dropped at stop"]) kind!: string;
}

class PreferencesDto {
  @IsBoolean() boardDrop!: boolean;
}

class RetentionDto {
  @IsBoolean() apply!: boolean;
}

/**
 * Phase 4B.6 school transport (module "transport"). No endpoint receives
 * GPS positions: live tracking waits for a tracker to be selected (see
 * gps/location.ts).
 */
@RequireModule("transport")
@Controller("school/transport")
export class TransportController {
  constructor(private readonly transport: TransportService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.transport.view(auth);
  }

  /** A child's transport records for a privacy export. */
  @Get("export/:student")
  exportFor(
    @CurrentAuth() auth: AuthContext,
    @Param("student", ParseUUIDPipe) student: string,
  ) {
    return this.transport.exportFor(auth, student);
  }

  @RequirePermissions("transport.manage")
  @Post("vehicles")
  @HttpCode(HttpStatus.OK)
  addVehicle(@CurrentAuth() auth: AuthContext, @Body() dto: VehicleDto, @Req() request: Request) {
    return this.transport.saveVehicle(auth, undefined, dto, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Put("vehicles/:id")
  updateVehicle(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: VehicleDto,
    @Req() request: Request,
  ) {
    return this.transport.saveVehicle(auth, id, dto, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Post("vehicles/:id/status")
  @HttpCode(HttpStatus.OK)
  vehicleStatus(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: StatusDto,
    @Req() request: Request,
  ) {
    return this.transport.setVehicleStatus(auth, id, dto.status, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Delete("vehicles/:id")
  removeVehicle(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    return this.transport.removeVehicle(auth, id, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Post("routes")
  @HttpCode(HttpStatus.OK)
  addRoute(@CurrentAuth() auth: AuthContext, @Body() dto: RouteDto, @Req() request: Request) {
    return this.transport.saveRoute(auth, undefined, dto, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Put("routes/:id")
  updateRoute(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: RouteDto,
    @Req() request: Request,
  ) {
    return this.transport.saveRoute(auth, id, dto, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Delete("routes/:id")
  removeRoute(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    return this.transport.removeRoute(auth, id, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Post("stops")
  @HttpCode(HttpStatus.OK)
  addStop(@CurrentAuth() auth: AuthContext, @Body() dto: StopDto, @Req() request: Request) {
    return this.transport.saveStop(auth, undefined, dto, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Put("stops/:id")
  updateStop(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: StopDto,
    @Req() request: Request,
  ) {
    return this.transport.saveStop(auth, id, dto, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Delete("stops/:id")
  removeStop(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    return this.transport.removeStop(auth, id, requestMeta(request));
  }

  @RequirePermissions("transport.manage")
  @Post("riders")
  @HttpCode(HttpStatus.OK)
  assign(@CurrentAuth() auth: AuthContext, @Body() dto: RiderDto, @Req() request: Request) {
    return this.transport.assignRider(auth, dto, requestMeta(request));
  }

  /** transport.events.record or transport.manage, checked in the service. */
  @SchoolSession()
  @Post("trips")
  @HttpCode(HttpStatus.OK)
  recordTrip(@CurrentAuth() auth: AuthContext, @Body() dto: TripDto, @Req() request: Request) {
    return this.transport.recordTrip(auth, dto, requestMeta(request));
  }

  @RequirePermissions("transport.read")
  @Put("preferences")
  preferences(@CurrentAuth() auth: AuthContext, @Body() dto: PreferencesDto) {
    return this.transport.savePreferences(auth, dto.boardDrop);
  }

  @RequirePermissions("transport.manage")
  @Post("retention")
  @HttpCode(HttpStatus.OK)
  retention(@CurrentAuth() auth: AuthContext, @Body() dto: RetentionDto, @Req() request: Request) {
    return this.transport.retention(auth, dto.apply, requestMeta(request));
  }
}

@Module({
  controllers: [TransportController],
  providers: [TransportService, TransportLocationService],
  exports: [TransportService, TransportLocationService],
})
export class TransportModule {}
