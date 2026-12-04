/**
 * Phase 4B.4 pickup rules shared by the web app and the API. The API holds
 * an identical copy (apps/api/src/modules/pickup/lms, written by
 * apps/api/scripts/sync-lms-models.js); keep this file free of imports.
 */

/** A pass can be booked for today and up to this many days ahead. */
export const passBookingDays = 7;
/** Minutes either side of the pickup time a pass works, unless the school changes it. */
export const defaultPassWindowMinutes = 120;
export const passWindowChoices = [30, 60, 90, 120, 180, 240] as const;
/** Wrong codes for one pass before it locks. */
export const maxPassAttempts = 5;
/** Expired pass details are kept this long after the pass's day. */
export const passMetadataDays = 30;
/** Gate and trip records are kept for their academic year plus this many years. */
export const retentionYears = 1;

export const otpPattern = /^\d{6}$/;
/** Typed fallback for the QR: neutral, no school branding. */
export const passCodePattern = /^PK-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
export const passCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Signed QR tokens start with this (version 1). */
export const qrTokenPrefix = "AMXP1.";

export const gateMethods = [
  "Parent",
  "Authorised person",
  "OTP",
  "QR pass",
  "School bus",
] as const;

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export const isTime = (value: string) => timePattern.test(value);
export const isDate = (value: string) =>
  datePattern.test(value) &&
  !Number.isNaN(Date.parse(value + "T00:00:00Z")) &&
  new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;

/** "2026-12-04" + n days, in calendar days (no time zone involved). */
export function shiftDate(date: string, days: number) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export const minutesOf = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Indian mobile numbers: ten digits, optionally with +91. */
export function mobileNumber(value: string) {
  const digits = value.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  return digits.length === 10 && /^[6-9]/.test(digits)
    ? "+91 " + digits.slice(0, 5) + " " + digits.slice(5)
    : "";
}

/**
 * Where a pass stands at the school's date and time: it works only on its
 * own day, within `window` minutes either side of its pickup time.
 */
export function passTiming(
  pass: { date: string; time: string },
  window: number,
  today: string,
  now: string,
): "open" | "early" | "late" | "another day" {
  if (pass.date !== today) return pass.date < today ? "late" : "another day";
  const at = minutesOf(now);
  const time = minutesOf(pass.time);
  if (at < time - window) return "early";
  if (at > time + window) return "late";
  return "open";
}

/** The local "YYYY-MM-DDTHH:MM" after which a pass no longer works. */
export function passClosesAt(
  pass: { date: string; time: string },
  window: number,
) {
  const end = Math.min(minutesOf(pass.time) + window, 24 * 60 - 1);
  return (
    pass.date +
    "T" +
    String(Math.floor(end / 60)).padStart(2, "0") +
    ":" +
    String(end % 60).padStart(2, "0")
  );
}

export function passTimingMessage(
  timing: ReturnType<typeof passTiming>,
  window: number,
) {
  if (timing === "another day") return "This pass is for another day.";
  if (timing === "early")
    return (
      "This pass opens " +
      window +
      " minutes before the pickup time. Ask the person to wait, or call the parent."
    );
  if (timing === "late") return "This pass has expired.";
  return "";
}

/** Face photos: PNG, JPEG or WebP data URLs up to 200 KB. */
export const maxPhotoBytes = 200 * 1024;
const photoHeader = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/**
 * Why a photo can't be stored, or "" when it can. The declared type must
 * match the file's own signature (magic bytes), so a renamed file or a
 * script is refused.
 */
export function photoProblem(value: string) {
  const match = photoHeader.exec(value);
  if (!match) return "Upload a PNG, JPG or WebP photo under 200 KB.";
  const [, kind, data] = match;
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  const bytes = (data.length / 4) * 3 - padding;
  if (data.length % 4 !== 0 || bytes < 12 || bytes > maxPhotoBytes)
    return "Upload a PNG, JPG or WebP photo under 200 KB.";
  const head = atob(data.slice(0, 16));
  const code = (index: number) => head.charCodeAt(index);
  const ok =
    kind === "png"
      ? head.startsWith("\x89PNG\r\n\x1a\n")
      : kind === "jpeg"
        ? code(0) === 0xff && code(1) === 0xd8 && code(2) === 0xff
        : head.startsWith("RIFF") && head.slice(8, 12) === "WEBP";
  return ok ? "" : "This file isn't the image type it claims to be.";
}

/** One gate record as the rules need it. */
export type GateRow = {
  id: string;
  student: string;
  date: string;
  kind: "in" | "out";
  time: string;
  /** Set on a correction: the record it replaces. */
  corrects?: string | null;
  /** A correction that cancels the record it replaces. */
  voided?: boolean;
};

/**
 * The records in force: a corrected record is replaced by its correction
 * (and a voiding correction removes it). Originals are never changed.
 */
export function effectiveGate<T extends GateRow>(rows: T[]): T[] {
  const replaced = new Set(
    rows.flatMap((row) => (row.corrects ? [row.corrects] : [])),
  );
  return rows.filter((row) => !replaced.has(row.id) && !row.voided);
}

/** A child's day at the gate, from the records in force. */
export function gateDay<T extends GateRow>(
  rows: T[],
  student: string,
  date: string,
) {
  const events = effectiveGate(rows)
    .filter((row) => row.student === student && row.date === date)
    .sort((a, b) => a.time.localeCompare(b.time));
  const checkIn = events.find((row) => row.kind === "in");
  const checkOut = events.findLast((row) => row.kind === "out");
  return {
    in: checkIn,
    out: checkOut,
    state: checkOut
      ? ("Picked up" as const)
      : checkIn
        ? ("In school" as const)
        : ("Not arrived" as const),
  };
}

/**
 * The last date whose gate and trip records may be deleted: records from an
 * academic year are kept until `retentionYears` after it ends. Dates outside
 * every academic year are kept for `retentionYears + 1` years.
 */
export function retentionCutoff(
  years: { startsOn: string; endsOn: string }[],
  today: string,
) {
  const keep = (date: string) => shiftDate(date, 365 * retentionYears);
  const ended = years
    .filter((year) => keep(year.endsOn) < today)
    .map((year) => year.endsOn)
    .sort();
  const fallback = shiftDate(today, -365 * (retentionYears + 1));
  const latest = ended[ended.length - 1];
  return latest && latest > fallback ? latest : fallback;
}
