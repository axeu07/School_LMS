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
import { CurrentAuth, RequireModule, SchoolSession } from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import {
  CommunicationService,
  type CommunicationChange,
} from "./communication.service";
import { DoubtsService } from "./doubts.service";

class CommunicationChangesDto {
  @IsArray()
  @ArrayMaxSize(300)
  changes!: CommunicationChange[];
}

class DoubtChangesDto {
  @IsArray()
  @ArrayMaxSize(50)
  changes!: { record?: Record<string, unknown> }[];
}

/**
 * School calendar and PTM booking (Calendar module), teacher–parent
 * messaging (Messages module) and in-app notifications. Module switches
 * and permissions are checked per record inside the service.
 */
@Controller("school/communication")
export class CommunicationController {
  constructor(private readonly communication: CommunicationService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.communication.view(auth);
  }

  @SchoolSession()
  @Post("changes")
  @HttpCode(HttpStatus.OK)
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CommunicationChangesDto,
    @Req() request: Request,
  ) {
    return this.communication.apply(auth, dto.changes, requestMeta(request));
  }
}

/** The anonymous doubt board (Doubt board module). */
@RequireModule("doubt-board")
@Controller("school/doubts")
export class DoubtsController {
  constructor(private readonly doubts: DoubtsService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.doubts.view(auth);
  }

  /** Permissions are checked per change inside the service. */
  @SchoolSession()
  @Post("changes")
  @HttpCode(HttpStatus.OK)
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: DoubtChangesDto,
    @Req() request: Request,
  ) {
    return this.doubts.apply(auth, dto.changes, requestMeta(request));
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [CommunicationController, DoubtsController],
  providers: [CommunicationService, DoubtsService],
})
export class CommunicationModule {}
