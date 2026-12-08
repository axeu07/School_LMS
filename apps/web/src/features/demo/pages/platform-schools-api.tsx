"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Plus, Search, Settings2 } from "lucide-react";
import { useAcademicState } from "@/services/academic-store";
import * as remote from "@/services/api-client";
import type {
  Catalog,
  DashboardKind,
  PlatformSchool,
  ProductType,
  SchoolStatus,
  SignInRole,
} from "@/services/api-client";
import { hasDemoWorkspace, syncBranding } from "@/services/api-session";
import { initials, lessonBoxPrimary } from "@/services/branding-model";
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
        (info.pending ? " (demo only: server backend pending)" : "") +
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
/** Products sold from the platform; each fills in a school's defaults. */
function productOptions(catalog: Catalog | null) {
  return Object.entries(catalog?.products ?? {}).map(([value, info]) => ({
    value,
    label: info.label + ": " + info.description,
  }));
}
const roleLabels: Record<SignInRole, string> = {
  teacher: "Teachers",
  student: "Students",
  parent: "Parents",
};
function signInOptions(catalog: Catalog | null) {
  return (catalog?.signInRoles ?? []).map((value) => ({
    value,
    label: roleLabels[value],
  }));
}
function dashboardOptions(catalog: Catalog | null) {
  return Object.entries(catalog?.dashboards ?? {}).map(([value, info]) => ({
    value,
    label:
      info.label +
      (info.available
        ? ""
        : " (demo only until the care modules reach the server)"),
  }));
}
const experienceFields = (catalog: Catalog | null) => [
  {
    name: "signInRoles",
    label: "Who signs in",
    type: "checklist" as const,
    section: "Sign-in and dashboard",
    hint: "School Admins always sign in. People in a role that doesn't sign in stay in the school's records.",
    options: signInOptions(catalog),
  },
  {
    name: "dashboard",
    label: "Dashboard",
    type: "select" as const,
    section: "Sign-in and dashboard",
    options: dashboardOptions(catalog),
  },
];
const switchable = (catalog: Catalog | null, modules: string[]) =>
  modules.filter((key) => !catalog?.modules[key]?.foundation);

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

  /** Step 1: the product sold to the school, which fills in the defaults. */
  function addSchool() {
    setForm({
      title: "Add school",
      description:
        "Choose the product sold to this school. It fills in the modules, who signs in and the dashboard on the next step; you can change any of them for this school.",
      submitLabel: "Next",
      fields: [
        {
          name: "productType",
          label: "Product",
          type: "select",
          options: productOptions(catalog),
        },
      ],
      values: { productType: "school" },
      onSubmit: (fields) => {
        const product = text(fields, "productType") as ProductType;
        // Opens once this dialog has closed.
        setTimeout(() => addSchoolDetails(product), 0);
      },
    });
  }

  /** Step 2: the school's details, starting from its product's defaults. */
  function addSchoolDetails(product: ProductType) {
    const defaults = catalog?.products[product];
    setForm({
      title: "Add school: " + (defaults?.label ?? product),
      description:
        "Creates the school with its four roles and emails the School Admin a 72-hour code to set their password.",
      submitLabel: "Create school",
      fields: [
        {
          name: "name",
          label: "School name",
          required: true,
          section: "School details",
        },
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
          section: "Modules",
          hint:
            "Switch on the modules agreed with this school. " +
            foundationNote(catalog),
          options: moduleOptions(catalog),
        },
        ...experienceFields(catalog),
        {
          name: "primary",
          label: "Brand colour",
          type: "colour",
          section: "Branding",
          hint: "Every colour here is readable with white text. It can be changed later in branding.",
        },
        { name: "tagline", label: "Tagline", required: false },
        {
          name: "adminName",
          label: "School Admin's name",
          required: true,
          section: "School Admin",
        },
        {
          name: "adminEmail",
          label: "School Admin's email",
          type: "email",
          required: true,
        },
      ],
      values: {
        status: "TRIAL",
        primary: lessonBoxPrimary,
        modules: switchable(catalog, defaults?.modules ?? []),
        signInRoles: defaults?.signInRoles ?? [],
        dashboard: defaults?.dashboard ?? "standard",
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
            productType: product,
            modules: fields.getAll("modules").map(String),
            signInRoles: fields
              .getAll("signInRoles")
              .map(String) as SignInRole[],
            dashboard: text(fields, "dashboard") as DashboardKind,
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
        "Changes apply as soon as you save: switched-off modules disappear for this school's users and are refused by the server, and people in a role that no longer signs in are signed out. Suspending a school signs everyone out of it.",
      submitLabel: "Save changes",
      fields: [
        {
          name: "productType",
          label: "Product",
          type: "select",
          options: productOptions(catalog),
          section: "Product and status",
          hint: "A product sets defaults only. Changing it keeps this school's modules, sign-in and dashboard unless you also tick the box below.",
        },
        {
          name: "applyDefaults",
          label:
            "Replace modules, sign-in and dashboard with the product's defaults",
          type: "checkbox",
        },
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
          section: "Modules",
          hint: foundationNote(catalog),
          options: moduleOptions(catalog),
        },
        ...experienceFields(catalog),
      ],
      values: {
        productType: school.productType,
        applyDefaults: false,
        status: school.status,
        location: school.location,
        isActive: school.isActive,
        modules: school.modules,
        signInRoles: school.experience.signInRoles,
        dashboard: school.experience.dashboard,
      },
      onSubmit: async (fields) => {
        const applyDefaults = fields.get("applyDefaults") !== null;
        if (!applyDefaults)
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
            productType: text(fields, "productType") as ProductType,
            ...(applyDefaults
              ? { applyDefaults }
              : {
                  modules: fields.getAll("modules").map(String),
                  signInRoles: fields
                    .getAll("signInRoles")
                    .map(String) as SignInRole[],
                  dashboard: text(fields, "dashboard") as DashboardKind,
                }),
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
                            {[
                              item.productName,
                              item.location,
                              "Code " + item.branding.code,
                            ]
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
