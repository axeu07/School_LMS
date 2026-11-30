"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  inviteAccounts,
  listAccounts,
  ApiError,
  type AccountKind,
  type AccountRow,
  type Activation,
  type InviteResult,
} from "@/services/api-client";
import { toCsv } from "@/services/import-model";
import { downloadFile } from "./download";

/**
 * Account activation on the People pages of a client school (the server
 * decides who is active; nothing here is stored in the browser):
 * - teachers: an email invite to choose a password;
 * - parents and guardians: a text; they sign in with their mobile number;
 * - students: an activation code the school hands over, used once with the
 *   student number to choose a password. Codes are shown once.
 * Imported people stay pending until invited, one by one or all at once.
 */
const labels: Record<
  AccountKind,
  Record<Exclude<Activation["state"], "active">, string>
> = {
  teacher: {
    confirming: "Awaiting their acceptance",
    invited: "Invited",
    pending: "Pending activation",
    unreachable: "No email address",
    closed: "",
  },
  staff: {
    confirming: "Awaiting their acceptance",
    invited: "Invited",
    pending: "Pending activation",
    unreachable: "No email address",
    closed: "",
  },
  parent: {
    confirming: "Awaiting their acceptance",
    invited: "Invited",
    pending: "Pending activation",
    unreachable: "No mobile number",
    closed: "No linked children",
  },
  student: {
    confirming: "Awaiting their acceptance",
    invited: "Code issued",
    pending: "Pending activation",
    unreachable: "",
    closed: "",
  },
};

export function usePeopleAccounts(
  enabled: boolean,
  kind: AccountKind | undefined,
  /** Changes whenever the records change, so statuses are reloaded. */
  version: unknown,
) {
  const [rows, setRows] = useState<Map<string, AccountRow>>(new Map());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [codes, setCodes] = useState<InviteResult["codes"]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = enabled && !!kind;

  const load = useCallback(() => {
    if (!active) return;
    listAccounts()
      .then(({ people }) => setRows(new Map(people.map((row) => [row.id, row]))))
      .catch(() => undefined);
  }, [active]);
  useEffect(load, [load, version]);

  const activation = (id: string) =>
    kind ? rows.get(id)?.[kind] : undefined;
  const canInvite = (id: string) => {
    const state = activation(id)?.state;
    return state === "pending" || state === "invited" || state === "confirming";
  };
  const pending = (ids: string[]) =>
    ids.filter((id) => activation(id)?.state === "pending");

  async function invite(ids: string[]) {
    if (!kind || !ids.length) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await inviteAccounts(kind, ids);
      if (result.codes.length) {
        setCodes(result.codes);
        dialog.current?.showModal();
      }
      const what =
        kind === "student"
          ? result.sent === 1
            ? "Activation code issued."
            : result.sent + " activation codes issued."
          : result.sent === 1
            ? "Invitation sent."
            : result.sent + " invitations sent.";
      setMessage(
        what +
          (result.skipped.length
            ? " " +
              result.skipped.length +
              " skipped (" +
              [...new Set(result.skipped.map((item) => item.reason))]
                .join(" ")
                .replace(/\.$/, "") +
              ")."
            : ""),
      );
      load();
    } catch (failure) {
      setMessage(
        failure instanceof ApiError
          ? failure.message
          : "The invitations couldn't be sent.",
      );
    } finally {
      setBusy(false);
    }
  }

  /** The status pill for a person's account, or nothing once active. */
  const pill = (id: string) => {
    const value = activation(id);
    if (!kind || !value || value.state === "active") return null;
    const text = labels[kind][value.state];
    if (!text) return null;
    return (
      <>
        {" "}
        <span
          className={
            "pill " +
            (value.state === "invited" ? "pill-info" : "pill-warning")
          }
        >
          {text}
        </span>
      </>
    );
  };

  /** The row action: invite, or issue a student's activation code. */
  const action = (id: string) =>
    kind && canInvite(id) ? (
      <>
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() => void invite([id])}
        >
          {activation(id)?.state === "confirming"
            ? "Remind"
            : kind === "student"
            ? activation(id)?.state === "invited"
              ? "New code"
              : "Issue code"
            : activation(id)?.state === "invited"
              ? "Resend invite"
              : "Send invite"}
        </button>{" "}
      </>
    ) : null;

  /** Toolbar button for everyone listed who is still pending. */
  const bulk = (ids: string[]) => {
    const waiting = pending(ids);
    if (!kind || !waiting.length) return null;
    return (
      <button
        type="button"
        className="button button-outline"
        disabled={busy}
        onClick={() => void invite(waiting)}
      >
        {kind === "student"
          ? "Issue codes to " + waiting.length + " pending"
          : "Invite " + waiting.length + " pending"}
      </button>
    );
  };

  const element = active ? (
    <>
      {message && (
        <p role="status" className="form-notice">
          {message}
        </p>
      )}
      <dialog
        ref={dialog}
        className="search-dialog academic-dialog"
        aria-labelledby="activation-codes-title"
      >
        <h2 id="activation-codes-title">Activation codes</h2>
        <p>
          Give each student their code. On the school&apos;s sign-in page they
          choose &quot;Set up your account&quot;, enter their student number
          and the code, and choose a password. Codes work once, for 72 hours,
          and are shown only now.
        </p>
        <div className="academic-table">
          <table>
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Student number</th>
                <th scope="col">Activation code</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td>{item.studentNumber}</td>
                  <td>
                    <strong>{item.code}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="academic-toolbar">
          <button
            type="button"
            className="button button-outline"
            onClick={() =>
              downloadFile(
                "activation-codes.csv",
                toCsv([
                  ["Student", "Student number", "Activation code"],
                  ...codes.map((item) => [item.name, item.studentNumber, item.code]),
                ]),
                "text/csv",
              )
            }
          >
            Download CSV
          </button>
          <button
            type="button"
            className="button button-outline"
            onClick={() => {
              setCodes([]);
              dialog.current?.close();
            }}
          >
            Done
          </button>
        </div>
      </dialog>
    </>
  ) : null;

  return { pill, action, bulk, element };
}
