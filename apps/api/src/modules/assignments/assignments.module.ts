import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Module,
  Post,
  Req,
} from "@nestjs/common";
import { ArrayMaxSize, IsArray } from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  RequireModule,
  SchoolSession,
} from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import { AssignmentsService, type WorkChange } from "./assignments.service";

class WorkChangesDto {
  @IsArray()
  @ArrayMaxSize(100)
  changes!: WorkChange[];
}

/**
 * Homework and assignments (assignment-model.ts): teachers set and grade
 * them, students save and submit work. They are read with the academic
 * records (GET /school/academics), filtered for the profile.
 */
@RequireModule("assignments")
@Controller("school/assignments")
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  /** Permissions are checked per command inside the service. */
  @SchoolSession()
  @Post("changes")
  @HttpCode(HttpStatus.OK)
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: WorkChangesDto,
    @Req() request: Request,
  ) {
    return this.assignments.apply(auth, dto.changes, requestMeta(request));
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [AssignmentsController],
  providers: [AssignmentsService],
})
export class AssignmentsModule {}
