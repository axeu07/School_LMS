"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Plus, Search, Settings2 } from "lucide-react";
import { useAcademicState } from "@/services/academic-store";
import * as remote from "@/services/api-client";
import type {
  Catalog,
  PlatformSchool,
  SchoolStatus,
} from "@/services/api-client";
import { hasDemoWorkspace, syncBranding } from "@/services/api-session";
import { initials } from "@/services/branding-model";
import { schools as demoSchools } from "@/mocks/schools";
import { enterWorkspace, errorText } from "../../auth/api-entry";
import { EmptyState } from "../dashboard-widgets";
import { FormDialog, type FormConfig } from "../form-dialog";
import { SectionCard } from "../page-header";
import { useToast } from "../toast";

const number = (value: number) => new Intl.NumberFormat("en").format(value);
const statusLabel = (school: PlatformSchool) =>
  !school.isActive
    ? "Suspended"
    : school.status === "TRIAL"
      ? "Trial"
      : "Active";
const statusOptions = [
  { value: "TRIAL", label: "Trial" },
  { value: "ACTIVE", label: "Active" },
];
const text = (fields: FormData, name: string) =>
  String(fields.get(name) ?? "").trim();

/** Switchable modules (foundation modules are always on). */
function moduleOptions(catalog: Catalog | null) {
  const label = (key: string) => catalog?.modules[key]?.label ?? key;
  return Object.entries(catalog?.modules ?? {})
    .filter(([, info]) => !info.foundation)
    .map(([value, info]) => ({
      value,
      label:
        info.label +
        (info.custom ? " (custom)" : "") +
        (info.requires?.length
          ? " (needs " + info.requires.map(label).join(" and ") + ")"
          : ""),
    }));
}

/**
 * Refuses a module selection that breaks a dependency, with the reason,
 * before it is sent (the API refuses it too). Nothing is switched off
 * on the Super Admin's behalf.
 */
function checkDependencies(
  catalog: Catalog | null,
  modules: string[],
  before?: string[],
) {
  const problems = remote.moduleDependencyProblems(catalog, modules, before);
  if (problems.length) throw new Error(problems.join(" "));
}
const foundationNote = (catalog: Catalog | null) =>
  "Always on: " +
  Object.values(catalog?.modules ?? {})
    .filter((info) => info.foundation)
    .map((info) => info.label.toLowerCase())
    .join("; ") +
  ".";

/**
 * The Super Admin school directory backed by the API. Schools are custom
 * clients: the Super Admin onboards each one and switches on the modules
 * agreed with it. Also invites and audited support sessions.
 * Demo schools keep their sample size and attendance figures until their
 * records move to the server.
 */
