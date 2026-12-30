"use client";

import { useState } from "react";
import { useToast } from "@/features/demo/toast";
import { Empty, type Tone } from "@/features/preschool/ui";
import type { StaffStatus } from "@/services/server-staff";

/** Helpers shared by the staff pages and the check-in screens. */
export const monthLabel = (month: string) =>
  new Date(month + "-01T00:00:00Z").toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
export const dayLabel = (date: string) =>
  new Date(date + "T00:00:00Z").toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
export const statusTone: Record<StaffStatus, Tone> = {
  Present: "good",
  Late: "warn",
  "Half day": "warn",
  Absent: "danger",
  "On leave": "info",
};

const loading = (
  <div className="pk-loading" aria-busy="true">
    <span />
    <span />
    <span />
  </div>
);

/** Runs a command and shows its outcome. `saves` is false on sample data. */
export function useAct(saves: boolean) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (!saves) {
      toast.show(
        "This is sample data. Sign in to a client school to save staff records.",
        "error",
      );
      return false;
    }
    setBusy(true);
    try {
      await work();
      toast.show(success);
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

/** Shows the error, the loading state, or the page with its view. */
export function Gate<T>({
  view,
  error,
  children,
}: {
  view: T | undefined;
  error?: string;
  children: (view: T) => React.ReactNode;
}) {
  if (error) return <Empty>{error}</Empty>;
  if (!view) return loading;
  return <>{children(view)}</>;
}
