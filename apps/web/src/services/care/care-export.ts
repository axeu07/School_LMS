import type { PreschoolSchool } from "@/services/preschool-model";

/**
 * The pickup (4B.4) and transport (4B.6) part of a child's data export.
 * (The full care export, with health and emergency, is privacy-care-export.ts.)
 * Never includes pass secrets, pickup-person photos or GPS tracker details.
 */
export type CareExport = Record<string, unknown>;

/** A demo school: from the browser preschool records. */
export function demoCareExport(
  school: PreschoolSchool | undefined,
  student: string,
): CareExport {
  if (!school) return {};
  const mine = <T extends { student: string }>(rows: T[]) =>
    rows.filter((row) => row.student === student);
  const ride = school.riders.find((row) => row.student === student);
  const vehicle = school.vehicles.find((row) => row.id === ride?.vehicle);
  const stop = school.routes
    .flatMap((route) => route.stops)
    .find((row) => row.id === ride?.stop);
  return {
    pickupPeople: mine(school.pickupPeople).map((row) => ({
      name: row.name,
      relation: row.relation,
      phone: row.phone,
      status: row.status,
      addedBy: row.addedBy,
    })),
    pickupPasses: mine(school.passes).map((row) => ({
      date: row.date,
      time: row.time,
      name: row.name,
      relation: row.relation,
      phone: row.phone,
      note: row.note,
      status: row.status,
    })),
    gateLog: mine(school.gate).map((row) => ({
      date: row.date,
      kind: row.kind,
      time: row.time,
      person: row.person,
      method: row.method,
    })),
    transport:
      vehicle && stop
        ? {
            vehicle: vehicle.label + " (" + vehicle.number + ")",
            stop: stop.name,
            pickup: stop.am,
            drop: stop.pm,
          }
        : null,
    tripEvents: mine(school.trips).map((row) => ({
      date: row.date,
      time: row.time,
      kind: row.kind,
      stopName:
        school.routes
          .flatMap((route) => route.stops)
          .find((s) => s.id === row.stop)?.name ?? row.stop,
    })),
  };
}
