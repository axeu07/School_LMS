"use client";

import { useState } from "react";
import { useDemo } from "@/features/demo/demo-context";
import { useIsClientSchool } from "@/features/demo/school-modules";
import {
  demoActions,
  demoCheckInStore,
  demoCheckInView,
  demoSchoolOf,
  type DemoPerson,
} from "@/services/check-in-demo";
import { useNow } from "@/services/learning-store";
import { useLocalStore } from "@/services/local-store";
import {
  checkInServer,
  useServerCheckIn,
  type CheckInActions,
  type CheckInView,
} from "@/services/server-check-in";
import { sampleStaffView } from "./staff-demo";

/** Everyone who checks in at a demo school: its teachers, the sample staff. */
const demoPeople = (
  teachers: { id: string; name: string; status: string }[],
): DemoPerson[] => [
  ...teachers
    .filter((item) => item.status === "Active")
    .map(({ id, name }) => ({
      id,
      name,
      kind: "teacher" as const,
      job: "Teacher",
      start: "",
      end: "",
    })),
  ...sampleStaffView("school-admin").staff.map((item) => ({
    id: item.id,
    name: item.name,
    kind: "staff" as const,
    job: item.designation,
    start: item.shiftStart,
    end: item.shiftEnd,
    salary: item.monthlySalary,
  })),
];

/**
 * Check-in records and commands: a client school's from the server, a demo
 * school's (and the Android app's) from this device.
 */
export function useCheckIn(): {
  client: boolean;
  view: CheckInView | undefined;
  error?: string;
  actions: CheckInActions;
} {
  const client = useIsClientSchool();
  const { role, schoolId, records, data } = useDemo();
  const server = useServerCheckIn(client);
  const saved = useLocalStore(demoCheckInStore);
  const now = useNow(30_000);
  const [at, setAt] = useState<{ date?: string; month?: string }>({});
  if (client) return { client, ...server, actions: checkInServer };

  const state = demoSchoolOf(saved, schoolId);
  const sample = role === "staff" ? sampleStaffView("staff") : null;
  const people = demoPeople(records.teachers);
  const me = sample?.me?.id ?? data.person.id;
  const person: DemoPerson = people.find((item) => item.id === me) ?? {
    id: data.person.id,
    name: data.person.name,
    kind: "teacher",
    job: "Teacher",
    start: "",
    end: "",
  };
  return {
    client,
    view: now
      ? demoCheckInView(
          // The sample month, with today left for a real check-in.
          sample
            ? { ...state, marks: [...sample.monthMarks, ...state.marks] }
            : state,
          role,
          person,
          people,
          at,
          now,
        )
      : undefined,
    actions: demoActions(schoolId, person, people, (next) =>
      setAt((current) => ({ ...current, ...next })),
    ),
  };
}
