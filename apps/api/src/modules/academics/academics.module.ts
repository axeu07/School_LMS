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
  Patch,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  RequirePermissions,
  SchoolSession,
} from "../auth/decorators";
import { AcademicsService, type AcademicChange } from "./academics.service";
import { RolesService } from "./roles.service";

class ChangesDto {
  /** [{ table, record }] to save or [{ table, remove: id }] to remove. */
  @IsArray()
  @ArrayMaxSize(100)
  changes!: AcademicChange[];
}

class CreateRoleDto {
  @IsString()
  @MaxLength(60)
  name!: string;

  @IsString()
  baseRole!: string;

  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  permissions!: string[];
}

class UpdateRoleDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  permissions?: string[];
}

class MemberRolesDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  roleIds!: string[];
}

/** Academic structure and people of the signed-in (client) school. */
@Controller("school/academics")
export class AcademicsController {
  constructor(private readonly academics: AcademicsService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.academics.view(auth);
  }

  /** Permissions are checked per record type inside the service. */
  @SchoolSession()
  @Post("changes")
  @HttpCode(HttpStatus.OK)
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChangesDto,
    @Req() request: Request,
  ) {
    return this.academics.apply(auth, dto.changes, requestMeta(request));
  }
}

/** Custom roles, permissions and role assignment for the signed-in school. */
@RequirePermissions("roles.manage")
@Controller("school")
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get("roles")
  list(@CurrentAuth() auth: AuthContext) {
    return this.roles.list(auth);
  }

  @Post("roles")
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateRoleDto,
    @Req() request: Request,
  ) {
    return this.roles.create(auth, dto, requestMeta(request));
  }

  @Patch("roles/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
    @Req() request: Request,
  ) {
    await this.roles.update(auth, id, dto, requestMeta(request));
  }

  @Delete("roles/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    await this.roles.remove(auth, id, requestMeta(request));
  }

  @Get("members")
  members(@CurrentAuth() auth: AuthContext) {
    return this.roles.members(auth);
  }

  @Put("members/:id/roles")
  @HttpCode(HttpStatus.NO_CONTENT)
  async setRoles(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: MemberRolesDto,
    @Req() request: Request,
  ) {
    await this.roles.setMemberRoles(
      auth,
      id,
      dto.roleIds,
      requestMeta(request),
    );
  }
}

@Module({
  controllers: [AcademicsController, RolesController],
  providers: [AcademicsService, RolesService],
})
export class AcademicsModule {}
