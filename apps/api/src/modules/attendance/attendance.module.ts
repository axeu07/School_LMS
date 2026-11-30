import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Post,
  Req,
} from "@nestjs/common";
import {
  ArrayMaxSize,
  IsArray,
  IsObject,
  IsString,
  IsUUID,
  Matches,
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
import type { AttendanceStatus } from "./lms/academic";
import { LeaveService, type LeaveChange } from "./leave.service";

class AttendanceDto {
  @IsUUID()
  section!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "Choose a valid date." })
  date!: string;

  /** { studentId: "Present" | "Absent" | "Late" } for the whole roster. */
  @IsObject()
  marks!: Record<string, AttendanceStatus>;
}

class LeaveChangesDto {
  @IsArray()
  @ArrayMaxSize(200)
  changes!: LeaveChange[];
}

/** Attendance marking (the section's teacher). */
@RequireModule("attendance")
@Controller("school/attendance")
export class AttendanceController {
  constructor(private readonly leave: LeaveService) {}

  @RequirePermissions("attendance.mark")
  @Post()
  @HttpCode(HttpStatus.OK)
  save(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: AttendanceDto,
    @Req() request: Request,
  ) {
    return this.leave.saveAttendance(
      auth,
      dto.section,
      dto.date,
      dto.marks,
      requestMeta(request),
    );
  }
}

/** Leave requests, reviews, cover and notices (leave-model.ts). */
@RequireModule("leave")
@Controller("school/leave")
export class LeaveController {
  constructor(private readonly leave: LeaveService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.leave.view(auth);
  }

  /** Permissions are checked per command inside the service. */
  @SchoolSession()
  @Post("changes")
  @HttpCode(HttpStatus.OK)
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: LeaveChangesDto,
    @Req() request: Request,
  ) {
    return this.leave.apply(auth, dto.changes, requestMeta(request));
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [AttendanceController, LeaveController],
  providers: [LeaveService],
})
export class AttendanceModule {}
