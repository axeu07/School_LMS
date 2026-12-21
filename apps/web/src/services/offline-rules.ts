/**
 * What works offline, and how (pure functions; services/offline-outbox.ts
 * does the storing and sending). For client schools only: a demo school's
 * records already live on the device.
 */

/** Records kept on the device after they load, to read offline. */
const readable: readonly RegExp[] = [
  /^\/me\/children$/,
  /^\/school\/(branding|academics|learning|leave|communication|doubts|fees)$/,
  /^\/school\/(diary|health|emergency|pickup|transport|staff|tasks|check-in)(\?[^/]*)?$/,
  /^\/school\/vendors(\/alerts|\/orders\/[^/?]+|\/threads\/[^/?]+)?$/,
];
export const isReadable = (path: string) =>
  readable.some((pattern) => pattern.test(path));

/** Changes that may wait on the device (as the API's offline-routes.ts). */
const savable: readonly (readonly [string, RegExp])[] = [
  ["POST", /^\/school\/attendance$/],
  ["POST", /^\/school\/academics\/changes$/],
  ["POST", /^\/school\/assignments\/changes$/],
  ["POST", /^\/school\/learning\/changes$/],
  ["POST", /^\/school\/leave\/changes$/],
  ["POST", /^\/school\/communication\/changes$/],
  ["POST", /^\/school\/doubts\/changes$/],
  ["POST", /^\/school\/fees\/changes$/],
  ["PUT", /^\/school\/diary$/],
  ["POST", /^\/school\/diary\/send$/],
  ["POST", /^\/school\/diary\/[^/]+\/(read|reply)$/],
  ["POST", /^\/school\/health\/incidents$/],
  ["POST", /^\/school\/health\/incidents\/[^/]+\/acknowledge$/],
  ["POST", /^\/school\/pickup\/gate\/check-in$/],
  ["POST", /^\/school\/transport\/trips$/],
  ["POST", /^\/school\/tasks\/[^/]+\/status$/],
  ["POST", /^\/school\/check-in$/],
  ["POST", /^\/school\/vendors\/orders$/],
  ["POST", /^\/school\/vendors\/orders\/[^/]+\/status$/],
  ["POST", /^\/school\/vendors\/threads\/[^/]+$/],
];
const pathOnly = (path: string) => path.split("?")[0];

export type Row = Record<string, unknown>;
/** One changed record in a ".../changes" request. */
export type RowChange = {
  table?: string;
  record?: Row;
  remove?: string;
  removed?: boolean;
};
const changesOf = (body: unknown) =>
  (body as { changes?: RowChange[] } | undefined)?.changes;

/**
 * Whether a change may wait on the device. In a request that can carry many
 * kinds of record, only some may: a notice yes, a new teacher no; exam marks
 * yes, an online test no; a cash payment yes, a refund no.
 */
export function isSavable(method: string, path: string, body: unknown) {
  const route = pathOnly(path);
  if (!savable.some(([verb, rule]) => verb === method && rule.test(route)))
    return false;
  const changes = changesOf(body);
  if (!changes) return true;
  if (route === "/school/academics/changes")
    return changes.every((item) => item.table === "announcements");
  if (route === "/school/learning/changes")
    return changes.every((item) =>
      ["chapters", "topics", "materials", "marks"].includes(item.table ?? ""),
    );
  if (route === "/school/fees/changes")
    return changes.every(
      (item) =>
        item.table === "payments" &&
        !item.record?.refundedOn &&
        item.record?.method !== "Online",
    );
  return true;
}

/* ---------- Records inside a request ---------- */

/** What identifies a record: its ID, or what it is about. */
export function rowKey(change: RowChange) {
  const row = change.record ?? {};
  const id =
    change.remove ??
    (change.table === "submissions"
      ? row.assignment + "|" + row.student
      : change.table === "marks"
        ? row.exam + "|" + row.student + "|" + row.subject
        : row.id);
  return (change.table ?? "") + ":" + String(id);
}

