import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from "class-validator";
import { SchoolPlan, SchoolStatus } from "../../generated/prisma/client";

/** Super Admin onboards a school and names its first School Admin. */
export class CreateSchoolDto {
  @IsString()
  @Length(2, 80)
  name!: string;

  /** 3 to 8 letters or numbers; checked with the branding rules. */
  @IsString()
  @MaxLength(16)
  code!: string;

  /** Also the school's sign-in address (/login/<subdomain>). */
  @IsString()
  @MaxLength(64)
  subdomain!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  /** Future commercial use; schools are custom clients today. */
  @IsOptional()
  @IsEnum(SchoolPlan)
  plan?: SchoolPlan;

  @IsEnum(SchoolStatus)
  status!: SchoolStatus;

  /** Modules agreed with the school. Omit for every standard module. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  modules?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(16)
  primary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  tagline?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  welcome?: string;

  @IsString()
  @Length(2, 160)
  adminName!: string;

  @IsEmail({}, { message: "Enter the School Admin's email." })
  @MaxLength(254)
  adminEmail!: string;
}

export class UpdateSchoolDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @IsEnum(SchoolPlan)
  plan?: SchoolPlan;

  @IsOptional()
  @IsEnum(SchoolStatus)
  status?: SchoolStatus;

  /** False suspends the school: sign-in stops and open sessions end. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** The modules switched on for this school (foundation modules always are). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  modules?: string[];

  /** School-specific configuration for custom functionality (JSON object). */
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;

  /** Future commercial use: plan switches, or null to follow the plan. */
  @IsOptional()
  @IsObject()
  features?: Record<string, boolean | null>;
}

export class AddPlatformAdminDto {
  @IsString()
  @Length(2, 160)
  name!: string;

  @IsEmail({}, { message: "Enter the Super Admin's email." })
  @MaxLength(254)
  email!: string;

  /** The Platform Owner's own password, asked again for this action. */
  @IsString()
  @Length(1, 256)
  currentPassword!: string;
}

export class ConfirmPasswordDto {
  @IsString()
  @Length(1, 256)
  currentPassword!: string;
}

export class InviteDto {
  @IsEmail({}, { message: "Enter the School Admin's email." })
  @MaxLength(254)
  email!: string;
}

export class StartSupportDto {
  @IsUUID()
  schoolId!: string;

  @IsString()
  @Length(10, 300, {
    message: "Give a reason of 10 to 300 characters; it goes in the audit log.",
  })
  reason!: string;
}
