"use client";

import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Card, Empty } from "@/features/preschool/ui";
import type { MarkInput } from "@/services/server-check-in";
import { staffStatuses, type StaffMark } from "@/services/server-staff";
import { dayLabel } from "./staff-shared";

type Draft = Omit<MarkInput, "member">;
const present: Draft = {
  status: "Present",
  checkIn: "",
  checkOut: "",
  note: "",
};

/** The office's attendance sheet for one day: support staff or teachers. */
export function MarkCard({
  title,
  icon,
  subtitle,
  empty,
  people,
  marks,
  date,
  today,
  canManage,
  busy,
  onDate,
  onSave,
}: {
  title: string;
  icon: LucideIcon;
  subtitle: string;
  empty: string;
  /** `detail` sits under the name: job, leave, check-in photos. */
  people: { id: string; name: string; detail?: ReactNode }[];
  marks: StaffMark[];
  date: string;
  today: string;
  canManage: boolean;
  busy: boolean;
  onDate: (date: string) => void;
  /** Resolves true when saved. */
  onSave: (marks: MarkInput[]) => Promise<boolean>;
}) {
  const [edits, setEdits] = useState<{
    date: string;
    marks: Record<string, Draft>;
  }>({ date: "", marks: {} });
  const saved = Object.fromEntries(marks.map((mark) => [mark.member, mark]));
  const changes = edits.date === date ? edits.marks : {};
  const draftOf = (id: string): Draft | undefined => changes[id] ?? saved[id];
  const change = (id: string, next: Partial<Draft>) =>
    setEdits({
      date,
      marks: { ...changes, [id]: { ...(draftOf(id) ?? present), ...next } },
    });
  const unsaved = Object.keys(changes).length;
  const unmarked = people.filter((item) => !draftOf(item.id));
  const save = () =>
    void onSave(
      Object.entries(changes).map(
        ([member, { status, checkIn, checkOut, note }]) => ({
          member,
          status,
          checkIn,
          checkOut,
          note,
        }),
      ),
    ).then((ok) => ok && setEdits({ date: "", marks: {} }));
  return (
    <Card
      title={title + " · " + dayLabel(date)}
      icon={icon}
      subtitle={subtitle}
      actions={
        <div className="pk-toolbar">
          <input
            type="date"
            aria-label={title + ": day"}
            value={date}
            max={today}
            onChange={(e) => e.target.value && onDate(e.target.value)}
          />
          {canManage && unmarked.length > 0 && (
            <button
              type="button"
              className="button button-outline"
              onClick={() =>
                setEdits({
                  date,
                  marks: {
                    ...changes,
                    ...Object.fromEntries(
                      unmarked.map((item) => [item.id, present]),
                    ),
                  },
                })
              }
            >
              Mark the rest present
            </button>
          )}
          {canManage && (
            <button
              type="button"
              className="button button-primary"
              disabled={busy || !unsaved}
              onClick={save}
            >
              Save{unsaved ? " (" + unsaved + ")" : ""}
            </button>
          )}
        </div>
      }
    >
      {people.length ? (
        <div className="table-scroll">
          <table className="pk-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>In</th>
                <th>Out</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => {
                const mark = draftOf(person.id);
                const away =
                  mark?.status === "Absent" || mark?.status === "On leave";
                const time = (key: "checkIn" | "checkOut", label: string) => (
                  <input
                    type="time"
                    aria-label={label + " for " + person.name}
                    value={mark?.[key] ?? ""}
                    disabled={!canManage || away}
                    onChange={(e) =>
                      change(person.id, { [key]: e.target.value })
                    }
                  />
                );
                return (
                  <tr key={person.id}>
                    <td>
                      <strong>{person.name}</strong>
                      {person.detail}
                    </td>
                    <td>
                      <div
                        className="pk-segment"
                        role="group"
                        aria-label={"Status for " + person.name}
                      >
                        {staffStatuses.map((status) => (
                          <button
                            key={status}
                            type="button"
                            aria-pressed={mark?.status === status}
                            disabled={!canManage}
                            onClick={() => change(person.id, { status })}
                          >
                            {status}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td>{time("checkIn", "Check-in")}</td>
                    <td>{time("checkOut", "Check-out")}</td>
                    <td>
                      <input
                        aria-label={"Note for " + person.name}
                        value={mark?.note ?? ""}
                        maxLength={200}
                        disabled={!canManage}
                        onChange={(e) =>
                          change(person.id, { note: e.target.value })
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>{empty}</Empty>
      )}
    </Card>
  );
}
