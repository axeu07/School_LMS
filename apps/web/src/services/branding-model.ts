import type { DemoRole, SchoolId } from "@/types/demo";
import { requireRule } from "./academic-model";
import { seniorSchoolLogo } from "./senior-school-logo";
import { oakIvyLogo } from "./oak-ivy-logo";

/** White-label settings for one school's space. */
export type SchoolBranding = {
  displayName: string;
  tagline: string;
  /** Brand colour as #rrggbb. Must be readable as a background for white text. */
  primary: string;
  /**
   * Highlight colour as #rrggbb for badges, avatars and banner icons, with
   * dark text on it. Omit for the design system's default yellow.
   */
  accent?: string;
  /** A small logo as a data URL, or "" to show initials. */
  logo: string;
  /** Short code parents and staff type on the sign-in page. */
  code: string;
  /** Planned address: <subdomain>.lessonbox.example */
  subdomain: string;
  /** Shown on the school's sign-in page. */
  welcome: string;
  /**
   * A ready-made look set by the platform team ("oak-ivy" is the Oak & Ivy
   * website theme). Missing or "": the brand colour only.
   */
  preset?: string;
};

/** The schools' ready-made looks (styles/oak-ivy.css). */
export const brandPresets = ["oak-ivy"] as const;
export type BrandPreset = (typeof brandPresets)[number];
export const presetOf = (branding: SchoolBranding | undefined) =>
  (brandPresets as readonly string[]).includes(branding?.preset ?? "")
    ? (branding!.preset as BrandPreset)
    : undefined;
export type BrandingState = {
  version: 1;
  schools: Record<SchoolId, SchoolBranding>;
};

/** The LessonBox default brand colour (Slate Blue, see styles/theme.css). */
export const lessonBoxPrimary = "#2f4a6d";
/** The default before the LessonBox rebrand; treated as "no colour chosen". */
const previousDefault = "#4937b8";

/**
 * A neutral starting point for branding that isn't a demo school's: the
 * platform's sign-in page, and a client school before its branding loads.
 */
export const neutralBranding: SchoolBranding = {
  displayName: "Your school",
  tagline: "",
  primary: lessonBoxPrimary,
  logo: "",
  code: "",
  subdomain: "",
  welcome: "",
};

export const brandingSeed: BrandingState = {
  version: 1,
  schools: {
    westfield: {
      displayName: "Oak & Ivy Demo",
      tagline: "Dehradun · Where little roots grow strong",
      primary: "#2447d8",
      logo: oakIvyLogo,
      preset: "oak-ivy",
      code: "PRE26",
      subdomain: "preschool",
      welcome:
        "Welcome to the Oak & Ivy Demo. Sign in to follow your child's day.",
    },
    harborview: {
      displayName: "Senior School Demo",
      tagline: "Dehradun · Nursery to Class 12",
      // The green and yellow of the school crest.
      primary: "#006600",
      accent: "#ffff00",
      logo: seniorSchoolLogo,
      code: "SSD26",
      subdomain: "senior",
      welcome:
        "Welcome to the Senior School Demo. Sign in for classes, homework, tests and results.",
    },
    cedar: {
      displayName: "Cedar Grove College",
      tagline: "Grow with purpose",
      primary: "#5b398f",
      logo: "",
      code: "CGC26",
      subdomain: "cedar",
      welcome: "Welcome to Cedar Grove College.",
    },
  },
};

const hexPattern = /^#[0-9a-f]{6}$/i;
const logoPattern =
  /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
export const maxLogoLength = 280_000;

export function decodeBrandingState(raw: string | null): BrandingState {
  if (!raw) return brandingSeed;
  try {
    const data = JSON.parse(raw) as BrandingState;
    if (data?.version !== 1 || !data.schools) return brandingSeed;
    const valid = (Object.keys(brandingSeed.schools) as SchoolId[]).every(
      (id) => {
        const row = data.schools[id];
        return (
          !!row &&
          (
            [
              "displayName",
              "tagline",
              "primary",
              "logo",
              "code",
              "subdomain",
              "welcome",
            ] as const
          ).every((key) => typeof row[key] === "string") &&
          hexPattern.test(row.primary)
        );
      },
    );
    return valid ? data : brandingSeed;
  } catch {
    return brandingSeed;
  }
}

