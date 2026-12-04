"use client";

import type { SchoolId } from "@/types/demo";
import type { AcademicSchool } from "@/services/academic-model";
import { getClientSchool } from "@/services/local-store";
import { schoolOf } from "@/services/preschool-model";
import { preschoolSnapshot } from "@/services/preschool-store";
import { loadServerEmergencyExport } from "@/services/server-emergency";
import { loadServerHealthExport } from "@/services/server-health";
import { emergencyExport } from "./emergency-model";
import { healthExport } from "./health-model";

import { serverCareExport } from "./server-care-export";
import type { PreschoolSchool } from "@/services/preschool-model";

/**
 * The care part of a child's data export: health and emergency (4B.3/4B.5),
 * pickup and transport (4B.4/4B.6). From the server for a client school
 * (which checks access and audits the export), from this browser's demo
 * records otherwise. A section the profile may not export, or whose module
 * is off, is left out. Never includes pass secrets, pickup-person photos or
 * GPS tracker details.
 */
export type CareExport = Record<string, unknown>;

export async function careExport(
  schoolId: SchoolId,
  records: AcademicSchool,
  student: string,
): Promise<CareExport> {
  if (getClientSchool()) {
    const [health, emergency, operations] = await Promise.all([
      loadServerHealthExport(student),
      loadServerEmergencyExport(student),
      serverCareExport(student),
    ]);
    return present({ health, emergency, ...operations });
  }
  const school = schoolOf(preschoolSnapshot(), schoolId);
  return present({
    health: healthExport(school, student),
    emergency: emergencyExport(school, records, student),
    ...demoCareExport(school, student),
  });
}

/** Drops the health and emergency sections the reader may not export. */
function present(sections: CareExport): CareExport {
  const out: CareExport = { ...sections };
  for (const key of ["health", "emergency"])
    if (out[key] === undefined || out[key] === null) delete out[key];
  return out;
}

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
