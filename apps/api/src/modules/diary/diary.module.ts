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
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  RequireModule,
  RequirePermissions,
} from "../auth/decorators";
import { DiaryService } from "./diary.service";
import type { DiaryInput } from "./lms/diary-model";

const date = /^\d{4}-\d{2}-\d{2}$/;

/** A diary as the editor sends it; the LMS rules check every value. */
class DiaryDto {
  @IsUUID()
  student!: string;

  @Matches(date, { message: "Choose a valid date." })
  date!: string;

  @IsObject()
  meals!: DiaryInput["meals"];

  @IsString()
  @MaxLength(5)
  napStart!: string;

  @IsString()
  @MaxLength(5)
  napEnd!: string;

  @IsString()
  @MaxLength(16)
  mood!: DiaryInput["mood"];

  @Type(() => Number)
  @IsInt()
  potty!: number;

  @Type(() => Number)
  @IsInt()
  diaper!: number;

  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  activities!: string[];

  @IsString()
  @MaxLength(2000)
  note!: string;

  /** Send to the parents (a sent diary is always resent when it changes). */
  @IsOptional()
  @IsBoolean()
  send?: boolean;
}

class SendDraftsDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID("all", { each: true })
  ids!: string[];
}

class ReplyDto {
  @IsString()
  @MaxLength(1000)
  reply!: string;
}

class DiarySettingsDto {
  @IsString()
  @MaxLength(5)
  deadline!: string;
}

/**
 * Daily diary (Phase 4B.2, care/diary-model.ts). The module switch and the
 * permission are checked on every route; the service applies the record
 * rules (teacher: their current classes; parent: linked children) and
 * refuses demo schools.
 */
@RequireModule("daily-diary")
@Controller("school/diary")
export class DiaryController {
  constructor(private readonly diary: DiaryService) {}

  @RequirePermissions("diary.read")
  @Get()
  view(
    @CurrentAuth() auth: AuthContext,
    @Query("date") day: string | undefined,
  ) {
    return this.diary.view(auth, day || undefined);
  }

  @RequirePermissions("diary.write")
  @Put()
  async save(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: DiaryDto,
    @Req() request: Request,
  ) {
    const { send, ...input } = dto;
    const result = await this.diary.save(
      auth,
      input,
      !!send,
      requestMeta(request),
    );
    return { ...result, ...(await this.diary.view(auth, input.date)) };
  }

  @RequirePermissions("diary.write")
  @Post("send")
  @HttpCode(HttpStatus.OK)
  sendDrafts(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: SendDraftsDto,
    @Req() request: Request,
  ) {
    return this.diary.sendDrafts(auth, dto.ids, requestMeta(request));
  }

  @RequirePermissions("diary.write")
  @Delete(":id")
  deleteDraft(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Req() request: Request,
  ) {
    return this.diary.deleteDraft(auth, id, requestMeta(request));
  }

  @RequirePermissions("diary.read")
  @Post(":id/read")
  @HttpCode(HttpStatus.OK)
  markRead(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.diary.markRead(auth, id);
  }

  @RequirePermissions("diary.read")
  @Post(":id/reply")
  @HttpCode(HttpStatus.OK)
  reply(
    @CurrentAuth() auth: AuthContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ReplyDto,
    @Req() request: Request,
  ) {
    return this.diary.reply(auth, id, dto.reply, requestMeta(request));
  }

  @RequirePermissions("diary.write", "school.settings.manage")
  @Put("settings")
  saveSettings(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: DiarySettingsDto,
    @Req() request: Request,
  ) {
    return this.diary.saveSettings(auth, dto.deadline, requestMeta(request));
  }

  @RequirePermissions("diary.read")
  @Get("export/:student")
  exportFor(
    @CurrentAuth() auth: AuthContext,
    @Param("student", new ParseUUIDPipe()) student: string,
  ) {
    return this.diary.exportFor(auth, student);
  }
}

@Module({
  controllers: [DiaryController],
  providers: [DiaryService],
  exports: [DiaryService],
})
export class DiaryModule {}
