"use client";

import {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { CloudOff, CloudUpload, TriangleAlert } from "lucide-react";
import { Modal } from "@/features/preschool/ui";
import { androidApp } from "@/services/android-app";
import { api } from "@/services/api-client";
import type { Session } from "@/services/auth-model";
import {
  discardChange,
  isUnreachable,
  onOutbox,
  outboxInitial,
  outboxState,
  retryChange,
  savedOfflineEvent,
  viewAge,
} from "@/services/offline-outbox";
import type { Change, RowChange } from "@/services/offline-rules";
import type { DemoRole } from "@/types/demo";
import { useApiSession } from "./api-session-ui";
import { navItems, roleHref } from "./navigation";
import { offlineText } from "./toast";

/**
 * Pages with their own "Saved." line: says instead that the change is still
 * on this device when it couldn't be sent, and then when it has been.
 */
export function useOfflineNotice(setNotice: (text: string) => void) {
  const show = useEffectEvent(setNotice);
  useEffect(() => {
    let kept = false;
    const listen = () => {
      kept = true;
      show(offlineText);
    };
    window.addEventListener(savedOfflineEvent, listen);
    const stop = onOutbox(() => {
      const { changes } = outboxState();
      if (!kept || changes.some((item) => item.status !== "attention")) return;
      kept = false;
      // One that wasn't accepted is explained in the bar.
      show(changes.length ? "" : "Sent to the school.");
    });
    return () => {
      window.removeEventListener(savedOfflineEvent, listen);
      stop();
    };
  }, []);
}

/** IDs of this kind of record that haven't reached the school yet. */
export function useUnsentIds(table: string) {
  const { changes } = useSyncExternalStore(onOutbox, outboxState, outboxInitial);
  return new Set(
    changes
      .flatMap(
        (item) =>
          (item.body as { changes?: RowChange[] } | undefined)?.changes ?? [],
      )
      .filter((row) => row.table === table)
      .map((row) => String(row.record?.id)),
  );
}

const stamp = (value: number | string) =>
  new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const counted = (count: number) =>
  count === 1 ? "1 change" : count + " changes";

/* ---------- Getting ready while there is internet ---------- */

/** What each module reads, loaded early so it can be read offline later. */
const moduleRecords: [path: string, modules: string[]][] = [
  ["/school/learning", ["courses", "online-tests", "results"]],
  ["/school/leave", ["leave"]],
  ["/school/fees", ["fees"]],
  ["/school/doubts", ["doubt-board"]],
  ["/school/diary", ["daily-diary"]],
  ["/school/health", ["health"]],
  ["/school/emergency", ["emergency"]],
  ["/school/pickup", ["pickup"]],
  ["/school/transport", ["transport"]],
];
const freshMs = 30 * 60_000;

function recordsFor(session: Session) {
  const { role } = session;
  if (role === "alumni") return [];
  if (role === "vendor") return ["/school/vendors"];
  if (role === "staff") return ["/school/check-in", "/school/tasks"];
  const on = new Set(session.api?.modules);
  return [
    "/school/communication",
    ...moduleRecords
      .filter(([, modules]) => modules.some((key) => on.has(key)))
      .map(([path]) => path),
    ...(role === "teacher" ? ["/school/check-in", "/school/tasks"] : []),
    ...(role === "parent" ? ["/me/children"] : []),
  ];
}

/** Loads what isn't on this device yet, one at a time, once it is quiet. */
function useRecordsReady(session: Session | null) {
  const client = !!session?.api?.client && !session.api.support;
  const account = client ? session.account : "";
  const paths = useEffectEvent(() => (session ? recordsFor(session) : []));
  useEffect(() => {
    if (!account) return;
    let live = true;
    const timer = setTimeout(async () => {
      for (const path of paths()) {
        if (!live) return;
        if ((await viewAge(path)) < freshMs) continue;
        try {
          await api(path);
        } catch (error) {
          // No access to one module says nothing about the next.
          if (isUnreachable(error)) return;
        }
      }
    }, 4_000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [account]);
}

/**
 * Keeps this role's pages on the device (public/sw.js), so they open without
 * internet. The Android app already carries them.
 */
function usePagesReady(role: DemoRole) {
  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !("serviceWorker" in navigator) ||
      androidApp()
    )
      return;
    const timer = setTimeout(() => {
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then(() => navigator.serviceWorker.ready)
        .then(({ active }) =>
          active?.postMessage({
            type: "warm",
            urls: [
              "/",
              "/login",
              ...new Set(
                navItems(role).map((entry) => roleHref(role, entry.slug)),
              ),
            ],
          }),
        )
        .catch(() => {});
    }, 2_000);
    return () => clearTimeout(timer);
  }, [role]);
}

