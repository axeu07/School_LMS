"use client";

import type {
  GateEvent,
  PickupPass,
  PickupPerson,
} from "./care/pickup-model";
import { createServerStore } from "./care/server-store";
import { deviceClock } from "./offline-rules";

/**
 * Phase 4B.4: a client school's pickup records live on the server
 * (GET /school/pickup). Pass secrets (OTP, fallback code, signed QR) come
 * back only from the command that issues them and are kept in memory for
 * this page view: the server stores hashes only and never shows them again.
 */
export type ServerPickupView = {
  today: string;
  time: string;
  settings: { passWindowMinutes: number };
  guardians: { id: string; student: string; name: string; relation: string }[];
  pickupPeople: PickupPerson[];
  passes: (PickupPass & {
    issuedBy: "parent" | "school";
    failedAttempts: number;
  })[];
  gate: (GateEvent & { corrected?: string })[];
  corrections: {
    id: string;
    corrects: string;
    reason: string;
    voided: boolean;
    by: string;
    at: string;
  }[];
};

export type IssuedPass = {
  pass: string;
  otp: string;
  code: string;
  qr: string;
  closesAt: string;
};

const store = createServerStore<ServerPickupView>("/school/pickup");
const issued = new Map<string, IssuedPass>();

export const useServerPickup = store.useView;
export const loadServerPickup = store.load;

/** The secrets of a pass issued in this page view, if any. */
export const issuedSecrets = (pass: string) => issued.get(pass);

type WithIssued = { view: ServerPickupView; issued: IssuedPass };
const keep = (result: WithIssued) => {
  issued.set(result.issued.pass, result.issued);
  return result.view;
};

export const pickupServer = {
  addPerson: (body: {
    student: string;
    name: string;
    relation: string;
    phone: string;
    photo: string;
  }) => store.run("/people", "POST", { ...body, photo: body.photo || undefined }),
  approvePerson: (id: string) => store.run("/people/" + id + "/approve", "POST"),
  removePerson: (id: string) => store.run("/people/" + id, "DELETE"),
  createPass: (body: {
    student: string;
    date: string;
    time: string;
    name: string;
    relation: string;
    phone: string;
    note: string;
  }) => store.run<WithIssued>("/passes", "POST", body, keep),
  cancelPass: (id: string) => {
    issued.delete(id);
    return store.run("/passes/" + id + "/cancel", "POST");
  },
  reissuePass: (id: string) =>
    store.run<WithIssued>("/passes/" + id + "/reissue", "POST", undefined, keep),
  unlockPass: (id: string, reason: string) =>
    store.run("/passes/" + id + "/unlock", "POST", { reason }),
  checkIn: (body: { student: string; method: string; collector?: string }) =>
    store.run("/gate/check-in", "POST", body, undefined, (view) => {
      const { today, time } = deviceClock(new Date());
      const collector =
        view.guardians.find((item) => item.id === body.collector) ??
        view.pickupPeople.find((item) => item.id === body.collector);
      return {
        ...view,
        gate: [
          ...view.gate,
          {
            id: "offline-" + body.student,
            student: body.student,
            date: today,
            time,
            kind: "in",
            person: collector?.name ?? "School bus",
            method: body.method as GateEvent["method"],
            by: "",
          },
        ],
      };
    }),
  checkOut: (body: { student: string; collector: string; idChecked: boolean }) =>
    store.run("/gate/check-out", "POST", body),
  verify: (body: { student: string; secret: string; idChecked: boolean }) =>
    store.run("/gate/verify", "POST", body),
  correct: (
    id: string,
    body: { reason: string; voided?: boolean; time?: string; person?: string },
  ) => store.run("/gate/" + id + "/correct", "POST", body),
  saveWindow: (passWindowMinutes: number) =>
    store.run("/settings", "PUT", { passWindowMinutes }),
};
