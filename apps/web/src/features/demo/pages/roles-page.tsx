"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { roleProfiles } from "@/mocks/academics";
import {
  api,
  apiEnabled,
  inviteAccounts,
  type Activation,
} from "@/services/api-client";
import { errorText } from "../../auth/api-entry";
import { useApiSession } from "../api-session-ui";
import { EmptyState } from "../dashboard-widgets";
import { confirmAction, FormDialog, type FormConfig } from "../form-dialog";
import { SectionCard } from "../page-header";
import { useToast } from "../toast";

type Role = {
  id: string;
  name: string;
  baseRole: "school-admin" | "teacher" | "student" | "parent";
  builtIn: boolean;
  members: number;
  heldByYou: boolean;
  permissions: string[];
};
type RolesData = {
  roles: Role[];
  catalog: Record<string, string>;
  grantable: { staff: string[]; family: string[] };
};
type Member = {
  id: string;
  name: string;
  email: string | null;
  studentNumber: string | null;
  roleIds: string[];
  isYou: boolean;
  /** Staff profiles (School Admin, custom staff roles): email activation. */
  staff?: Activation | null;
};

const recordRoles = new Set(["teacher", "student", "parent"]);
const fail = (failure: unknown) => {
  throw new Error(errorText(failure));
};

/**
 * Built-in roles keep their default permissions. Custom roles open one of
 * the four workspaces with a chosen set of permissions; you can only grant
 * permissions you hold. Every change is recorded in the audit log.
 */
export function RolesPage() {
  const session = useApiSession("school-admin");
  if (!apiEnabled || !session)
    return (
      <EmptyState>
        Roles and permissions are managed on the ACADMAXIS server. Sign in to
        your school to create custom roles and assign them.
      </EmptyState>
    );
  return <ServerRoles />;
}