/* ---------- Colour helpers ---------- */

/**
 * Brand colours chosen by name. Every one is dark enough for white text
 * (contrast at least 4.5:1), so any choice passes the branding check.
 */
export const brandColours: { name: string; hex: string }[] = [
  { name: "LessonBox Slate Blue", hex: "#2f4a6d" },
  { name: "Royal blue", hex: "#1d4ed8" },
  { name: "Navy", hex: "#1e3a8a" },
  { name: "Sky blue", hex: "#0369a1" },
  { name: "Teal", hex: "#0f766e" },
  { name: "Green", hex: "#15803d" },
  { name: "Forest green", hex: "#166534" },
  { name: "Olive", hex: "#4d7c0f" },
  { name: "Purple", hex: "#7e22ce" },
  { name: "Violet", hex: "#6d28d9" },
  { name: "Magenta", hex: "#a21caf" },
  { name: "Pink", hex: "#be185d" },
  { name: "Red", hex: "#b91c1c" },
  { name: "Maroon", hex: "#7f1d1d" },
  { name: "Orange", hex: "#c2410c" },
  { name: "Brown", hex: "#92400e" },
  { name: "Gold", hex: "#a16207" },
  { name: "Slate", hex: "#334155" },
  { name: "Charcoal", hex: "#1f2937" },
  { name: "Black", hex: "#111111" },
];

/** The colour's name when it is one of `brandColours`. */
export const brandColourName = (hex: string) =>
  brandColours.find((colour) => colour.hex === hex.toLowerCase())?.name;

