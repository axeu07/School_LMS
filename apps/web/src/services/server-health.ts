"use client";

import { api } from "./api-client";
import { createServerSlice } from "./care/server-care";
import type {
  HealthProfile,
  HealthSchool,
  Incident,
} from "./care/health-model";

/**
 * Health records (4B.3) for a client school, from the server
 * (apps/api/src/modules/health). Demo schools keep theirs in the browser
 * (preschool-store.ts). Staff lists carry what care needs; a child's full
 * card is read on its own (card), and the server audits each read.
 */
export type ServerHealth = HealthSchool & {
  /** A Super Admin support session: counts only. */
  restricted: boolean;
  summary?: { profiles: number; incidents: number; awaiting: number };
};

const slice = createServerSlice<ServerHealth>(
  "/school/health",
  { health: [], incidents: [], restricted: false },
  "Health records",
);

export const useServerHealth = slice.useSlice;

export function saveServerProfile(
  slug: string,
  profile: HealthProfile,
  optimistic: (doc: ServerHealth) => ServerHealth,
) {
  const { student, ...body } = profile;
  delete (body as Partial<HealthProfile>).updatedAt;
  return slice.send(
    slug,
    {
      path: "/school/health/profiles/" + student,
      method: "PUT",
      body: {
        ...body,
        medicines: body.medicines.map(
          ({ id, name, dose, time, until, notes }) => ({
            id,
            name,
            dose,
            time,
            until,
            notes,
          }),
        ),
      },
    },
    optimistic,
  );
}

export function authoriseServerMedicine(
  slug: string,
  student: string,
  medicine: string,
  optimistic: (doc: ServerHealth) => ServerHealth,
) {
  return slice.send(
    slug,
    {
      path:
        "/school/health/profiles/" +
        student +
        "/medicines/" +
        medicine +
        "/authorise",
      method: "POST",
    },
    optimistic,
  );
}

export function reportServerIncident(
  slug: string,
  input: Pick<
    Incident,
    "student" | "date" | "time" | "kind" | "description" | "action"
  >,
  optimistic: (doc: ServerHealth) => ServerHealth,
) {
  return slice.send(
    slug,
    { path: "/school/health/incidents", method: "POST", body: input },
    optimistic,
  );
}

export function acknowledgeServerIncident(
  slug: string,
  id: string,
  note: string,
  optimistic: (doc: ServerHealth) => ServerHealth,
) {
  return slice.send(
    slug,
    {
      path: "/school/health/incidents/" + id + "/acknowledge",
      method: "POST",
      body: { note },
    },
    optimistic,
  );
}

export function correctServerIncident(
  slug: string,
  id: string,
  note: string,
  optimistic: (doc: ServerHealth) => ServerHealth,
) {
  return slice.send(
    slug,
    {
      path: "/school/health/incidents/" + id + "/corrections",
      method: "POST",
      body: { note },
    },
    optimistic,
  );
}

/** One child's full card (staff reads are audited on the server). */
export function loadServerCard(student: string) {
  return api<HealthProfile>("/school/health/cards/" + student);
}

/** The child's health section of a privacy export, or undefined without access. */
export function loadServerHealthExport(student: string) {
  return api<unknown>("/school/health/export/" + student).catch(
    () => undefined,
  );
}
