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
import { IsIn, IsInt, IsOptional, IsString, MaxLength } from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  RequireModule,
  RequirePermissions,
  SchoolSession,
} from "../auth/decorators";
import { AcademicsModule } from "../academics/academics.module";
import { EmergencyService } from "./emergency.service";

class ContactDto {
  @IsString()
  @MaxLength(40)
  student!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  id?: string;

  @IsString()
  @MaxLength(80)
  name!: string;

  @IsString()
  @MaxLength(40)
  relation!: string;

  @IsString()
  @MaxLength(24)
  phone!: string;
}

class ContactChangeDto {
  @IsIn(["remove", "up"])
  change!: "remove" | "up";
}

class BroadcastDto {
  @IsString()
  @MaxLength(80)
  title!: string;

  @IsString()
  @MaxLength(500)
  message!: string;

  @IsString()
  @MaxLength(30)
  category!: string;

  @IsString()
  @MaxLength(40)
  audience!: string;
}

class SettingsDto {
  @IsInt()
  broadcastExpiryHours!: number;
}

/** Emergency contacts and urgent alerts (4B.5, services/care/emergency-model.ts). */
@RequireModule("emergency")
@Controller("school/emergency")
export class EmergencyController {
  constructor(private readonly emergency: EmergencyService) {}

  /** What this profile may see; checked in the service. */
  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.emergency.view(auth);
  }

  /** The child's emergency section of a privacy export. */
  @SchoolSession()
  @Get("export/:student")
  exportFor(
    @CurrentAuth() auth: AuthContext,
    @Param("student") student: string,
    @Req() request: Request,
  ) {
    return this.emergency.exportFor(auth, student, requestMeta(request));
  }

  /** Adds a contact, or edits one when `id` is given. */
  @RequirePermissions("emergency.contacts")
  @Put("contacts")
  saveContact(
    @CurrentAuth() auth: AuthContext,
    @Body() body: ContactDto,
    @Req() request: Request,
  ) {
    return this.emergency.saveContact(auth, body, requestMeta(request));
  }

  /** Removes a contact or moves it up the calling order. */
  @RequirePermissions("emergency.contacts")
  @HttpCode(HttpStatus.OK)
  @Post("contacts/:id")
  changeContact(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Body() body: ContactChangeDto,
    @Req() request: Request,
  ) {
    return this.emergency.changeContact(
      auth,
      id,
      body.change,
      requestMeta(request),
    );
  }

  @RequirePermissions("emergency.broadcast")
  @Post("broadcasts")
  send(
    @CurrentAuth() auth: AuthContext,
    @Body() body: BroadcastDto,
    @Req() request: Request,
  ) {
    return this.emergency.send(auth, body, requestMeta(request));
  }

  @RequirePermissions("emergency.read")
  @HttpCode(HttpStatus.OK)
  @Post("broadcasts/:id/acknowledge")
  acknowledge(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Req() request: Request,
  ) {
    return this.emergency.acknowledge(auth, id, requestMeta(request));
  }

  @RequirePermissions("emergency.broadcast")
  @HttpCode(HttpStatus.OK)
  @Post("broadcasts/:id/close")
  close(
    @CurrentAuth() auth: AuthContext,
    @Param("id") id: string,
    @Req() request: Request,
  ) {
    return this.emergency.close(auth, id, requestMeta(request));
  }

  @RequirePermissions("emergency.broadcast")
  @Put("settings")
  settings(
    @CurrentAuth() auth: AuthContext,
    @Body() body: SettingsDto,
    @Req() request: Request,
  ) {
    return this.emergency.settings(
      auth,
      body.broadcastExpiryHours,
      requestMeta(request),
    );
  }
}

@Module({
  imports: [AcademicsModule],
  controllers: [EmergencyController],
  providers: [EmergencyService],
})
export class EmergencyModule {}