function ServerRoles() {
  const { show: toast, element: toastElement } = useToast();
  const [data, setData] = useState<RolesData | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState<FormConfig>();
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((value) => value + 1);

  useEffect(() => {
    let live = true;
    Promise.all([
      api<RolesData>("/school/roles"),
      api<{ members: Member[] }>("/school/members"),
    ])
      .then(([roles, people]) => {
        if (!live) return;
        setData(roles);
        setMembers(people.members);
        setError("");
      })
      .catch((failure: unknown) => live && setError(errorText(failure)));
    return () => {
      live = false;
    };
  }, [version]);

  if (!data) return <EmptyState>{error || "Loading roles…"}</EmptyState>;

  const grantable = [
    ...new Set([...data.grantable.staff, ...data.grantable.family]),
  ];
  const permissionOptions = grantable.map((code) => ({
    value: code,
    label: data.catalog[code] ?? code,
  }));
  const workspaceOptions = (
    ["school-admin", "teacher", "student", "parent"] as const
  ).map((code) => ({ value: code, label: roleProfiles[code].label }));
  const roleName = (id: string) =>
    data.roles.find((r) => r.id === id)?.name ?? "";

  function editRole(role?: Role) {
    setForm({
      title: role ? "Edit " + role.name : "Add a custom role",
      description:
        "You can grant only permissions you hold. Learner actions (submitting work, paying fees, answering consent) apply to Student and Parent workspaces.",
      submitLabel: role ? "Save role" : "Create role",
      fields: [
        { name: "name", label: "Role name", required: true },
        ...(role
          ? []
          : [
              {
                name: "baseRole",
                label: "Opens the workspace of",
                type: "select" as const,
                options: workspaceOptions,
              },
            ]),
        {
          name: "permissions",
          label: "Permissions",
          type: "checklist",
          options: permissionOptions,
        },
      ],
      values: {
        name: role?.name ?? "",
        baseRole: "teacher",
        permissions: role?.permissions ?? [],
      },
      onSubmit: async (fields) => {
        const body = {
          name: String(fields.get("name") ?? "").trim(),
          permissions: fields.getAll("permissions").map(String),
        };
        if (role)
          await api("/school/roles/" + role.id, {
            method: "PATCH",
            body,
          }).catch(fail);
        else
          await api("/school/roles", {
            method: "POST",
            body: { ...body, baseRole: String(fields.get("baseRole")) },
          }).catch(fail);
        toast(role ? "Role saved." : "Custom role created.");
        reload();
      },
    });
  }

  /** Emails a staff member who hasn't set a password an invite to do so. */
  async function inviteStaff(member: Member) {
    try {
      const result = await inviteAccounts("staff", [member.id]);
      toast(
        result.sent
          ? "Invitation sent to " + member.name + "."
          : (result.skipped[0]?.reason ?? "Nothing to send."),
        result.sent ? undefined : "error",
      );
      reload();
    } catch (failure) {
      toast(errorText(failure), "error");
    }
  }

  async function removeRole(role: Role) {
    if (!confirmAction("Delete the role " + role.name + "?")) return;
    try {
      await api("/school/roles/" + role.id, { method: "DELETE" });
      toast("Role deleted.");
      reload();
    } catch (failure) {
      toast(errorText(failure), "error");
    }
  }

  function changeRoles(member: Member) {
    const assignable = data!.roles.filter(
      (role) => !(role.builtIn && recordRoles.has(role.baseRole)),
    );
    const fixed = member.roleIds
      .map((id) => data!.roles.find((role) => role.id === id))
      .filter((role) => role?.builtIn && recordRoles.has(role.baseRole))
      .map((role) => role!.name);
    setForm({
      title: "Roles for " + member.name,
      description:
        (fixed.length
          ? "Kept from their records: " + fixed.join(", ") + ". "
          : "") +
        "You can't give roles with permissions you don't hold, and the school always keeps a School Admin.",
      submitLabel: "Save roles",
      fields: [
        {
          name: "roleIds",
          label: "Roles",
          type: "checklist",
          options: assignable.map((role) => ({
            value: role.id,
            label:
              role.name +
              " (" +
              roleProfiles[role.baseRole].label +
              " workspace)",
          })),
        },
      ],
      values: { roleIds: member.roleIds },
      onSubmit: async (fields) => {
        await api("/school/members/" + member.id + "/roles", {
          method: "PUT",
          body: { roleIds: fields.getAll("roleIds").map(String) },
        }).catch(fail);
        toast("Roles updated for " + member.name + ".");
        reload();
      },
    });
  }

  return (
    <>
      <SectionCard
        title="Roles"
        description="Built-in roles keep their default permissions. Custom roles are for this school only."
        className="page-section"
        actions={
          <button
            type="button"
            className="button button-primary"
            onClick={() => editRole()}
          >
            <Plus size={16} aria-hidden="true" />
            Add custom role
          </button>
        }
      >
        <div className="table-wrap">
          <table className="pro-table">
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Workspace</th>
                <th scope="col">Permissions</th>
                <th scope="col">People</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.roles.map((role) => (
                <tr key={role.id}>
                  <th scope="row">
                    {role.name}
                    <small>{role.builtIn ? "Built-in" : "Custom"}</small>
                  </th>
                  <td>{roleProfiles[role.baseRole].label}</td>
                  <td>{role.permissions.length}</td>
                  <td>{role.members}</td>
                  <td>
                    {!role.builtIn && !role.heldByYou && (
                      <span className="card-actions">
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => editRole(role)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => removeRole(role)}
                        >
                          Delete
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
      <SectionCard
        title="People and their roles"
        description="Teacher, student and parent roles come from each person's records. Here you add School Admin or custom roles."
        className="page-section"
      >
        {members.length ? (
          <div className="table-wrap">
            <table className="pro-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email or student number</th>
                  <th scope="col">Roles</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.id}>
                    <th scope="row">
                      {member.name}
                      {member.isYou && <small>You</small>}
                    </th>
                    <td>{member.email ?? member.studentNumber ?? ""}</td>
                    <td>
                      {member.roleIds.map(roleName).join(", ")}
                      {member.staff &&
                        ["pending", "invited", "unreachable"].includes(
                          member.staff.state,
                        ) && (
                          <>
                            {" "}
                            <span
                              className={
                                "pill " +
                                (member.staff.state === "invited"
                                  ? "pill-info"
                                  : "pill-warning")
                              }
                            >
                              {member.staff.state === "invited"
                                ? "Invited"
                                : member.staff.state === "pending"
                                  ? "Pending activation"
                                  : "No email address"}
                            </span>
                          </>
                        )}
                    </td>
                    <td>
                      {member.staff &&
                        (member.staff.state === "pending" ||
                          member.staff.state === "invited") && (
                          <>
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => void inviteStaff(member)}
                            >
                              {member.staff.state === "invited"
                                ? "Resend invite"
                                : "Send invite"}
                            </button>{" "}
                          </>
                        )}
                      {!member.isYou && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => changeRoles(member)}
                        >
                          Change roles
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState>No people yet.</EmptyState>
        )}
      </SectionCard>
      <FormDialog config={form} onClose={() => setForm(undefined)} />
      {toastElement}
    </>
  );
}
