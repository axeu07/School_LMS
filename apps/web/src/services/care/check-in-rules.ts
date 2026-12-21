/**
 * Geofenced check-in for staff and teachers: the rules both ends apply (the
 * same as HR Intel's). The browser uses them to show where the person
 * stands; for a client school the server decides. No imports: copied to the
 * API by apps/api/scripts/sync-lms-models.js.
 */
export type Campus = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  /** Metres from the centre that still count as on campus. */
  radius: number;
};

/** One GPS reading. `accuracy` is the phone's own error estimate in metres. */
export type Fix = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  /** The phone says the reading came from a fake-location app (Android app only). */
  mocked: boolean;
};

export const campusRadius = { min: 20, max: 5000, usual: 150 };
export const maxCampuses = 20;
/** An error estimate above this is "weak GPS": accepted, but flagged. */
export const weakGpsMetres = 100;
/** At most this much of the phone's error counts in the person's favour. */
export const accuracyAllowance = 50;
/** Selfies are deleted after this many days; the attendance record stays. */
export const selfieDays = 90;

/** Metres between two points (haversine). */
export function metresBetween(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const rad = (value: number) => (value * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function validPoint(latitude: unknown, longitude: unknown) {
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

export const isWeakFix = (fix: Fix | null) =>
  !!fix && (fix.accuracy === null || fix.accuracy > weakGpsMetres);

export type Verdict = {
  ok: boolean;
  /** Why not: no reading, or a reading outside every campus. */
  reason: "" | "no-location" | "outside";
  /** The campus judged: the one they are in, else the nearest. */
  campus: Campus | null;
  /** Metres from that campus's centre. */
  distance: number | null;
};

/**
 * Whether a reading is on campus. With no campus set there is nothing to
 * check, so everyone passes; the office is told to add one.
 */
export function campusVerdict(
  campuses: readonly Campus[],
  fix: Fix | null,
): Verdict {
  if (!campuses.length)
    return { ok: true, reason: "", campus: null, distance: null };
  if (!fix || !validPoint(fix.latitude, fix.longitude))
    return { ok: false, reason: "no-location", campus: null, distance: null };
  const allowance = Math.min(Math.max(fix.accuracy ?? 0, 0), accuracyAllowance);
  const judged = campuses
    .map((campus) => {
      const distance = metresBetween(campus, fix);
      return { campus, distance, over: distance - allowance - campus.radius };
    })
    .sort((a, b) => a.over - b.over)[0];
  const ok = judged.over <= 0;
  return {
    ok,
    reason: ok ? "" : "outside",
    campus: judged.campus,
    distance: Math.round(judged.distance),
  };
}

/** "250 m" or "1.2 km". */
export const metresLabel = (metres: number) =>
  metres < 1000
    ? Math.round(metres) + " m"
    : (metres / 1000).toFixed(1) + " km";

/** What a refused person reads, or "" when they may go ahead. */
export function verdictMessage(verdict: Verdict, action: "in" | "out") {
  const verb = "check " + action;
  if (verdict.ok) return "";
  if (verdict.reason === "no-location" || !verdict.campus)
    return "Turn on location to " + verb + ".";
  return (
    "You are " +
    metresLabel(verdict.distance ?? 0) +
    " from " +
    verdict.campus.name +
    " (allowed " +
    metresLabel(verdict.campus.radius) +
    "). Come to the campus to " +
    verb +
    "."
  );
}

/** Why a campus can't be saved, or "". */
export function campusProblem(input: Omit<Campus, "id">) {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80)
    return "Name the campus, e.g. Main campus.";
  if (!validPoint(input.latitude, input.longitude))
    return "Enter a valid latitude and longitude.";
  if (
    !Number.isInteger(input.radius) ||
    input.radius < campusRadius.min ||
    input.radius > campusRadius.max
  )
    return (
      "The radius must be a whole number from " +
      campusRadius.min +
      " to " +
      campusRadius.max +
      " metres."
    );
  return "";
}
