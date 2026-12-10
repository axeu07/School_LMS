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

import { demoCareExport, type CareExport } from "./care-export";
import { serverCareExport } from "./server-care-export";

/**
 * The care part of a child's privacy export: health and emergency
 * (4B.3/4B.5), pickup and transport (4B.4/4B.6). From the server for a
 * client school (which checks access and audits the export), from this
 * browser's demo records otherwise. A section the profile may not export,
 * or whose module is off, is left out. (Kept apart from care-export.ts,
 * whose demo rules load without the API client.)
 */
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

/** Leaves out the health and emergency sections the reader may not export. */
function present(sections: CareExport): CareExport {
  const out: CareExport = { ...sections };
  for (const key of ["health", "emergency"])
    if (out[key] === undefined || out[key] === null) delete out[key];
  return out;
}
