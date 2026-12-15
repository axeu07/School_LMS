"use client";

import type { ComponentType } from "react";
import type { DemoRole } from "@/types/demo";
import { AlumniHome } from "@/features/alumni/alumni-portal";
import { StaffHome } from "@/features/staff/staff-pages";
import { VendorHome } from "@/features/vendors/vendor-pages";
import { useDemo } from "./demo-context";
import { Dashboard, DashboardSkeleton } from "./dashboard/kit";
import { ParentDashboard } from "./dashboard/parent-dashboard";
import { SchoolAdminDashboard } from "./dashboard/school-admin-dashboard";
import { StudentDashboard } from "./dashboard/student-dashboard";
import { SuperAdminDashboard } from "./dashboard/super-admin-dashboard";
import { TeacherDashboard } from "./dashboard/teacher-dashboard";
import {
  PreschoolAdminDashboard,
  PreschoolParentDashboard,
  PreschoolTeacherDashboard,
} from "@/features/preschool/dashboards";
import {
  useDashboardSources,
  type DashboardSources,
} from "./dashboard/use-dashboard";

/**
 * One dashboard per role, all built from the shared kit in ./dashboard.
 * To add a role, write its composition and register it here.
 */
const dashboards: Record<
  DemoRole,
  ComponentType<{ sources: DashboardSources }>
> = {
  "super-admin": SuperAdminDashboard,
  "school-admin": SchoolAdminDashboard,
  teacher: TeacherDashboard,
  student: StudentDashboard,
  parent: ParentDashboard,
  // Never used: alumni get their own home (below), not the shared sources.
  alumni: () => <AlumniHome />,
  // Never used: support staff get their own home (below).
  staff: () => <StaffHome />,
  // Never used: vendors get their own home (below).
  vendor: () => <VendorHome />,
};

/**
 * The preschool experience gets day-care dashboards. They read the care
 * modules' records: this browser's for a demo school, the server's for a
 * client school (4B.7, features/preschool/care-school.ts).
 */
const preschoolDashboards: Partial<typeof dashboards> = {
  "school-admin": PreschoolAdminDashboard,
  teacher: PreschoolTeacherDashboard,
  parent: PreschoolParentDashboard,
};

/** Phase 4C: an Alumni profile's home reads only its own portal. */
export function RoleOverview() {
  const { role } = useDemo();
  if (role === "staff") return <StaffHome />;
  if (role === "vendor") return <VendorHome />;
  return role === "alumni" ? <AlumniHome /> : <MemberOverview />;
}

function MemberOverview() {
  const sources = useDashboardSources();
  // Time-based figures need the client clock; show the layout until then.
  if (!sources.now || !sources.today) return <DashboardSkeleton />;
  const View =
    (sources.preschool && preschoolDashboards[sources.role]) ||
    dashboards[sources.role];
  return (
    <Dashboard>
      <View sources={sources as DashboardSources} />
    </Dashboard>
  );
}
