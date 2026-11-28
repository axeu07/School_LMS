import { IsString, MaxLength } from "class-validator";
import { maxLogoLength } from "./branding.rules";

/** Field rules beyond length are checked by normalizeBranding(). */
export class BrandingDto {
  @IsString()
  @MaxLength(160)
  displayName!: string;

  @IsString()
  @MaxLength(240)
  tagline!: string;

  @IsString()
  @MaxLength(16)
  primary!: string;

  @IsString()
  @MaxLength(maxLogoLength)
  logo!: string;

  @IsString()
  @MaxLength(16)
  code!: string;

  @IsString()
  @MaxLength(64)
  subdomain!: string;

  @IsString()
  @MaxLength(400)
  welcome!: string;
}
