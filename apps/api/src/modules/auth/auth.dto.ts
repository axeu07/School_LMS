import {
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

const schoolCode = /^[A-Za-z0-9-]{2,16}$/;
const signInRoles = [
  "super-admin",
  "school-admin",
  "teacher",
  "staff",
  "student",
  "parent",
  "vendor",
  "alumni",
] as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sixDigits = /^\d{6}$/;

/** Omit schoolCode to sign in to the platform (Super Admin). */
export class LoginDto {
  @IsOptional()
  @IsString()
  @Matches(schoolCode, { message: "Enter a valid school code." })
  schoolCode?: string;

  /** Email address, or a student number for students. */
  @IsString()
  @MinLength(1)
  @MaxLength(254)
  identifier!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password!: string;

  /**
   * The role this sign-in is for (e.g. the platform console's page). If the
   * person holds it, that profile opens directly instead of the chooser.
   */
  @IsOptional()
  @IsIn(signInRoles, { message: "Choose a role." })
  role?: (typeof signInRoles)[number];
}

export class OtpRequestDto {
  @IsString()
  @Matches(schoolCode, { message: "Enter a valid school code." })
  schoolCode!: string;

  @IsString()
  @Length(8, 24)
  phone!: string;
}

export class OtpVerifyDto extends OtpRequestDto {
  @IsString()
  @Matches(sixDigits, { message: "Enter the 6-digit code." })
  code!: string;
}

export class ForgotPasswordDto {
  @IsOptional()
  @IsString()
  @Matches(schoolCode, { message: "Enter a valid school code." })
  schoolCode?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(254)
  identifier!: string;
}

export class ResetPasswordDto extends ForgotPasswordDto {
  @IsString()
  @Matches(sixDigits, { message: "Enter the 6-digit code." })
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  newPassword!: string;
}

/** A school ID, or "platform" for the Super Admin console. */
const schoolChoice =
  /^(platform|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** A profile (role assignment) ID, or a school where the user has one. */
export class SwitchSchoolDto {
  @IsOptional()
  @IsString()
  @Matches(schoolChoice, { message: "Choose a school." })
  school?: string;

  @IsOptional()
  @IsString()
  @Matches(uuid, { message: "Choose a profile." })
  profile?: string;
}

export class SelectSchoolDto extends SwitchSchoolDto {
  @IsString()
  @MaxLength(2000)
  selectionToken!: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  currentPassword!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  newPassword!: string;
}
