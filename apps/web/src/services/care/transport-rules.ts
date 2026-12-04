/**
 * Phase 4B.6 transport rules shared by the web app and the API. The API
 * holds an identical copy (apps/api/src/modules/transport/lms, written by
 * apps/api/scripts/sync-lms-models.js); keep this file free of imports.
 *
 * Live GPS is not connected: no tracker hardware or vendor has been chosen.
 * Vehicles can be mapped to a future tracker, and the location contract
 * below is what any provider must deliver.
 */

export const vehicleKinds = ["Bus", "Van"] as const;
export const vehicleStatuses = ["Active", "Maintenance"] as const;
export const tripKinds = [
  "Boarded",
  "Reached school",
  "Left school",
  "Dropped at stop",
] as const;
export type TripKind = (typeof tripKinds)[number];
export const maxVehicleCapacity = 80;
export const maxRouteMinutes = 240;

/** "uk07pa4521", for matching however the number is typed. */
export function vehicleKey(number: string) {
  return number.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

/** Where a vehicle's positions would come from. "none" until one is fitted. */
export const trackerProviders = [
  "none",
  "device",
  "vendor-api",
  "traccar",
] as const;
export type TrackerProvider = (typeof trackerProviders)[number];

/**
 * One position report, whatever the provider. Coordinates are WGS84
 * degrees; `recordedAt` is when the tracker took the fix (ISO time), not
 * when the server received it.
 */
export type VehicleLocation = {
  latitude: number;
  longitude: number;
  speedKmh?: number;
  /** Degrees clockwise from north, 0–359. */
  heading?: number;
  /** Horizontal accuracy in metres. */
  accuracyM?: number;
  recordedAt: string;
};

/** A position older than this is shown as stale. */
export const staleAfterSeconds = 120;
/** No position for this long: the tracker is offline. */
export const offlineAfterSeconds = 15 * 60;

export type TrackingStatus =
  "not configured" | "waiting for tracker" | "live" | "stale" | "offline";

/**
 * A vehicle's tracking state. Only real tracker reports count: the demo's
 * simulated positions are never stored and never reach this.
 */
export function trackingStatus(
  vehicle: {
    trackerProvider: string;
    trackerId: string;
    lastRecordedAt?: string | null;
  },
  nowMs: number,
): TrackingStatus {
  if (vehicle.trackerProvider === "none" || !vehicle.trackerId)
    return "not configured";
  if (!vehicle.lastRecordedAt) return "waiting for tracker";
  const age = (nowMs - Date.parse(vehicle.lastRecordedAt)) / 1000;
  if (age > offlineAfterSeconds) return "offline";
  return age > staleAfterSeconds ? "stale" : "live";
}

export const trackingLabels: Record<TrackingStatus, string> = {
  "not configured": "Live tracking not configured",
  "waiting for tracker": "Tracker mapped · no position received yet",
  live: "Live",
  stale: "Position delayed",
  offline: "Tracker offline",
};

/** Why a location report is unusable, or "" when it is valid. */
export function locationProblem(location: VehicleLocation, nowMs: number) {
  const { latitude, longitude, speedKmh, heading, accuracyM } = location;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return "Coordinates are out of range.";
  if (speedKmh !== undefined && !(speedKmh >= 0 && speedKmh <= 200))
    return "Speed is out of range.";
  if (heading !== undefined && !(heading >= 0 && heading < 360))
    return "Heading is out of range.";
  if (accuracyM !== undefined && !(accuracyM >= 0 && accuracyM <= 10_000))
    return "Accuracy is out of range.";
  const at = Date.parse(location.recordedAt);
  if (Number.isNaN(at)) return "The fix time is missing.";
  if (at > nowMs + 60_000) return "The fix time is in the future.";
  return "";
}

/** Optional real coordinates for a stop: both or neither. */
export function coordinatesProblem(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
) {
  const has = (value: number | null | undefined) =>
    value !== null && value !== undefined;
  if (!has(latitude) && !has(longitude)) return "";
  if (!has(latitude) || !has(longitude))
    return "Enter both latitude and longitude, or neither.";
  return Math.abs(latitude!) <= 90 && Math.abs(longitude!) <= 180
    ? ""
    : "Coordinates are out of range.";
}
