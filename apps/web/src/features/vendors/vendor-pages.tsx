"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  Building2,
  MessagesSquare,
  Package,
  PackageCheck,
  Pencil,
  Plus,
  Truck,
} from "lucide-react";
import { useDemo } from "@/features/demo/demo-context";
import { roleHref } from "@/features/demo/navigation";
import { PageHeader } from "@/features/demo/page-header";
import {
  Avatar,
  Card,
  Empty,
  Modal,
  Pill,
  Stat,
  type Tone,
} from "@/features/preschool/ui";
import {
  vendorsServer,
  type Vendor,
  type VendorInput,
} from "@/services/server-vendors";
import { Gate, SampleNote, timeLabel, useAct, useVendors } from "./vendor-kit";
import { OrderTable } from "./vendor-orders";

/* ---------- School Admin: Vendors ---------- */

const accountLabel: Record<Vendor["account"], [string, Tone]> = {
  active: ["Signed in", "good"],
  invited: ["Invited", "info"],
  confirming: ["Awaiting acceptance", "info"],
  "not-invited": ["Not invited", "muted"],
};

const blank: VendorInput = {
  company: "",
  category: "",
  name: "",
  email: "",
  phone: "",
  address: "",
  gstin: "",
  active: true,
};

export function VendorsPage() {
  const { client, view, error } = useVendors();
  const { toast, busy, act } = useAct(client);
  const [editing, setEditing] = useState<VendorInput | null>(null);
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const active = view.vendors.filter((item) => item.active);
        const unread = view.vendors.reduce((sum, item) => sum + item.unread, 0);
        const save = (event: FormEvent) => {
          event.preventDefault();
          if (!editing) return;
          void act(
            () => vendorsServer.save(editing),
            editing.id
              ? "Saved."
              : "Added. They've been emailed an invite to set a password.",
          ).then((ok) => ok && setEditing(null));
        };
        const set = (next: Partial<VendorInput>) =>
          setEditing((current) => current && { ...current, ...next });
        return (
          <div className="pk-stack">
            {!editing && toast.element}
            <SampleNote client={client} />
            <div className="pk-stats">
              <Stat
                icon={Building2}
                label="Active vendors"
                value={active.length}
              />
              <Stat
                icon={Package}
                label="Open orders"
                value={view.orders.filter((item) => !item.closed).length}
              />
              <Stat
                icon={MessagesSquare}
                label="Unread messages"
                value={unread}
                tone={unread ? "warn" : "good"}
              />
            </div>
            <Card
              title="Vendors"
              icon={Building2}
              subtitle="Each vendor gets their own sign-in to see their orders, update delivery and chat with you."
              actions={
                view.canManage && (
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => setEditing({ ...blank })}
                  >
                    <Plus size={16} aria-hidden="true" /> Add vendor
                  </button>
                )
              }
            >
              {view.vendors.length ? (
                <div className="table-scroll">
                  <table className="pk-table">
                    <thead>
                      <tr>
                        <th>Vendor</th>
                        <th>Supplies</th>
                        <th>Contact</th>
                        <th>Open orders</th>
                        <th>Sign-in</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {view.vendors.map((vendor) => (
                        <tr key={vendor.id}>
                          <td>
                            <span className="pk-cell-person">
                              <Avatar name={vendor.company} size={30} />
                              <strong>{vendor.company}</strong>
                            </span>
                          </td>
                          <td>{vendor.category}</td>
                          <td>
                            {vendor.name}
                            <br />
                            <small className="pk-muted">
                              {vendor.phone || vendor.email}
                            </small>
                          </td>
                          <td>{vendor.openOrders}</td>
                          <td>
                            {vendor.active ? (
                              <Pill tone={accountLabel[vendor.account][1]}>
                                {accountLabel[vendor.account][0]}
                              </Pill>
                            ) : (
                              <Pill>Inactive</Pill>
                            )}
                          </td>
                          <td>
                            <span className="vendor-actions">
                              {view.canMessage && (
                                <Link
                                  className="button button-outline"
                                  href={
                                    roleHref(
                                      "school-admin",
                                      "vendor-messages",
                                    ) +
                                    "?vendor=" +
                                    vendor.id
                                  }
                                >
                                  <MessagesSquare
                                    size={14}
                                    aria-hidden="true"
                                  />
                                  Message
                                  {vendor.unread > 0 && (
                                    <span
                                      className="msg-badge"
                                      aria-label={vendor.unread + " unread"}
                                    >
                                      {vendor.unread}
                                    </span>
                                  )}
                                </Link>
                              )}
                              {view.canManage && vendor.active && (
                                <Link
                                  className="button button-outline"
                                  href={
                                    roleHref("school-admin", "vendor-orders") +
                                    "?new=" +
                                    vendor.id
                                  }
                                >
                                  <Plus size={14} aria-hidden="true" /> Order
                                </Link>
                              )}
                              {view.canManage && (
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() =>
                                    setEditing({
                                      id: vendor.id,
                                      company: vendor.company,
                                      category: vendor.category,
                                      name: vendor.name,
                                      email: vendor.email,
                                      phone: vendor.phone,
                                      address: vendor.address,
                                      gstin: vendor.gstin,
                                      active: vendor.active,
                                    })
                                  }
                                >
                                  <Pencil size={14} aria-hidden="true" /> Edit
                                </button>
                              )}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>
                  No vendors yet. Add the companies you buy books, uniforms and
                  supplies from.
                </Empty>
              )}
            </Card>
            <Modal
              open={!!editing}
              title={editing?.id ? "Edit vendor" : "Add vendor"}
              onClose={() => setEditing(null)}
              wide
            >
              {editing && (
                <form className="pk-form" onSubmit={save}>
                  {toast.element}
                  <div className="field-row">
                    <label>
                      Company name
                      <input
                        required
                        maxLength={120}
                        placeholder="e.g. Sharma Book Depot"
                        value={editing.company}
                        onChange={(e) => set({ company: e.target.value })}
                      />
                    </label>
                    <label>
                      Supplies
                      <input
                        required
                        maxLength={60}
                        list="vendor-categories"
                        placeholder="e.g. Books"
                        value={editing.category}
                        onChange={(e) => set({ category: e.target.value })}
                      />
                      <datalist id="vendor-categories">
                        {view.categories.map((item) => (
                          <option key={item} value={item} />
                        ))}
                      </datalist>
                    </label>
                  </div>
                  <div className="field-row">
                    <label>
                      Contact person
                      <input
                        required
                        maxLength={80}
                        value={editing.name}
                        onChange={(e) => set({ name: e.target.value })}
                      />
                    </label>
                    <label>
                      Email (for sign-in)
                      <input
                        required
                        type="email"
                        value={editing.email}
                        onChange={(e) => set({ email: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="field-row">
                    <label>
                      Mobile number (optional)
                      <input
                        type="tel"
                        maxLength={24}
                        value={editing.phone}
                        onChange={(e) => set({ phone: e.target.value })}
                      />
                    </label>
                    <label>
                      GST number (optional)
                      <input
                        maxLength={20}
                        value={editing.gstin}
                        onChange={(e) => set({ gstin: e.target.value })}
                      />
                    </label>
                  </div>
                  <label>
                    Address (optional)
                    <input
                      maxLength={300}
                      value={editing.address}
                      onChange={(e) => set({ address: e.target.value })}
                    />
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={editing.active}
                      onChange={(e) => set({ active: e.target.checked })}
                    />
                    Active (can sign in, get orders and chat)
                  </label>
                  <div className="pk-row">
                    <span className="pk-spacer" />
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="button button-primary"
                      disabled={busy}
                    >
                      {editing.id ? "Save" : "Add vendor"}
                    </button>
                  </div>
                </form>
              )}
            </Modal>
          </div>
        );
      }}
    </Gate>
  );
}

/* ---------- Vendor: Dashboard ---------- */

export function VendorHome() {
  const { client, view, error } = useVendors();
  const { school } = useDemo();
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Your orders from the school and your messages."
      />
      <div className="page-body">
        <Gate view={view} error={error}>
          {(view) => {
            const open = view.orders.filter((item) => !item.closed);
            const fresh = open.filter(
              (item) => item.status === "Placed",
            ).length;
            const unread = view.me?.unread ?? 0;
            return (
              <div className="pk-stack">
                <SampleNote client={client} />
                <div className="pk-stats">
                  <Stat
                    icon={Package}
                    label="New orders"
                    value={fresh}
                    hint="Waiting for you to accept"
                    tone={fresh ? "warn" : "good"}
                  />
                  <Stat
                    icon={Truck}
                    label="In progress"
                    value={
                      open.filter(
                        (item) =>
                          !["Placed", "Delivered"].includes(item.status),
                      ).length
                    }
                  />
                  <Stat
                    icon={PackageCheck}
                    label="Delivered"
                    value={
                      view.orders.filter((item) =>
                        ["Delivered", "Received"].includes(item.status),
                      ).length
                    }
                  />
                </div>
                <Card
                  title="Messages"
                  icon={MessagesSquare}
                  actions={
                    <Link
                      className="button button-outline"
                      href={roleHref("vendor", "vendor-messages")}
                    >
                      Open chat
                      {unread > 0 && (
                        <span
                          className="msg-badge"
                          aria-label={unread + " unread"}
                        >
                          {unread}
                        </span>
                      )}
                    </Link>
                  }
                >
                  {view.me?.lastMessage ? (
                    <ul className="pk-list">
                      <li>
                        <Avatar
                          name={
                            view.me.lastMessageMine
                              ? view.me.company
                              : school.name
                          }
                          size={32}
                        />
                        <span>
                          <strong>
                            {view.me.lastMessageMine ? "You" : school.name}
                          </strong>
                          <small>{view.me.lastMessage}</small>
                        </span>
                        <small>{timeLabel(view.me.lastMessageAt)}</small>
                      </li>
                    </ul>
                  ) : (
                    <Empty>
                      No messages yet. Open the chat to write to the school
                      office.
                    </Empty>
                  )}
                </Card>
                <Card
                  title="Open orders"
                  icon={Package}
                  actions={
                    <Link
                      className="button button-outline"
                      href={roleHref("vendor", "vendor-orders")}
                    >
                      All orders
                    </Link>
                  }
                >
                  <OrderTable
                    orders={open.slice(0, 6)}
                    side="vendor"
                    hrefOf={(order) =>
                      roleHref("vendor", "vendor-orders") + "?order=" + order.id
                    }
                    empty="No open orders."
                  />
                </Card>
              </div>
            );
          }}
        </Gate>
      </div>
    </>
  );
}
