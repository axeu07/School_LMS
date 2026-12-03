"use client";

import { createContext, useContext, type ReactNode } from "react";
import { academicRecords, roleProfiles } from "@/mocks/academics";
import { getAcademicDashboard } from "@/services/academic-dashboard";
import type { AcademicSchool } from "@/services/academic-model";
import { useAcademicState } from "@/services/academic-store";
import type { AssignmentActor } from "@/services/assignment-model";
import { listDemoSchools } from "@/services/demo-service";
import {
  demoSchools,
  isPreschool,
  roleHidden,
} from "@/features/preschool/config";
import { studentStage, type StudentStage } from "@/services/student-stage";
import type { DemoRole, School, SchoolId } from "@/types/demo";
import {
  childPreferenceKey,
  schoolPreferenceKey,
  studentPreferenceKey,
  usePreference,
} from "./preferences";
import { useWorkspaceSession } from "./session-guard";

/**
 * The demo schools a role can open: the preschool and Greenwood Public School,
 * minus any school that hides the role (children never sign in at the
 * preschool, so students only see Greenwood).
 */
function schoolsFor(role: DemoRole) {
  return listDemoSchools().filter(
    ({ id }) => demoSchools.includes(id) && !roleHidden(role, id),
  );
}

type DashboardData = NonNullable<ReturnType<typeof getAcademicDashboard>>;
export type DemoContextValue = {
  role: DemoRole;
  profile: (typeof roleProfiles)[DemoRole];
  schools: readonly School[];
  school: School;
  schoolId: SchoolId;
  /** The selected school runs as a preschool (care pages, no K-12 tools). */
  preschool: boolean;
  /** Shared academic records for the selected school. */
  records: AcademicSchool;
  data: DashboardData;
  actor: AssignmentActor;
  /** Student workspaces only: playful up to Class 8, calm from Class 9. */
  stage?: StudentStage;
  /** Changes whenever the school or the parent's active child changes. */
  scopeKey: string;
  setSchool: (id: SchoolId) => void;
  setChild: (id: string) => void;
};

const DemoContext = createContext<DemoContextValue | null>(null);

export function useDemo() {
  const value = useContext(DemoContext);
  if (!value) throw new Error("useDemo must be used inside DemoProvider.");
  return value;
}

/** The current role, or undefined outside the provider. Never throws. */
export function useDemoRole() {
  return useContext(DemoContext)?.role;
}

export function DemoProvider({
  role,
  fallback,
  children,
}: {
  role: DemoRole;
  fallback: ReactNode;
  children: ReactNode;
}) {
  const schools = schoolsFor(role);
  const defaultSchool = schools[0].id;
  const [schoolPreference, setSchool] = usePreference(
    schoolPreferenceKey,
    defaultSchool,
  );
  const schoolId: SchoolId =
    schools.find(({ id }) => id === schoolPreference)?.id ?? defaultSchool;
  const [childId, setChild] = usePreference(childPreferenceKey(schoolId), "");
  const records = useAcademicState().schools[schoolId];
  // A signed-in student sees their own records; in demo mode the profile
  // picker chooses between the Class 8 and Class 10 demo students.
  const session = useWorkspaceSession(role, schoolId);
  const [studentChoice] = usePreference(studentPreferenceKey, "");
  const senior = academicRecords.find((item) => item.schoolId === schoolId)
    ?.senior.id;
  const studentId =
    session?.person ?? (studentChoice === "senior" ? (senior ?? "") : "");
  const data = getAcademicDashboard(
    role,
    schoolId,
    records,
    role === "student" ? studentId : childId,
  );
  if (!data) return fallback;
  const value: DemoContextValue = {
    role,
    profile: roleProfiles[role],
    schools,
    school: data.school,
    schoolId,
    preschool: isPreschool(schoolId),
    records,
    data,
    actor: {
      role,
      school: schoolId,
      person: data.person.id,
      child: data.child?.id,
    },
    scopeKey:
      schoolId +
      "-" +
      (role === "parent"
        ? (data.child?.id ?? "none")
        : role === "student"
          ? data.person.id
          : role),
    stage:
      role === "student" ? studentStage(records, data.person.id) : undefined,
    setSchool,
    setChild,
  };
  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}
