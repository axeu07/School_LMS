import { BadRequestException } from "@nestjs/common";

/**
 * White-label rules. These copy saveBranding() in
 * apps/web/src/services/branding-model.ts so the API accepts exactly what
 * the branding editor accepts. Keep both in step.
 */
export interface BrandingInput {
  displayName: string;
  tagline: string;
  primary: string;
  /** Data URL, or "" for initials. */
  logo: string;
  code: string;
  subdomain: string;
  welcome: string;
}

export interface Theme {
  primary?: string;
  tagline?: string;
  welcome?: string;
  /**
   * A ready-made look set by the platform team (e.g. "oak-ivy"), kept when
   * the school edits its branding. "" or missing: the brand colour only.
   */
  preset?: string;
}

const hexPattern = /^#[0-9a-f]{6}$/i;
const logoPattern =
  /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
export const maxLogoLength = 280_000;
/** LessonBox Slate Blue: the default brand colour of a new school. */
export const defaultPrimary = "#2f4a6d";

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const c = parseInt(hex.slice(index, index + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

function rule(condition: boolean, message: string) {
  if (!condition) throw new BadRequestException(message);
}

/** Trims and checks branding. Throws 400 with the editor's wording. */
export function normalizeBranding(value: BrandingInput): BrandingInput {
  const next: BrandingInput = {
    displayName: value.displayName.trim(),
    tagline: value.tagline.trim(),
    primary: value.primary.trim().toLowerCase(),
    logo: value.logo,
    code: value.code.trim().toUpperCase(),
    subdomain: value.subdomain.trim().toLowerCase(),
    welcome: value.welcome.trim(),
  };
  rule(
    next.displayName.length >= 2 && next.displayName.length <= 80,
    "Enter a display name of 2 to 80 characters.",
  );
  rule(next.tagline.length <= 120, "Keep the tagline under 120 characters.");
  rule(
    next.welcome.length <= 200,
    "Keep the welcome message under 200 characters.",
  );
  rule(hexPattern.test(next.primary), "Choose a brand colour.");
  rule(
    contrastRatio(next.primary, "#ffffff") >= 4.5,
    "This colour is too light for white text on buttons. Choose a darker shade (contrast must be at least 4.5:1).",
  );
  rule(
    /^[A-Z0-9]{3,8}$/.test(next.code),
    "The school code must be 3 to 8 letters or numbers.",
  );
  rule(
    /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(next.subdomain) &&
      next.subdomain.length >= 3,
    "The subdomain must be 3 to 32 lowercase letters, numbers or hyphens.",
  );
  rule(
    !next.logo ||
      (logoPattern.test(next.logo) && next.logo.length <= maxLogoLength),
    "Upload a PNG, JPG, WebP or SVG logo under 200 KB.",
  );
  return next;
}

/** The branding the web app shows, from a School row. */
export function brandingOf(school: {
  name: string;
  code: string;
  slug: string;
  subdomain: string | null;
  logoUrl: string | null;
  theme: unknown;
}) {
  const theme = (school.theme ?? {}) as Theme;
  return {
    slug: school.slug,
    displayName: school.name,
    tagline: theme.tagline ?? "",
    primary: theme.primary ?? defaultPrimary,
    logo: school.logoUrl ?? "",
    code: school.code,
    subdomain: school.subdomain ?? school.slug,
    welcome: theme.welcome ?? "",
    preset: typeof theme.preset === "string" ? theme.preset : "",
  };
}

export const brandingSelect = {
  id: true,
  name: true,
  code: true,
  slug: true,
  subdomain: true,
  logoUrl: true,
  theme: true,
} as const;
