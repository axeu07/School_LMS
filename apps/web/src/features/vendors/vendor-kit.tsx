"use client";

import { useState, type ReactNode } from "react";
import { useDemo } from "@/features/demo/demo-context";
import { useIsClientSchool } from "@/features/demo/school-modules";
import { useToast } from "@/features/demo/toast";
import { Empty, Note, type Tone } from "@/features/preschool/ui";
import {
  useServerVendors,
  type OrderStatus,
  type VendorsView,
} from "@/services/server-vendors";
import { sampleVendorsView } from "./vendors-demo";

/* Shared by the vendor pages: the records, saving, and labels. */

export const rupees = (value: number) => "₹" + value.toLocaleString("en-IN");
export const dateLabel = (date: string) =>
  date
    ? new Date(date + "T00:00:00Z").toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      })
    : "—";
/** "12 Dec, 4:05 pm" in the reader's own time. */
export const timeLabel = (stamp: string) =>
  new Date(stamp).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export const statusTone: Record<OrderStatus, Tone> = {
  Placed: "info",
  Accepted: "accent",
  Packed: "accent",
  Dispatched: "accent",
  "Out for delivery": "warn",
  Delivered: "good",
  Received: "good",
  Declined: "danger",
  Cancelled: "danger",
  Refunded: "muted",
};

/** The server's view for a client school, or the demo sample. */
export function useVendors() {
  const client = useIsClientSchool();
  const { role } = useDemo();
  const server = useServerVendors(client);
  return {
    client,
    view: client ? server.view : sampleVendorsView(role),
    error: client ? server.error : undefined,
  };
}

/** Runs a change and shows its outcome; resolves to false if it failed. */
export function useAct(client: boolean) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (!client) {
      toast.show(
        "This is sample data. Sign in to a client school to save vendor records.",
        "error",
      );
      return false;
    }
    setBusy(true);
    try {
      await work();
      if (success) toast.show(success);
      return true;
    } catch (failure) {
      toast.show((failure as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { toast, busy, act };
}
export type Act = ReturnType<typeof useAct>["act"];

export function SampleNote({ client }: { client: boolean }) {
  if (client) return null;
  return (
    <Note>
      Sample data. For a client school, vendors, orders and messages are saved
      on the LessonBox server and update live.
    </Note>
  );
}

export const loading = (
  <div className="pk-loading" aria-busy="true">
    <span />
    <span />
    <span />
  </div>
);

export function Gate({
  view,
  error,
  children,
}: {
  view: VendorsView | undefined;
  error?: string;
  children: (view: VendorsView) => ReactNode;
}) {
  if (error) return <Empty>{error}</Empty>;
  if (!view) return loading;
  return <>{children(view)}</>;
}
