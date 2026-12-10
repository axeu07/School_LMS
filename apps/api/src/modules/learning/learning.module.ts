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
import { ArrayMaxSize, IsArray } from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import { CurrentAuth, SchoolSession } from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import { LearningService, type LearningChange } from "./learning.service";

class LearningChangesDto {
  @IsArray()
  @ArrayMaxSize(500)
  changes!: LearningChange[];
}

/**
 * Courses and lessons, online tests and quizzes, exams and results
 * (learning-model.ts, results-model.ts). Each part follows its own module
 * switch and permissions, checked per record inside the service.
 */
@Controller("school/learning")
export class LearningController {
  constructor(private readonly learning: LearningService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.learning.view(auth);
  }

  @SchoolSession()
  @Post("changes")
  @HttpCode(HttpStatus.OK)
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: LearningChangesDto,
    @Req() request: Request,
  ) {
    return this.learning.apply(auth, dto.changes, requestMeta(request));
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [LearningController],
  providers: [LearningService],
})
export class LearningModule {}
