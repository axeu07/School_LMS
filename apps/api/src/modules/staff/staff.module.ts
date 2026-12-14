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
  Query,
  Req,
} from "@nestjs/common";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import { CurrentAuth, SchoolSession } from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import { StaffService, staffStatuses, type StaffStatus } from "./staff.service";

class ViewQueryDto {
  @IsOptional() @IsString() @MaxLength(10) date?: string;
  @IsOptional() @IsString() @MaxLength(7) month?: string;
}

class MemberDto {
  @IsOptional() @IsString() @MaxLength(40) id?: string;
  @IsString() @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(24) phone?: string;
  @IsString() @MaxLength(60) designation!: string;
  @IsOptional() @IsString() @MaxLength(30) employeeCode?: string;
  @IsOptional() @IsString() @MaxLength(5) shiftStart?: string;
  @IsOptional() @IsString() @MaxLength(5) shiftEnd?: string;
  @IsOptional() @IsString() @MaxLength(10) joinedOn?: string;
  @IsOptional() @IsInt() monthlySalary?: number;
  @IsBoolean() active!: boolean;
}

class MarkDto {
  @IsString() @MaxLength(40) member!: string;
  @IsIn(staffStatuses) status!: StaffStatus;
  @IsOptional() @IsString() @MaxLength(5) checkIn?: string;
  @IsOptional() @IsString() @MaxLength(5) checkOut?: string;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

class MarksDto {
  @IsString() @MaxLength(10) date!: string;
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => MarkDto)
  marks!: MarkDto[];
}

class CheckInDto {
  @IsIn(["in", "out"]) action!: "in" | "out";
}

class PayrollDto {
  @IsString() @MaxLength(7) month!: string;
}

class PayslipDto {
  @IsInt() allowances!: number;
  @IsInt() deductions!: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

class PayDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids!: string[];
  @IsOptional() @IsString() @MaxLength(10) paidOn?: string;
}

/**
 * Support staff: guards, wardens, caretakers… (staff.service.ts). Every
 * route returns the caller's view; `?date=` and `?month=` choose the day and
 * month it shows. Permissions are checked in the service by scope.
 */
@Controller("school/staff")
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext, @Query() query: ViewQueryDto) {
    return this.staff.view(auth, query);
  }

  /** Adds a member of staff, or edits one when `id` is given. */
  @SchoolSession()
  @Put("members")
  save(
    @CurrentAuth() auth: AuthContext,
    @Body() body: MemberDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.staff.save(auth, body, query, requestMeta(request));
  }

  /** The office marks one day's attendance. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("attendance")
  mark(
    @CurrentAuth() auth: AuthContext,
    @Body() body: MarksDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.staff.mark(auth, body, query, requestMeta(request));
  }

  /** A staff member checks in or out today. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("check-in")
  checkIn(
    @CurrentAuth() auth: AuthContext,
    @Body() body: CheckInDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.staff.checkIn(auth, body.action, query, requestMeta(request));
  }

  /** Draft payslips for a month. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("payroll")
  generate(
    @CurrentAuth() auth: AuthContext,
    @Body() body: PayrollDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.staff.generate(auth, body.month, query, requestMeta(request));
  }

  /** Marks Draft payslips Paid. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("payroll/pay")
  pay(
    @CurrentAuth() auth: AuthContext,
    @Body() body: PayDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.staff.pay(auth, body, query, requestMeta(request));
  }

  /** Adjusts a Draft payslip. */
  @SchoolSession()
  @Put("payroll/:id")
  adjust(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body() body: PayslipDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.staff.adjust(auth, id, body, query, requestMeta(request));
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