/** A record in a loaded document (the doubt board is a plain list). */
export function findRow(doc: unknown, change: RowChange): Row | null {
  const rows = (
    Array.isArray(doc)
      ? doc
      : (doc as Record<string, unknown> | null)?.[change.table ?? ""]
  ) as Row[] | undefined;
  if (!Array.isArray(rows)) return null;
  const key = rowKey(change);
  return (
    rows.find((record) => rowKey({ table: change.table, record }) === key) ??
    null
  );
}

const replaceable = (item: Change) =>
  item.status === "waiting" && !item.attempted;
const withdrawn = (row: Row | undefined) =>
  !!row &&
  (row.status === "Cancelled" || row.status === "Declined" || !!row.deletedAt);

/** A change waiting on this device. */
export type Change = {
  /** Sent with it, so the server saves it once. */
  id: string;
  /** The profile that made it. */
  owner: string;
  /** Changes are sent in this order. */
  order: number;
  method: string;
  path: string;
  body?: unknown;
  /** When it was made (ISO). */
  madeAt: string;
  label: string;
  /** Read marks: not listed, and dropped if refused. */
  quiet: boolean;
  /** The records before the change, by rowKey (or "marks", "diary"). */
  base: Record<string, Row | null>;
  /** "sending" while its request runs: later changes leave it alone. */
  status: "waiting" | "sending" | "attention";
  /** Why it needs attention. */
  problem?: string;
  /** Someone else changed the same record meanwhile. */
  conflict?: string[];
  /** The person chose their own version. */
  force?: boolean;
  /**
   * It may have reached the server without an answer. Later changes to the
   * same record then follow it instead of replacing it.
   */
  attempted?: boolean;
  tries: number;
};

/**
 * Adds a change to the ones waiting. A second change to a record that was
 * never sent replaces the first, so the server gets the final version
 * once; a record made and then withdrawn offline is never sent.
 */
export function addChange(waiting: Change[], next: Change): Change[] {
  const rows = changesOf(next.body);
  if (next.path === "/school/attendance" || next.path === "/school/diary") {
    const about = (body: unknown) => {
      const value = body as Row;
      return [value.section ?? value.student, value.date].join("|");
    };
    const old = waiting.find(
      (item) =>
        item.path === next.path &&
        replaceable(item) &&
        about(item.body) === about(next.body),
    );
    if (!old) return [...waiting, next];
    return waiting.map((item) =>
      item === old
        ? {
            ...next,
            order: old.order,
            base: old.base,
            // A diary already sent offline stays sent.
            body:
              (old.body as Row).send === true
                ? { ...(next.body as Row), send: true }
                : next.body,
          }
        : item,
    );
  }
  if (!rows) return [...waiting, next];

  let list = waiting;
  const fresh: RowChange[] = [];
  for (const row of rows) {
    const key = rowKey(row);
    const holder = list.find(
      (item) =>
        item.path === next.path &&
        replaceable(item) &&
        changesOf(item.body)?.some((entry) => rowKey(entry) === key),
    );
    if (!holder) {
      fresh.push(row);
      continue;
    }
    const isNew = !holder.base[key];
    const drop = isNew && (!row.record || withdrawn(row.record));
    const changes = changesOf(holder.body)!.flatMap((entry) =>
      rowKey(entry) !== key ? [entry] : drop ? [] : [row],
    );
    list = changes.length
      ? list.map((item) =>
          item === holder
            ? {
                ...item,
                // New content, so never matched to an earlier attempt.
                id: next.id,
                madeAt: next.madeAt,
                quiet: item.quiet && next.quiet,
                label: item.quiet ? next.label : item.label,
                body: { ...(item.body as Row), changes },
              }
            : item,
        )
      : list.filter((item) => item !== holder);
  }
  if (!fresh.length) return list;
  return [
    ...list,
    {
      ...next,
      // Two entries never share an ID.
      id: list.some((item) => item.id === next.id)
        ? crypto.randomUUID()
        : next.id,
      body: { ...(next.body as Row), changes: fresh },
    },
  ];
}