/* ---------- What the person sees ---------- */

function Waiting({ change }: { change: Change }) {
  const [busy, setBusy] = useState(false);
  const run = (action: () => Promise<void>) => {
    setBusy(true);
    void action().finally(() => setBusy(false));
  };
  const stuck = change.status === "attention";
  return (
    <li data-stuck={stuck || undefined}>
      <div>
        <strong>{change.label}</strong>
        <small>Made {stamp(change.madeAt)}</small>
      </div>
      <span className="offline-state">
        {stuck
          ? "Not sent"
          : change.status === "sending"
            ? "Sending…"
            : "Waiting"}
      </span>
      {stuck && (
        <div className="offline-problem">
          <p>{change.problem}</p>
          {!!change.conflict?.length && (
            <ul>
              {change.conflict.slice(0, 8).map((line) => (
                <li key={line}>{line}</li>
              ))}
              {change.conflict.length > 8 && (
                <li>and {change.conflict.length - 8} more</li>
              )}
            </ul>
          )}
          <div className="offline-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={busy}
              onClick={() =>
                run(() => retryChange(change.id, !!change.conflict?.length))
              }
            >
              {change.conflict?.length ? "Use mine" : "Try again"}
            </button>
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={() => {
                if (
                  change.conflict?.length ||
                  window.confirm("Delete this change? It can't be undone.")
                )
                  run(() => discardChange(change.id));
              }}
            >
              {change.conflict?.length ? "Keep the school's" : "Delete"}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Says when the workspace is offline and what still has to reach the school. */
export function OfflineStatus({ role }: { role: DemoRole }) {
  const session = useApiSession(role);
  const state = useSyncExternalStore(onOutbox, outboxState, outboxInitial);
  const [open, setOpen] = useState(false);
  useRecordsReady(session);
  usePagesReady(role);
  const { changes, connected, shownAt } = state;
  // Everything was settled: the next offline change doesn't reopen the list.
  if (open && !changes.length) setOpen(false);
  if (!session) return null;

  const stuck = changes.filter((item) => item.status === "attention").length;
  const waiting = changes.length - stuck;
  if (connected && !changes.length) return null;
  const tone = !connected ? "offline" : stuck ? "stuck" : "sending";
  const Icon = !connected ? CloudOff : stuck ? TriangleAlert : CloudUpload;
  const parts = !connected
    ? [
        "You're offline.",
        shownAt ? "Showing records from " + stamp(shownAt) + "." : "",
        waiting
          ? counted(waiting) +
            (waiting === 1 ? " is" : " are") +
            " saved here and will be sent when you're back online."
          : "",
        stuck ? counted(stuck) + " need your attention." : "",
      ]
    : stuck
      ? [
          stuck === 1
            ? "1 change wasn't sent and needs your attention."
            : stuck + " changes weren't sent and need your attention.",
        ]
      : ["Sending " + counted(waiting) + " to the school…"];
  return (
    <>
      <div className="support-banner offline-bar" data-tone={tone}>
        <Icon size={17} aria-hidden="true" />
        <span role="status">{parts.filter(Boolean).join(" ")}</span>
        {changes.length > 0 && (
          <button
            type="button"
            className="button button-outline"
            onClick={() => setOpen(true)}
          >
            View changes
          </button>
        )}
      </div>
      <Modal
        open={open && changes.length > 0}
        title="Changes not sent yet"
        onClose={() => setOpen(false)}
      >
        <ul className="offline-list">
          {changes.map((change) => (
            <Waiting key={change.id} change={change} />
          ))}
        </ul>
      </Modal>
    </>
  );
}
