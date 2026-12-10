"use client";

import type { DemoRole, SchoolId } from "@/types/demo";
import {
  useIsClientSchool,
  useSectionAllowed,
} from "@/features/demo/school-modules";
import { getClientSchool } from "@/services/local-store";
import type { PreschoolSchool } from "@/services/preschool-model";
import { usePreschoolSchool } from "@/services/preschool-store";
import { useServerDiary } from "@/services/server-diary";
import { useServerEmergency } from "@/services/server-emergency";
import { useServerHealth } from "@/services/server-health";
import { useServerPickup } from "@/services/server-pickup";
import { useServerTransport } from "@/services/server-transport";

/**
 * 4B.7: the care records a preschool dashboard reads. A demo school reads
 * this browser's records; a client school reads each care module from the
 * server (already limited to what the profile may see). A module that is
 * switched off, or that the profile may not open, contributes nothing.
 * `server` tells the dashboard to leave out the demo's simulated bus map:
 * client vehicles show their real tracking status instead.
 */
export function useCareSchool(
  schoolId: SchoolId,
  role: DemoRole,
): { school: PreschoolSchool; server: boolean } {
  const demo = usePreschoolSchool(schoolId);
  const server = useIsClientSchool();
  const open = useSectionAllowed(role);
  const on = (slug: string) => server && open(slug);
  const slug = server ? getClientSchool() : null;
  const diary = useServerDiary(on("daily-diary")).view;
  const pickup = useServerPickup(on("pickup")).view;
  const health = useServerHealth(on("health") ? slug : null);
  const emergency = useServerEmergency(on("emergency") ? slug : null);
  const transport = useServerTransport(on("transport")).view;
  if (!server) return { school: demo, server };
  return {
    server,
    school: {
      diaries: diary?.diaries ?? [],
      pickupPeople: pickup?.pickupPeople ?? [],
      passes: pickup?.passes ?? [],
      gate: pickup?.gate ?? [],
      health: health?.health ?? [],
      incidents: health?.incidents ?? [],
      contacts: emergency?.contacts ?? [],
      broadcasts: emergency?.broadcasts ?? [],
      vehicles: transport?.vehicles ?? [],
      routes: transport?.routes ?? [],
      riders: transport?.riders ?? [],
      trips: transport?.trips ?? [],
    },
  };
}