/**
 * Leaves out records that say nothing new: a conversation row changes with
 * every message, and sending its old status later could reopen a
 * conversation someone has closed.
 */
export function withoutNoise(path: string, body: unknown, before: unknown) {
  const changes = changesOf(body);
  if (!changes || path !== "/school/communication/changes") return body;
  const kept = changes.filter((change) => {
    if (change.table !== "conversations") return true;
    const old = findRow(before, change);
    return !old || old.status !== change.record?.status;
  });
  return kept.length === changes.length
    ? body
    : { ...(body as Row), changes: kept };
}

/* ---------- Words ---------- */

const dayOf = (value: unknown) => {
  const date = new Date(String(value) + "T12:00:00");
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};
const named = (label: string, value: unknown) =>
  label + (value ? ": " + String(value).slice(0, 60) : "");

function rowLabel(path: string, change: RowChange): string {
  const row = change.record ?? {};
  switch (change.table) {
    case "announcements":
      return named("Notice", row.title);
    case "assignments":
      return named("Homework", row.title);
    case "submissions":
      return row.status === "Graded" || row.status === "Revision required"
        ? "Homework review"
        : "Homework answer";
    case "chapters":
    case "topics":
    case "materials":
      return named("Lesson content", row.title);
    case "marks":
      return "Exam marks";
    case "requests":
      return "Leave request";
    case "events":
      return named("Calendar event", row.title);
    case "ptmSlots":
    case "ptmBookings":
      return "Parent-teacher meeting";
    case "conversations":
    case "messages":
      return "Message";
    case "payments":
      return "Fee payment: ₹" + Number(row.amount).toLocaleString("en-IN");
  }
  return path.includes("/doubts/") ? "Doubt board" : "Change";
}

export function labelOf(path: string, body: unknown): string {
  const route = pathOnly(path);
  const value = (body ?? {}) as Row;
  const first = changesOf(body)?.[0];
  if (first) return rowLabel(route, first);
  if (route === "/school/attendance") return "Attendance, " + dayOf(value.date);
  if (route === "/school/diary") return "Daily diary, " + dayOf(value.date);
  if (route.startsWith("/school/diary")) return "Daily diary";
  if (route.endsWith("/acknowledge")) return "Incident report read";
  if (route === "/school/health/incidents") return "Incident report";
  if (route.includes("/gate/")) return "Gate check-in";
  if (route.endsWith("/trips")) return named("School bus", value.kind);
  if (route.startsWith("/school/tasks"))
    return named("Task update", value.status);
  if (route === "/school/check-in") return "Your check-" + value.action;
  if (route === "/school/vendors/orders")
    return named("Vendor order", value.title);
  if (route.startsWith("/school/vendors/orders"))
    return named("Vendor order", value.status);
  if (route.startsWith("/school/vendors")) return "Vendor message";
  return "Change";
}

const readMark = (path: string, change: RowChange, before: unknown) => {
  if (change.table === "notifications") return true;
  if (change.table !== "messages") return false;
  const old = findRow(before, change);
  return !!old && old.messageBody === change.record?.messageBody;
};
export function isQuiet(path: string, body: unknown, before: unknown) {
  if (/^\/school\/diary\/[^/]+\/read$/.test(path)) return true;
  const changes = changesOf(body);
  return (
    !!changes?.length &&
    changes.every((change) => readMark(path, change, before))
  );
}

/* ---------- Two people changed the same record ---------- */

