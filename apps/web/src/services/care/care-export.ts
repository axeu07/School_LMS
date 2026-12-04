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

/**
 * The child's health and emergency sections for a privacy export: from the
 * server for a client school (which checks access and audits the export),
 * from this browser's demo records otherwise. A section the profile may not
 * export, or whose module is off, is left out.
 */
export async function careExport(
  schoolId: SchoolId,
  records: AcademicSchool,
  student: string,
) {
  if (getClientSchool()) {
    const [health, emergency] = await Promise.all([
      loadServerHealthExport(student),
      loadServerEmergencyExport(student),
    ]);
    return { health, emergency };
  }
  const school = schoolOf(preschoolSnapshot(), schoolId);
  return {
    health: healthExport(school, student),
    emergency: emergencyExport(school, records, student),
  };
}
