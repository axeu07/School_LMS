"use client";

import type { FeeSchool } from "./fee-model";
import {
  api,
  ApiError,
  onProfileChange,
  profileEpoch,
  StaleResponseError,
} from "./api-client";
import { onRefreshViews, QueuedChange } from "./offline-outbox";
import { syncErrorEvent } from "./server-academics";

/**
 * A client school's fee records live on the server. The fee pages keep
 * using the LMS model functions (same rules, same messages); each change is
 * sent as the records it touched, and the server runs the same command
 * again for the signed-in profile with the school's date. Online payments
 * go through Razorpay Checkout with the school's own keys. What each
 * profile sees differs, so a profile switch drops the records.
 */
type Listener = () => void;
const listeners = new Set<Listener>();
let current: { slug: string; epoch: number; doc: FeeSchool } | null = null;
let loading: string | null = null;

const empty = (): FeeSchool => ({
  structure: [],
  invoices: [],
  payments: [],
  reminders: [],
  gateway: { provider: "razorpay", enabled: false, mode: "test", keyId: "" },
  counters: { invoice: 0, receipt: 0 },
});

onProfileChange(() => {
  current = null;
  loading = null;
  emit();
});

const isCurrent = (slug: string, epoch: number) =>
  current?.slug === slug && current.epoch === epoch && epoch === profileEpoch();

function emit() {
  listeners.forEach((listener) => listener());
}

const messageOf = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : fallback;
const announce = (error: unknown, fallback: string) =>
  window.dispatchEvent(
    new CustomEvent(syncErrorEvent, { detail: messageOf(error, fallback) }),
  );

function replace(slug: string, epoch: number, doc: FeeSchool) {
  if (isCurrent(slug, epoch) || (current === null && epoch === profileEpoch()))
    current = { slug, epoch, doc };
}

export function subscribeServerFees(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The loaded records, or undefined until loaded (loading starts here). */
export function serverFees(slug: string) {
  if (current && isCurrent(slug, current.epoch)) return current.doc;
  void loadServerFees(slug);
  return undefined;
}

export async function loadServerFees(slug: string, force = false) {
  const epoch = profileEpoch();
  const key = slug + "#" + epoch;
  if (loading === key && !force) return;
  loading = key;
  try {
    const doc = await api<FeeSchool>("/school/fees");
    if (epoch === profileEpoch()) current = { slug, epoch, doc };
  } catch (error) {
    if (error instanceof StaleResponseError || epoch !== profileEpoch()) return;
    // Fees switched off, or no fee access: an empty, working slot.
    current = { slug, epoch, doc: empty() };
    if (!(error instanceof ApiError && error.status === 403))
      announce(error, "Fee records couldn't load.");
  } finally {
    if (loading === key) loading = null;
    emit();
  }
}

// Back online, or changes were sent: load the school's version again.
onRefreshViews(() => {
  if (current && isCurrent(current.slug, current.epoch))
    void loadServerFees(current.slug, true);
});

type Change = {
  table: "structure" | "invoices" | "payments" | "reminders";
  record: object;
  removed?: boolean;
};

function changesBetween(before: FeeSchool, after: FeeSchool) {
  const changes: Change[] = [];
  for (const table of [
    "structure",
    "invoices",
    "payments",
    "reminders",
  ] as const) {
    const rows = after[table] as { id: string }[];
    const old = before[table] as { id: string }[];
    for (const row of rows) {
      const was = old.find((item) => item.id === row.id);
      if (!was || JSON.stringify(was) !== JSON.stringify(row))
        changes.push({ table, record: row });
    }
    if (table === "structure")
      for (const row of old)
        if (!rows.some((item) => item.id === row.id))
          changes.push({ table, record: { id: row.id }, removed: true });
  }
  return changes;
}

/**
 * Shows the change straight away, then saves it. If the server refuses it,
 * the records go back to how they were and the reason is announced.
 */
export function saveServerFees(slug: string, next: FeeSchool) {
  const epoch = profileEpoch();
  if (!current || !isCurrent(slug, epoch)) return;
  const before = current.doc;
  const changes = changesBetween(before, next);
  if (!changes.length) return;
  current = { slug, epoch, doc: next };
  emit();
  api<FeeSchool>("/school/fees/changes", {
    method: "POST",
    body: { changes },
    offline: { before, view: { path: "/school/fees", next } },
  })
    .then((doc) => replace(slug, epoch, doc))
    .catch((error: unknown) => {
      // Kept on this device: the change stays on screen and is sent later.
      if (error instanceof QueuedChange) return;
      if (error instanceof StaleResponseError || epoch !== profileEpoch())
        return;
      if (isCurrent(slug, epoch)) current = { slug, epoch, doc: before };
      announce(error, "The change couldn't be saved.");
    })
    .finally(emit);
}

/**
 * Saves the Razorpay settings with the school's own secrets. A secret left
 * undefined keeps the saved one. Resolves with the server's message on
 * refusal, so the form can show it.
 */
export async function saveServerGateway(
  slug: string,
  input: {
    enabled: boolean;
    mode: "test" | "live";
    keyId: string;
    keySecret?: string;
    webhookSecret?: string;
  },
) {
  const epoch = profileEpoch();
  const doc = await api<FeeSchool>("/school/fees/gateway", {
    method: "PUT",
    body: input,
  });
  replace(slug, epoch, doc);
  emit();
}

type Checkout = {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
};
type RazorpayResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};
type RazorpayWindow = Window & {
  Razorpay?: new (options: object) => {
    open: () => void;
    on: (event: string, handler: (response: unknown) => void) => void;
  };
};

let checkoutScript: Promise<void> | undefined;
function loadCheckout() {
  checkoutScript ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      checkoutScript = undefined;
      reject(new Error("Razorpay Checkout couldn't load. Try again."));
    };
    document.body.appendChild(script);
  });
  return checkoutScript;
}

/**
 * A parent pays an invoice's balance: the server opens a Razorpay order for
 * it, Razorpay Checkout takes the payment, and the server verifies and
 * records it. Resolves "captured", "pending" (Razorpay confirms it shortly)
 * or "dismissed".
 */
export async function payServerInvoice(slug: string, invoice: string) {
  const epoch = profileEpoch();
  const order = await api<Checkout>("/school/fees/checkout", {
    method: "POST",
    body: { invoice },
  });
  await loadCheckout();
  const Razorpay = (window as RazorpayWindow).Razorpay;
  if (!Razorpay) throw new Error("Razorpay Checkout couldn't load. Try again.");
  const result = await new Promise<RazorpayResult | null>((resolve, reject) => {
    const checkout = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      handler: (response: RazorpayResult) => resolve(response),
      modal: { ondismiss: () => resolve(null) },
    });
    checkout.on("payment.failed", (response) =>
      reject(
        new Error(
          (response as { error?: { description?: string } }).error
            ?.description ?? "The payment didn't go through.",
        ),
      ),
    );
    checkout.open();
  });
  if (!result) return "dismissed" as const;
  const verified = await api<{
    status: "captured" | "pending";
    fees: FeeSchool;
  }>("/school/fees/checkout/verify", {
    method: "POST",
    body: {
      orderId: result.razorpay_order_id,
      paymentId: result.razorpay_payment_id,
      signature: result.razorpay_signature,
    },
  });
  replace(slug, epoch, verified.fees);
  emit();
  return verified.status;
}

export { messageOf as feeErrorMessage };