/** What to read before sending, or null when the latest change simply wins. */
export function checkPath(change: Change): string | null {
  if (change.force) return null;
  if (change.path === "/school/attendance") return "/school/academics";
  if (change.path === "/school/diary")
    return "/school/diary?date=" + (change.body as Row).date;
  const tables = changesOf(change.body)?.map((row) => row.table) ?? [];
  if (tables.includes("marks")) return "/school/learning";
  if (tables.includes("submissions")) return "/school/academics";
  return null;
}

const show = (value: unknown) =>
  value === null ? "Absent" : value === undefined ? "blank" : String(value);

export const diaryContent = (row: Row | null | undefined) =>
  row
    ? JSON.stringify([
        row.meals && Object.entries(row.meals as Row).sort(),
        row.napStart ?? "",
        row.napEnd ?? "",
        row.mood,
        row.potty,
        row.diaper,
        [...((row.activities as string[]) ?? [])].sort(),
        String(row.note ?? "").trim(),
      ])
    : "";

/**
 * What someone else changed since this device last saw it, one line each;
 * empty when nothing clashes. `doc` is the school's current version.
 */
export function conflictsWith(
  change: Change,
  doc: unknown,
  nameOf: (student: string) => string,
): string[] {
  const lines: string[] = [];
  if (change.path === "/school/attendance") {
    const { section, date, marks } = change.body as {
      section: string;
      date: string;
      marks: Record<string, string>;
    };
    const saved = (
      (doc as { attendance?: Row[] }).attendance?.find(
        (row) => row.section === section && row.date === date,
      ) as { marks?: Record<string, string> } | undefined
    )?.marks;
    const base = (change.base.marks ?? {}) as Record<string, string>;
    for (const [student, mine] of Object.entries(marks)) {
      const now = saved?.[student];
      if (now && now !== base[student] && now !== mine)
        lines.push(
          nameOf(student) + ": you marked " + mine + ", the school has " + now,
        );
    }
    return lines;
  }
  if (change.path === "/school/diary") {
    const body = change.body as Row;
    const now = (doc as { diaries?: Row[] }).diaries?.find(
      (row) => row.student === body.student,
    );
    const theirs = diaryContent(now);
    if (
      now &&
      theirs !== diaryContent(change.base.diary) &&
      theirs !== diaryContent(body)
    )
      lines.push(
        nameOf(String(body.student)) +
          ": " +
          (now.author ? String(now.author) : "someone else") +
          " also wrote this day's diary",
      );
    return lines;
  }
  for (const row of changesOf(change.body) ?? []) {
    const old = change.base[rowKey(row)];
    const now = findRow(doc, row);
    const mine = row.record ?? {};
    if (row.table === "marks") {
      if (now && now.marks !== old?.marks && now.marks !== mine.marks)
        lines.push(
          nameOf(String(mine.student)) +
            ": you entered " +
            show(mine.marks) +
            ", the school has " +
            show(now.marks),
        );
    } else if (row.table === "submissions" && old && now) {
      if (now.text !== old.text)
        lines.push(
          nameOf(String(mine.student)) +
            " changed the answer after you last saw it",
        );
    }
  }
  return lines;
}

/* ---------- Showing saved records later ---------- */

/** "2026-12-21" and "08:45" on this device, or in the school's time zone. */
export function deviceClock(now: Date, timeZone?: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      ...(timeZone ? { timeZone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return {
    today: parts.year + "-" + parts.month + "-" + parts.day,
    time: parts.hour + ":" + parts.minute,
  };
}

/**
 * Records saved yesterday must not show yesterday as today: moves the
 * view's own "today" and "time" on, and closes the day it was about.
 */
export function withToday<T>(doc: T, now: Date): T {
  const view = doc as Row;
  if (!view || typeof view !== "object" || typeof view.today !== "string")
    return doc;
  const { today, time } = deviceClock(
    now,
    typeof view.timeZone === "string" ? view.timeZone : undefined,
  );
  const next: Row = { ...view, today };
  if (typeof view.time === "string") next.time = time;
  if (today !== view.today && "todayMark" in view) next.todayMark = null;
  return next as T;
}
