"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, UserPlus } from "lucide-react";
import * as remote from "@/services/api-client";
import type { PlatformAdmin } from "@/services/api-client";
import { errorText } from "../../auth/api-entry";
import { useApiSession } from "../api-session-ui";
import { EmptyState } from "../dashboard-widgets";
import { FormDialog, type FormConfig } from "../form-dialog";
import { SectionCard } from "../page-header";
import { useToast } from "../toast";

const text = (fields: FormData, name: string) =>
  String(fields.get(name) ?? "").trim();

/**
 * Super Admins on the platform. Every Super Admin can see the list; only
 * the Platform Owner can add or remove one, after entering their password
 * again. Each change is recorded in the audit log.
 */
export function PlatformAdminsPanel() {
  const session = useApiSession("super-admin");
  const owner = !!session?.api?.isPlatformOwner;
  const { show: toast, element: toastElement } = useToast();
  const [admins, setAdmins] = useState<PlatformAdmin[] | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<FormConfig>();
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((value) => value + 1);

  useEffect(() => {
    let live = true;
    remote
      .platformAdmins()
      .then((result) => live && setAdmins(result.admins))
      .catch((failure: unknown) => live && setError(errorText(failure)));
    return () => {
      live = false;
    };
  }, [version]);

  const password = {
    name: "currentPassword",
    label: "Your password",
    type: "password" as const,
    required: true,
    hint: "Asked again because this changes who can manage the platform.",
  };
  const fail = (failure: unknown) => {
    throw new Error(errorText(failure));
  };

  function add() {
    setForm({
      title: "Add a Super Admin",
      description:
        "They can manage every school. They get an email with a 72-hour code to set their password.",
      submitLabel: "Add Super Admin",
      fields: [
        { name: "name", label: "Name", required: true },
        { name: "email", label: "Email", type: "email", required: true },
        password,
      ],
      onSubmit: async (fields) => {
        const result = await remote
          .addPlatformAdmin({
            name: text(fields, "name"),
            email: text(fields, "email"),
            currentPassword: String(fields.get("currentPassword") ?? ""),
          })
          .catch(fail);
        toast(
          result.invite === "invited"
            ? "Super Admin added. They've been emailed a setup code."
            : "Super Admin added. They can sign in with their existing password.",
        );
        reload();
      },
    });
  }

  function remove(admin: PlatformAdmin) {
    setForm({
      title: "Remove " + admin.name,
      description:
        "They lose access to the platform console straight away. Any school accounts they have are not affected.",
      submitLabel: "Remove Super Admin",
      fields: [password],
      onSubmit: async (fields) => {
        await remote
          .removePlatformAdmin(
            admin.id,
            String(fields.get("currentPassword") ?? ""),
          )
          .catch(fail);
        toast(admin.name + " is no longer a Super Admin.");
        reload();
      },
    });
  }

  return (
    <SectionCard
      title="Super Admins"
      description={
        owner
          ? "People who can manage every school. Only you, as Platform Owner, can add or remove them."
          : "People who can manage every school. Only the Platform Owner can change this list."
      }
      className="page-section"
      actions={
        owner && (
          <button type="button" className="button button-primary" onClick={add}>
            <UserPlus size={16} aria-hidden="true" />
            Add Super Admin
          </button>
        )
      }
    >
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {!admins ? (
        <EmptyState>{error ? "Couldn't load." : "Loading…"}</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="pro-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {admins.map((admin) => (
                <tr key={admin.id}>
                  <th scope="row">
                    {admin.name}
                    {admin.isOwner && (
                      <small>
                        <ShieldCheck size={12} aria-hidden="true" /> Platform
                        Owner
                      </small>
                    )}
                  </th>
                  <td>{admin.email}</td>
                  <td>
                    <span
                      className={
                        "pill " +
                        (admin.invitePending ? "pill-warning" : "pill-success")
                      }
                    >
                      {admin.invitePending ? "Invite pending" : "Active"}
                    </span>
                  </td>
                  <td>
                    {owner && !admin.isOwner && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => remove(admin)}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <FormDialog config={form} onClose={() => setForm(undefined)} />
      {toastElement}
    </SectionCard>
  );
}