export function ApiSchoolsDirectory() {
  const router = useRouter();
  const academic = useAcademicState();
  const { show: toast, element: toastElement } = useToast();
  const [rows, setRows] = useState<PlatformSchool[] | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [form, setForm] = useState<FormConfig>();

  const [version, setVersion] = useState(0);
  const load = () => setVersion((value) => value + 1);
  useEffect(() => {
    let live = true;
    Promise.all([remote.platformSchools(), remote.platformCatalog()])
      .then(([list, features]) => {
        if (!live) return;
        list.schools.forEach((school) => syncBranding(school.branding));
        setRows(list.schools);
        setCatalog(features);
        setError("");
      })
      .catch((failure: unknown) => live && setError(errorText(failure)));
    return () => {
      live = false;
    };
  }, [version]);

  const term = query.trim().toLowerCase();
  const visible = (rows ?? []).filter(
    (item) =>
      (!status || statusLabel(item) === status) &&
      (
        item.branding.displayName +
        " " +
        item.location +
        " " +
        item.branding.code
      )
        .toLowerCase()
        .includes(term),
  );

  function addSchool() {
    setForm({
      title: "Add school",
      description:
        "Creates the school with its four roles and emails the School Admin a 72-hour code to set their password.",
      submitLabel: "Create school",
      fields: [
        { name: "name", label: "School name", required: true },
        {
          name: "code",
          label: "School code",
          required: true,
          hint: "3 to 8 letters or numbers, typed on the sign-in page.",
        },
        {
          name: "subdomain",
          label: "Subdomain",
          required: true,
          hint: "3 to 32 lowercase letters, numbers or hyphens. Also the sign-in address.",
        },
        { name: "location", label: "City", required: false },
        {
          name: "status",
          label: "Status",
          type: "select",
          options: statusOptions,
        },
        {
          name: "modules",
          label: "Modules",
          type: "checklist",
          hint:
            "Switch on the modules agreed with this school. " +
            foundationNote(catalog),
          options: moduleOptions(catalog),
        },
        {
          name: "primary",
          label: "Brand colour",
          required: false,
          hint: "#rrggbb, dark enough for white text. Can be changed later in branding.",
        },
        { name: "tagline", label: "Tagline", required: false },
        { name: "adminName", label: "School Admin's name", required: true },
        {
          name: "adminEmail",
          label: "School Admin's email",
          type: "email",
          required: true,
        },
      ],
      values: {
        status: "TRIAL",
        primary: "#4937b8",
        modules: Object.entries(catalog?.modules ?? {})
          .filter(([, info]) => !info.foundation && !info.custom)
          .map(([key]) => key),
      },
      onSubmit: async (fields) => {
        checkDependencies(catalog, fields.getAll("modules").map(String));
        const result = await remote
          .createSchool({
            name: text(fields, "name"),
            code: text(fields, "code"),
            subdomain: text(fields, "subdomain"),
            location: text(fields, "location") || undefined,
            status: text(fields, "status") as SchoolStatus,
            modules: fields.getAll("modules").map(String),
            primary: text(fields, "primary") || undefined,
            tagline: text(fields, "tagline") || undefined,
            adminName: text(fields, "adminName"),
            adminEmail: text(fields, "adminEmail"),
          })
          .catch((failure) => {
            throw new Error(errorText(failure));
          });
        toast(
          result.school.branding.displayName +
            (result.invite === "invited"
              ? " created. The School Admin has been emailed a setup code."
              : " created. The School Admin can sign in with their existing password."),
        );
        load();
      },
    });
  }

  function manage(school: PlatformSchool) {
    setForm({
      title: "Manage " + school.branding.displayName,
      description:
        "Module changes apply as soon as you save: switched-off modules disappear for this school's users and are refused by the server. Suspending a school signs everyone out of it.",
      submitLabel: "Save changes",
      fields: [
        {
          name: "status",
          label: "Status",
          type: "select",
          options: statusOptions,
        },
        { name: "location", label: "City", required: false },
        {
          name: "isActive",
          label: "School is active (untick to suspend)",
          type: "checkbox",
        },
        {
          name: "modules",
          label: "Modules",
          type: "checklist",
          hint: foundationNote(catalog),
          options: moduleOptions(catalog),
        },
      ],
      values: {
        status: school.status,
        location: school.location,
        isActive: school.isActive,
        modules: school.modules,
      },
      onSubmit: async (fields) => {
        checkDependencies(
          catalog,
          fields.getAll("modules").map(String),
          school.modules,
        );
        await remote
          .updateSchool(school.id, {
            status: text(fields, "status") as SchoolStatus,
            location: text(fields, "location"),
            isActive: fields.get("isActive") !== null,
            modules: fields.getAll("modules").map(String),
          })
          .catch((failure) => {
            throw new Error(errorText(failure));
          });
        toast("Saved " + school.branding.displayName + ".");
        load();
      },
    });
  }

  function support(school: PlatformSchool) {
    setForm({
      title: "Open " + school.branding.displayName + " as School Admin",
      description:
        "Starts a support session for up to 60 minutes. The start, the end and every change are recorded in this school's audit log with your reason.",
      submitLabel: "Start support session",
      fields: [
        {
          name: "reason",
          label: "Reason",
          type: "textarea",
          required: true,
          hint: "10 to 300 characters, e.g. the ticket or request you're helping with.",
        },
      ],
      onSubmit: async (fields) => {
        const profile = await remote
          .startSupport(school.id, text(fields, "reason"))
          .catch((failure) => {
            throw new Error(errorText(failure));
          });
        enterWorkspace(router, academic, profile, "password");
      },
    });
  }

  async function resend(school: PlatformSchool, email: string) {
    try {
      await remote.resendInvite(school.id, email);
      toast("A new setup code was emailed to " + email + ".");
    } catch (failure) {
      toast(errorText(failure), "error");
    }
  }

  const sample = (school: PlatformSchool) =>
    hasDemoWorkspace(school.branding.slug)
      ? demoSchools.find((item) => item.id === school.branding.slug)
      : undefined;

  return (
    <SectionCard
      title={(rows?.length ?? 0) + " institutions"}
      description="Onboard schools, manage plans and modules, and open a school's workspace in an audited support session."
      className="page-section"
      actions={
        <button
          type="button"
          className="button button-primary"
          onClick={addSchool}
          disabled={!catalog}
        >
          <Plus size={16} aria-hidden="true" />
          Add school
        </button>
      }
    >
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="filter-bar">
        <label className="inline-search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search schools</span>
          <input
            type="search"
            placeholder="Search by name, city, plan or code"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          Status
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">All statuses</option>
            <option>Active</option>
            <option>Trial</option>
            <option>Suspended</option>
          </select>
        </label>
      </div>
      {!rows ? (
        <EmptyState>
          {error ? "Schools couldn't load." : "Loading schools…"}
        </EmptyState>
      ) : visible.length ? (
        <div className="table-wrap">
          <table className="pro-table">
            <thead>
              <tr>
                <th scope="col">School</th>
                <th scope="col">Modules</th>
                <th scope="col">Status</th>
                <th scope="col">Students</th>
                <th scope="col">Teachers</th>
                <th scope="col">Attendance</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => {
                const demo = sample(item);
                const label = statusLabel(item);
                const pending = item.admins.filter((a) => a.invitePending);
                return (
                  <tr key={item.id}>
                    <th scope="row">
                      <span className="school-cell">
                        <span
                          className="school-badge small"
                          data-school={item.branding.slug}
                          style={
                            demo
                              ? undefined
                              : { background: item.branding.primary }
                          }
                        >
                          {demo?.initials ??
                            initials(item.branding.displayName)}
                        </span>
                        <span>
                          {item.branding.displayName}
                          <small>
                            {[item.location, "Code " + item.branding.code]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                          {pending.map((admin) => (
                            <small key={admin.email}>
                              Invite pending for {admin.email} ·{" "}
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => resend(item, admin.email ?? "")}
                              >
                                Resend
                              </button>
                            </small>
                          ))}
                        </span>
                      </span>
                    </th>
                    <td>
                      {item.modules.length} of{" "}
                      {Object.keys(catalog?.modules ?? {}).length || "—"}
                    </td>
                    <td>
                      <span
                        className={
                          "pill " +
                          (label === "Active"
                            ? "pill-success"
                            : label === "Trial"
                              ? "pill-warning"
                              : "pill-danger")
                        }
                      >
                        {label}
                      </span>
                    </td>
                    <td>{number(demo?.students ?? item.students)}</td>
                    <td>{demo?.teachers ?? item.teachers}</td>
                    <td>{demo ? demo.attendance + "%" : "—"}</td>
                    <td>
                      <span className="card-actions">
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => manage(item)}
                          disabled={!catalog}
                        >
                          <Settings2 size={13} aria-hidden="true" />
                          Manage
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => support(item)}
                          disabled={!item.isActive}
                        >
                          Open workspace
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState>No schools match these filters.</EmptyState>
      )}
      <FormDialog config={form} onClose={() => setForm(undefined)} />
      {toastElement}
    </SectionCard>
  );
}
