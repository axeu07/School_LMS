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
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import type { Request } from "express";
import { requestMeta, type AuthContext } from "../auth/auth.types";
import {
  CurrentAuth,
  RequirePermissions,
  SchoolSession,
} from "../auth/decorators";
import { PrismaService } from "../../database/prisma.service";
import { AuthModule } from "../auth/auth.module";
import { moduleCatalog } from "../platform/modules";
import { AccountsService } from "./accounts.service";
import { AcademicsService, type AcademicChange } from "./academics.service";
import { PrivacyService, type PrivacyChange } from "./privacy.service";
import { RolesService } from "./roles.service";

class ChangesDto {
  /** [{ table, record }] to save or [{ table, remove: id }] to remove. */
  @IsArray()
  @ArrayMaxSize(100)
  changes!: AcademicChange[];
}

/** A bulk import: up to 1,000 rows, each adding a few records. */
class ImportDto {
  @IsArray()
  @ArrayMaxSize(4000)
  changes!: AcademicChange[];
}

class InviteDto {
  @IsIn(["teacher", "student", "parent", "staff"])
  kind!: "teacher" | "student" | "parent" | "staff";

  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID("all", { each: true })
  ids!: string[];
}

class PrivacyChangesDto {
  @IsArray()
  @ArrayMaxSize(1000)
  changes!: PrivacyChange[];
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

  /**
   * The rows of a bulk import, checked again with the LMS rules and saved
   * together. Imported people wait as pending activation (no invitations).
   */
  @SchoolSession()
  @Post("import")
  @HttpCode(HttpStatus.OK)
  import(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ImportDto,
    @Req() request: Request,
  ) {
    return this.academics.apply(
      auth,
      dto.changes,
      requestMeta(request),
      "import",
    );
  }
}

/** Account activation for the people of the signed-in (client) school. */
@RequirePermissions("people.manage")
@Controller("school/accounts")
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  list(@CurrentAuth() auth: AuthContext) {
    return this.accounts.list(auth);
  }

  /** Invite one person or many; students get activation codes back. */
  @Post("invite")
  @HttpCode(HttpStatus.OK)
  invite(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: InviteDto,
    @Req() request: Request,
  ) {
    return this.accounts.invite(auth, dto.kind, dto.ids, requestMeta(request));
  }
}

/** Consent requests and data requests (privacy-model.ts). */
@Controller("school/privacy")
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @SchoolSession()
  @Get()
  view(@CurrentAuth() auth: AuthContext) {
    return this.privacy.view(auth);
  }

  /** Permissions are checked per command inside the service. */
  @SchoolSession()
  @Post("changes")
  @HttpCode(HttpStatus.OK)
  apply(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: PrivacyChangesDto,
    @Req() request: Request,
  ) {
    return this.privacy.apply(auth, dto.changes, requestMeta(request));
  }
}

/** The signed-in school's own details, for its settings page. */
@Controller("school")
export class SchoolProfileController {
  constructor(private readonly prisma: PrismaService) {}

  @SchoolSession()
  @Get("profile")
  async profile(@CurrentAuth() auth: AuthContext) {
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: {
        name: true,
        code: true,
        slug: true,
        subdomain: true,
        location: true,
        status: true,
        isDemo: true,
      },
    });
    return {
      ...school,
      modules: [...auth.modules].map((key) => ({
        key,
        label: moduleCatalog[key as keyof typeof moduleCatalog]?.label ?? key,
        foundation:
          "foundation" in
          (moduleCatalog[key as keyof typeof moduleCatalog] ?? {}),
      })),
    };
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
  imports: [AuthModule],
  controllers: [
    AcademicsController,
    AccountsController,
    PrivacyController,
    SchoolProfileController,
    RolesController,
  ],
  providers: [AcademicsService, AccountsService, PrivacyService, RolesService],
  exports: [AcademicsService, AccountsService],
})
export class AcademicsModule {}