function channels(hex: string) {
  return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

function mix(hex: string, target: number, amount: number) {
  return (
    "#" +
    channels(hex)
      .map((value) =>
        Math.round(value + (target - value) * amount)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

/**
 * CSS variables derived from a school's brand colour. They set every theme
 * token (--t-*, see role-themes.css), so the whole workspace (buttons,
 * sidebar, highlights, charts and background) follows the school's colour.
 */
export function brandPalette(
  primary: string,
  accent?: string,
): Record<string, string> {
  const p = /^#[0-9a-f]{6}$/i.test(primary) ? primary.toLowerCase() : "";
  // The highlight colour (design system --ax-accent), when the school has one.
  const highlight: Record<string, string> =
    accent && hexPattern.test(accent) ? { "--ax-accent": accent } : {};
  // No colour chosen (or the old default): the global theme (theme.css)
  // applies as it is, Slate Blue with Sky accents.
  if (!p || p === lessonBoxPrimary || p === previousDefault) return highlight;
  const white = (amount: number) => mix(p, 255, amount);
  const black = (amount: number) => mix(p, 0, amount);
  return {
    "--primary": p,
    "--primary-strong": black(0.18),
    "--accent": white(0.9),
    "--school-accent": p,
    "--school-soft": white(0.88),
    "--t-1": p,
    "--t-1-strong": black(0.2),
    "--t-1-light": white(0.3),
    "--t-ink": black(0.45),
    "--t-soft": white(0.88),
    "--t-soft-2": white(0.94),
    "--t-line": white(0.72),
    "--t-glow": channels(p).join(" "),
    "--t-grad":
      "linear-gradient(135deg, " +
      white(0.15) +
      ", " +
      p +
      " 55%, " +
      black(0.1) +
      ")",
    "--t-grad-hover":
      "linear-gradient(135deg, " +
      p +
      ", " +
      black(0.15) +
      " 55%, " +
      black(0.25) +
      ")",
    "--t-meter":
      "linear-gradient(90deg, " +
      white(0.55) +
      ", " +
      white(0.25) +
      " 60%, " +
      p +
      ")",
    "--t-bar-1": white(0.82),
    "--t-bar-2": white(0.62),
    "--t-bg": white(0.95),
    "--t-a1": white(0.78) + "55",
    "--t-a2": white(0.86) + "55",
    "--t-a3": white(0.82) + "4d",
    "--t-a4": white(0.9) + "47",
    "--t-hero":
      "linear-gradient(125deg, #ffffff 0%, " +
      white(0.94) +
      " 55%, " +
      white(0.86) +
      " 100%)",
    "--tint0-fg": p,
    "--tint0-bg": white(0.88),
    "--border": white(0.86),
    // The sidebar is the brand colour, with a light tint for the active item.
    "--brand-deep": p,
    "--brand-deep-soft": white(0.55),
    ...highlight,
  };
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

/* ---------- Rules ---------- */

export function saveBranding(
  state: BrandingState,
  role: DemoRole,
  actorSchool: SchoolId,
  school: SchoolId,
  value: SchoolBranding,
): BrandingState {
  requireRule(
    role === "super-admin" ||
      (role === "school-admin" && actorSchool === school),
    "Only this school's administrator or the platform owner can change branding.",
  );
  requireRule(state.schools[school], "Choose a school.");
  const next: SchoolBranding = {
    displayName: value.displayName.trim(),
    tagline: value.tagline.trim(),
    primary: value.primary.trim().toLowerCase(),
    ...(value.accent ? { accent: value.accent.trim().toLowerCase() } : {}),
    logo: value.logo,
    code: value.code.trim().toUpperCase(),
    subdomain: value.subdomain.trim().toLowerCase(),
    welcome: value.welcome.trim(),
    // The look is the platform team's choice: an edit keeps it.
    ...(state.schools[school]?.preset
      ? { preset: state.schools[school].preset }
      : {}),
  };
  requireRule(
    next.displayName.length >= 2 && next.displayName.length <= 80,
    "Enter a display name of 2 to 80 characters.",
  );
  requireRule(
    next.tagline.length <= 120,
    "Keep the tagline under 120 characters.",
  );
  requireRule(
    next.welcome.length <= 200,
    "Keep the welcome message under 200 characters.",
  );
  requireRule(hexPattern.test(next.primary), "Choose a brand colour.");
  requireRule(
    next.accent === undefined || hexPattern.test(next.accent),
    "Choose a highlight colour as #rrggbb.",
  );
  requireRule(
    contrastRatio(next.primary, "#ffffff") >= 4.5,
    "This colour is too light for white text on buttons. Choose a darker shade (contrast must be at least 4.5:1).",
  );
  requireRule(
    /^[A-Z0-9]{3,8}$/.test(next.code),
    "The school code must be 3 to 8 letters or numbers.",
  );
  requireRule(
    /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(next.subdomain) &&
      next.subdomain.length >= 3,
    "The subdomain must be 3 to 32 lowercase letters, numbers or hyphens.",
  );
  requireRule(
    !next.logo ||
      (logoPattern.test(next.logo) && next.logo.length <= maxLogoLength),
    "Upload a PNG, JPG, WebP or SVG logo under 200 KB.",
  );
  for (const [id, other] of Object.entries(state.schools)) {
    if (id === school) continue;
    requireRule(
      other.code !== next.code,
      "Another school already uses this code.",
    );
    requireRule(
      other.subdomain !== next.subdomain,
      "Another school already uses this subdomain.",
    );
  }
  return { ...state, schools: { ...state.schools, [school]: next } };
}

/** Finds a school by its code or subdomain, as typed on the sign-in page. */
export function findSchool(state: BrandingState, input: string) {
  const value = input
    .trim()
    .toLowerCase()
    // The address before the LessonBox rename is still accepted.
    .replace(/\.(?:lessonbox|acadmaxis)\.example$/, "");
  if (!value) return undefined;
  return (Object.entries(state.schools) as [SchoolId, SchoolBranding][]).find(
    ([, item]) => item.code.toLowerCase() === value || item.subdomain === value,
  )?.[0];
}
