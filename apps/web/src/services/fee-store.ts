"use client";

import { useSyncExternalStore } from "react";
import type { FeeSchool, FeeState } from "./fee-model";
import { decodeFeeState, feeSeed } from "./fee-seed";
import { createLocalStore, getClientSchool } from "./local-store";
import { getAcademicSnapshot } from "./academic-store";
import { diffFees } from "./audit-model";
import { recordAudit } from "./audit-store";
import { saveServerFees, serverFees, subscribeServerFees } from "./server-fees";

const store = createLocalStore(
  "school-lms-fees",
  feeSeed,
  decodeFeeState,
  (before, after) =>
    recordAudit(
      diffFees(before, after, (id) => getAcademicSnapshot().schools[id]),
    ),
  () => ({
    structure: [],
    invoices: [],
    payments: [],
    reminders: [],
    gateway: { provider: "razorpay", enabled: false, mode: "test", keyId: "" },
    counters: { invoice: 0, receipt: 0 },
  }),
);

/**
 * Demo schools: fees in this browser. A signed-in client school: its
 * records from the server (services/server-fees.ts), never stored here.
 */
let serverView:
  { base: FeeState; doc: FeeSchool; slug: string; state: FeeState } | undefined;

function snapshot(): FeeState {
  const base = store.snapshot();
  const slug = getClientSchool();
  const doc = slug ? serverFees(slug) : undefined;
  if (!slug || !doc) return base;
  if (
    serverView?.base !== base ||
    serverView.doc !== doc ||
    serverView.slug !== slug
  )
    serverView = {
      base,
      doc,
      slug,
      state: { ...base, schools: { ...base.schools, [slug]: doc } },
    };
  return serverView.state;
}

function subscribe(callback: () => void) {
  const local = store.subscribe(callback);
  const server = subscribeServerFees(callback);
  return () => {
    local();
    server();
  };
}

export function useFeeState() {
  return useSyncExternalStore(subscribe, snapshot, store.serverSnapshot);
}

export function updateFeeState(update: (state: FeeState) => FeeState) {
  const slug = getClientSchool();
  if (slug && serverFees(slug)) {
    // The LMS rules run here first (their messages show at once); the
    // server runs the same command again and records it.
    const next = update(snapshot());
    const school = (next.schools as Record<string, FeeSchool>)[slug];
    if (school) saveServerFees(slug, school);
    return;
  }
  store.update(update);
}

export function resetFeeState() {
  store.reset();
}

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function formatRupees(value: number) {
  return rupees.format(value);
}
