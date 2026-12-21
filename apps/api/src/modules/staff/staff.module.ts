import {
  Body,
  Controller,
  Delete,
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
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import { CurrentAuth, SchoolSession } from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import { CheckInService } from "./check-in.service";
import { StaffService, staffStatuses, type StaffStatus } from "./staff.service";
import {
  TasksService,
  taskPriorities,
  workStatuses,
  type TaskPriority,
  type WorkStatus,
} from "./tasks.service";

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

class PunchDto {
  @IsIn(["in", "out"]) action!: "in" | "out";
  @IsString() @MaxLength(280_000) photo!: string;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsNumber() accuracy?: number;
  @IsOptional() @IsBoolean() mocked?: boolean;
}

class CampusDto {
  @IsOptional() @IsString() @MaxLength(40) id?: string;
  @IsString() @MaxLength(80) name!: string;
  @IsNumber() latitude!: number;
  @IsNumber() longitude!: number;
  @IsInt() radius!: number;
}

class RulesDto {
  /** Checked field by field in day-rules.ts. */
  @IsObject() rules!: object;
}

class HoursDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  members!: string[];
  @IsString() @MaxLength(5) start!: string;
  @IsString() @MaxLength(5) end!: string;
}

class RecalculateDto {
  @IsString() @MaxLength(7) month!: string;
  @IsBoolean() apply!: boolean;
}

class WaiveDto {
  @IsString() @MaxLength(40) member!: string;
  @IsString() @MaxLength(10) date!: string;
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

/**
 * Geofenced check-in for support staff and teachers (check-in.service.ts).
 * Every route but the photo returns the caller's view.
 */
@Controller("school/check-in")
export class CheckInController {
  constructor(private readonly checkIns: CheckInService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext, @Query() query: ViewQueryDto) {
    return this.checkIns.view(auth, query);
  }

  /** Everyone's check-ins of one month, for the office. */
  @SchoolSession()
  @Get("log")
  log(@CurrentAuth() auth: AuthContext, @Query() query: ViewQueryDto) {
    return this.checkIns.log(auth, query.month ?? "");
  }

  /** Checks the caller in or out: on campus, with a selfie. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post()
  punch(
    @CurrentAuth() auth: AuthContext,
    @Body() body: PunchDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.checkIns.punch(auth, body, query, requestMeta(request));
  }

  /** One check-in's selfie. */
  @SchoolSession()
  @Get("photos/:id")
  photo(@CurrentAuth() auth: AuthContext, @Param("id") id: string) {
    return this.checkIns.photo(auth, id);
  }

  /** Adds a campus, or edits one when `id` is given. */
  @SchoolSession()
  @Put("campuses")
  saveCampus(
    @CurrentAuth() auth: AuthContext,
    @Body() body: CampusDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.checkIns.saveCampus(auth, body, query, requestMeta(request));
  }

  @SchoolSession()
  @Delete("campuses/:id")
  removeCampus(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.checkIns.removeCampus(auth, id, query, requestMeta(request));
  }

  /** The attendance rules: hours, late and early cuts, overtime, meals. */
  @SchoolSession()
  @Put("rules")
  saveRules(
    @CurrentAuth() auth: AuthContext,
    @Body() body: RulesDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.checkIns.saveRules(
      auth,
      body.rules,
      query,
      requestMeta(request),
    );
  }

  /** Check-in and check-out times for one or many people. */
  @SchoolSession()
  @Put("hours")
  saveHours(
    @CurrentAuth() auth: AuthContext,
    @Body() body: HoursDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.checkIns.saveHours(auth, body, query, requestMeta(request));
  }

  /** What today's rules would change in a month; saved with `apply`. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("recalculate")
  recalculate(
    @CurrentAuth() auth: AuthContext,
    @Body() body: RecalculateDto,
    @Req() request: Request,
  ) {
    return this.checkIns.recalculate(auth, body, requestMeta(request));
  }

  /** Forgives one day's cut. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("waive")
  waive(
    @CurrentAuth() auth: AuthContext,
    @Body() body: WaiveDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.checkIns.waive(auth, body, query, requestMeta(request));
  }

  /** The office marks one day's attendance for teachers. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post("teachers")
  markTeachers(
    @CurrentAuth() auth: AuthContext,
    @Body() body: MarksDto,
    @Query() query: ViewQueryDto,
    @Req() request: Request,
  ) {
    return this.checkIns.markTeachers(auth, body, query, requestMeta(request));
  }
}

class TaskDto {
  @IsString() @MaxLength(120) title!: string;
  @IsOptional() @IsString() @MaxLength(1000) details?: string;
  @IsOptional() @IsIn(taskPriorities) priority?: TaskPriority;
  @IsOptional() @IsString() @MaxLength(10) dueOn?: string;
  @IsString() @MaxLength(40) assignee!: string;
  @IsOptional() @IsString() @MaxLength(40) approver?: string;
}

class TaskProgressDto {
  @IsIn(workStatuses) status!: WorkStatus;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

class TaskDecisionDto {
  @IsBoolean() approve!: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

/**
 * Tasks for support staff (tasks.service.ts). Every route returns the
 * caller's task view.
 */
@Controller("school/tasks")
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.tasks.view(auth);
  }

  /** Assigns a task (a staff member's waits for their chosen approver). */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() body: TaskDto,
    @Req() request: Request,
  ) {
    return this.tasks.create(auth, body, requestMeta(request));
  }

  /** The assignee updates their task's status. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post(":id/status")
  progress(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body() body: TaskProgressDto,
    @Req() request: Request,
  ) {
    return this.tasks.progress(auth, id, body, requestMeta(request));
  }

  /** The approver approves or declines a staff member's task. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post(":id/decision")
  decide(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body() body: TaskDecisionDto,
    @Req() request: Request,
  ) {
    return this.tasks.decide(auth, id, body, requestMeta(request));
  }

  /** Whoever assigned it cancels an open task. */
  @SchoolSession()
  @HttpCode(HttpStatus.OK)
  @Post(":id/cancel")
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Req() request: Request,
  ) {
    return this.tasks.cancel(auth, id, requestMeta(request));
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [StaffController, CheckInController, TasksController],
  providers: [StaffService, CheckInService, TasksService],
})
export class StaffModule {}
