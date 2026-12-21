"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api, ApiError, apiStream, onProfileChange } from "./api-client";
import { createServerStore } from "./care/server-store";
import {
  onRefreshViews,
  QueuedChange,
  readView,
  saveView,
} from "./offline-outbox";

/**
 * Vendors (books, uniforms, stationery…) for a client school, from the
 * server (apps/api/src/modules/vendors): the companies, their orders and
 * the chat with the school office. The School Admin and the vendor read the
 * same routes; the server decides which side the caller is on.
 */
export const orderStatuses = [
  "Placed",
  "Accepted",
  "Packed",
  "Dispatched",
  "Out for delivery",
  "Delivered",
  "Received",
  "Declined",
  "Cancelled",
  "Refunded",
] as const;
export type OrderStatus = (typeof orderStatuses)[number];

export type Vendor = {
  id: string;
  company: string;
  category: string;
  /** The contact person, who signs in. */
  name: string;
  email: string;
  phone: string;
  address: string;
  gstin: string;
  active: boolean;
  account: "active" | "invited" | "confirming" | "not-invited";
  openOrders: number;
  unread: number;
  lastMessage: string;
  lastMessageMine: boolean;
  lastMessageAt: string;
};

export type VendorOrder = {
  id: string;
  number: string;
  vendor: string;
  company: string;
  title: string;
  category: string;
  forClass: string;
  expectedOn: string;
  late: boolean;
  status: OrderStatus;
  statusAt: string;
  closed: boolean;
  total: number;
  unseen: boolean;
  createdAt: string;
};

export type VendorOrderDetail = VendorOrder & {
  notes: string;
  createdBy: string;
  items: {
    id: string;
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
  }[];
  events: {
    id: string;
    status: OrderStatus;
    note: string;
    byVendor: boolean;
    by: string;
    at: string;
  }[];
  next: OrderStatus[];
};

export type VendorsView = {
  side: "school" | "vendor";
  canManage: boolean;
  canMessage: boolean;
  today: string;
  categories: string[];
  statuses: readonly OrderStatus[];
  /** Every vendor (the school's side only). */
  vendors: Vendor[];
  /** The vendor's own details (the vendor's side only). */
  me: Vendor | null;
  orders: VendorOrder[];
};

export type VendorAlerts = {
  messages: {
    vendor: string;
    company: string;
    unread: number;
    text: string;
    at: string;
  }[];
  orders: {
    id: string;
    number: string;
    title: string;
    company: string;
    status: OrderStatus;
    at: string;
  }[];
};

export type ChatMessage = {
  id: string;
  seq: number;
  vendor: string;
  fromVendor: boolean;
  sender: string;
  body: string;
  order: { id: string; number: string; title: string } | null;
  createdAt: string;
  readAt: string;
  /** Written offline, not sent yet. */
  waiting?: boolean;
};

export type VendorInput = {
  id?: string;
  company: string;
  category: string;
  name: string;
  email: string;
  phone?: string;
  address?: string;
  gstin?: string;
  active: boolean;
};

export type OrderInput = {
  vendor: string;
  title: string;
  category?: string;
  forClass?: string;
  notes?: string;
  expectedOn?: string;
  items: {
    name: string;
    quantity: number;
    unit?: string;
    unitPrice?: number;
  }[];
};

const path = "/school/vendors";
const view = createServerStore<VendorsView>(path);
const alerts = createServerStore<VendorAlerts>(path + "/alerts");

export const useServerVendors = view.useView;
export const useServerVendorAlerts = alerts.useView;

/** One load at a time; a burst of updates ends with one more load. */
function coalesced(load: () => Promise<void>) {
  let running = false;
  let again = false;
  return async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        await load();
      } while (again);
    } finally {
      running = false;
    }
  };
}
const reloadView = coalesced(() => view.load("", true));
const reloadAlerts = coalesced(() => alerts.load("", true));

/** Refreshes what is on screen: the badges, and the lists once opened. */
function refresh() {
  void reloadAlerts();
  if (view.peek()) void reloadView();
}

