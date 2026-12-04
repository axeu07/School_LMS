"use client";

import { api } from "./api-client";
import { createServerSlice } from "./care/server-care";
import type {
  Broadcast,
  EmergencyContact,
  EmergencySchool,
} from "./care/emergency-model";

/**
 * Emergency contacts and urgent alerts (4B.5) for a client school, from
 * the server (apps/api/src/modules/emergency). Demo schools keep theirs in
 * the browser (preschool-store.ts). Alerts go out in the app only until
 * Phase 5 adds SMS and WhatsApp.
 */
export type ServerEmergency = EmergencySchool & {
  /** Hours an alert stays active (the school's setting). */
  expiryHours: number;
  /** A Super Admin support session: no contact details. */
  restricted: boolean;
};

const slice = createServerSlice<ServerEmergency>(
  "/school/emergency",
  { contacts: [], broadcasts: [], expiryHours: 24, restricted: false },
  "Emergency records",
);

export const useServerEmergency = slice.useSlice;

type Optimistic = (doc: ServerEmergency) => ServerEmergency;

export function saveServerContact(
  slug: string,
  input: Pick<EmergencyContact, "student" | "name" | "relation" | "phone"> & {
    id?: string;
  },
  optimistic: Optimistic,
) {
  return slice.send(
    slug,
    { path: "/school/emergency/contacts", method: "PUT", body: input },
    optimistic,
  );
}

export function changeServerContact(
  slug: string,
  id: string,
  change: "remove" | "up",
  optimistic: Optimistic,
) {
  return slice.send(
    slug,
    {
      path: "/school/emergency/contacts/" + id,
      method: "POST",
      body: { change },
    },
    optimistic,
  );
}

export function sendServerBroadcast(
  slug: string,
  input: Pick<Broadcast, "title" | "message" | "category" | "audience">,
  optimistic: Optimistic,
) {
  return slice.send(
    slug,
    { path: "/school/emergency/broadcasts", method: "POST", body: input },
    optimistic,
  );
}

export function acknowledgeServerBroadcast(
  slug: string,
  id: string,
  optimistic: Optimistic,
) {
  return slice.send(
    slug,
    {
      path: "/school/emergency/broadcasts/" + id + "/acknowledge",
      method: "POST",
    },
    optimistic,
  );
}

export function closeServerBroadcast(
  slug: string,
  id: string,
  optimistic: Optimistic,
) {
  return slice.send(
    slug,
    { path: "/school/emergency/broadcasts/" + id + "/close", method: "POST" },
    optimistic,
  );
}

export function saveServerExpiry(slug: string, hours: number) {
  return slice.send(slug, {
    path: "/school/emergency/settings",
    method: "PUT",
    body: { broadcastExpiryHours: hours },
  });
}

/** The child's emergency section of a privacy export, or undefined without access. */
export function loadServerEmergencyExport(student: string) {
  return api<unknown>("/school/emergency/export/" + student).catch(
    () => undefined,
  );
}