export const vendorsServer = {
  save: (input: VendorInput) => view.run("/members", "PUT", input),
  place: (input: OrderInput) => view.run("/orders", "POST", input),
  order: (id: string) => api<VendorOrderDetail>(path + "/orders/" + id),
  move: (id: string, status: OrderStatus, note?: string) =>
    api<VendorOrderDetail>(path + "/orders/" + id + "/status", {
      method: "POST",
      body: { status, note },
    }).then(
      (order) => {
        refresh();
        return order;
      },
      async (error: unknown) => {
        const order =
          error instanceof QueuedChange
            ? await readView<VendorOrderDetail>(path + "/orders/" + id)
            : null;
        if (!order) throw error;
        // The next step waits until the server has confirmed this one.
        const next = { ...order, status, next: [] };
        await saveView(path + "/orders/" + id, next);
        return next;
      },
    ),
  seen: (id: string) =>
    api(path + "/orders/" + id + "/seen", { method: "POST" }).then(refresh),
  messages: (vendor: string, before?: number) =>
    api<{ more: boolean; messages: ChatMessage[] }>(
      path + "/threads/" + vendor + (before ? "?before=" + before : ""),
    ),
  send: (vendor: string, body: string, order?: string) =>
    api<ChatMessage>(path + "/threads/" + vendor, {
      method: "POST",
      body: { body, order },
    }).catch(async (error: unknown) => {
      if (!(error instanceof QueuedChange)) throw error;
      const thread = path + "/threads/" + vendor;
      const page = await readView<{ more: boolean; messages: ChatMessage[] }>(
        thread,
      );
      const messages = page?.messages ?? [];
      const message: ChatMessage = {
        id: "offline-" + crypto.randomUUID(),
        seq: (messages.at(-1)?.seq ?? 0) + 0.001,
        vendor,
        fromVendor: view.peek()?.side === "vendor",
        sender: "You",
        body,
        order: null,
        createdAt: new Date().toISOString(),
        readAt: "",
        waiting: true,
      };
      await saveView(thread, {
        more: page?.more ?? false,
        messages: [...messages, message],
      });
      return message;
    }),
  read: (vendor: string) =>
    api(path + "/threads/" + vendor + "/read", { method: "POST" }).then(
      refresh,
    ),
};

/* ---------- Live updates ---------- */

export type LiveEvent =
  /** The connection opened (again): anything may have changed meanwhile. */
  | { type: "ready" }
  | { type: "message"; vendor: string; message: ChatMessage }
  | { type: "read"; vendor: string; byVendor: boolean; at: string }
  | { type: "order"; vendor: string; order: string }
  | { type: "vendor"; vendor: string };

const hearers = new Set<(event: LiveEvent) => void>();
const stateListeners = new Set<() => void>();
let connected = false;
const setConnected = (next: boolean) => {
  if (next === connected) return;
  connected = next;
  stateListeners.forEach((listener) => listener());
};
onProfileChange(() => setConnected(false));

/** Whether updates arrive live right now. */
export const useVendorConnected = () =>
  useSyncExternalStore(
    (listener) => {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    () => connected,
    () => false,
  );

/** Hears every live event while the component is mounted. */
export function onVendorEvent(listener: (event: LiveEvent) => void) {
  hearers.add(listener);
  return () => {
    hearers.delete(listener);
  };
}

function announce(event: LiveEvent) {
  refresh();
  hearers.forEach((listener) => listener(event));
}

// Messages and orders sent from this device's waiting list are now real.
onRefreshViews(() => announce({ type: "ready" }));

/**
 * Keeps one live connection open while `account` is set and the tab is
 * visible (a hidden tab catches up when it is shown again). The server ends
 * each stream after a few minutes to check the sign-in; a lost connection is
 * retried, waiting a little longer each time.
 */
export function useVendorLive(account: string | null) {
  useEffect(() => {
    if (!account) return;
    let stop: AbortController | null = null;
    async function connect(signal: AbortSignal) {
      let wait = 1_000;
      while (!signal.aborted) {
        try {
          await apiStream(
            path + "/stream",
            (name, data) => {
              if (signal.aborted) return;
              if (name === "ready") {
                wait = 1_000;
                setConnected(true);
                announce({ type: "ready" });
              } else if (name === "update")
                announce(JSON.parse(data) as LiveEvent);
            },
            signal,
          );
        } catch (error) {
          // Refused (signed out, no access): nothing to wait for.
          if (
            error instanceof ApiError &&
            error.status >= 400 &&
            error.status < 500 &&
            error.status !== 429
          ) {
            setConnected(false);
            return;
          }
        }
        if (signal.aborted) return;
        setConnected(false);
        await new Promise((done) => setTimeout(done, wait));
        wait = Math.min(wait * 2, 30_000);
      }
    }
    const follow = () => {
      if (document.visibilityState === "visible") {
        if (stop) return;
        stop = new AbortController();
        void connect(stop.signal);
      } else {
        stop?.abort();
        stop = null;
        setConnected(false);
      }
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      stop?.abort();
      setConnected(false);
    };
  }, [account]);
}
