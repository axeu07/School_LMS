"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import {
  Check,
  IndianRupee,
  MessagesSquare,
  Package,
  PackageCheck,
  Plus,
  Search,
  Trash2,
  Truck,
} from "lucide-react";
import { useDemo } from "@/features/demo/demo-context";
import { roleHref } from "@/features/demo/navigation";
import { Card, Empty, Modal, Pill, Stat } from "@/features/preschool/ui";
import {
  onVendorEvent,
  vendorsServer,
  type OrderInput,
  type OrderStatus,
  type Vendor,
  type VendorOrder,
  type VendorOrderDetail,
  type VendorsView,
} from "@/services/server-vendors";
import {
  dateLabel,
  Gate,
  loading,
  rupees,
  SampleNote,
  statusTone,
  timeLabel,
  useAct,
  useVendors,
  type Act,
} from "./vendor-kit";
import { sampleOrder } from "./vendors-demo";

/* ---------- Orders (the school and the vendor share the page) ---------- */

export function OrderTable({
  orders,
  side,
  hrefOf,
  empty,
}: {
  orders: VendorOrder[];
  side: VendorsView["side"];
  hrefOf: (order: VendorOrder) => string;
  empty: string;
}) {
  if (!orders.length) return <Empty>{empty}</Empty>;
  return (
    <div className="table-scroll">
      <table className="pk-table vendor-orders">
        <thead>
          <tr>
            <th>Order</th>
            {side === "school" && <th>Vendor</th>}
            <th>Needed by</th>
            <th>Amount</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id} data-unseen={order.unseen || undefined}>
              <td>
                <Link className="vendor-order-link" href={hrefOf(order)}>
                  {order.title}
                </Link>
                {order.unseen && <span className="sr-only"> (updated)</span>}
                <br />
                <small className="pk-muted">
                  {[order.number, order.forClass, order.category]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </td>
              {side === "school" && <td>{order.company}</td>}
              <td data-label="Needed by">
                {dateLabel(order.expectedOn)}
                {order.late && (
                  <>
                    <br />
                    <Pill tone="danger">Late</Pill>
                  </>
                )}
              </td>
              <td>{order.total ? rupees(order.total) : "—"}</td>
              <td>
                <Pill tone={statusTone[order.status]}>{order.status}</Pill>
                <br />
                <small className="pk-muted">{timeLabel(order.statusAt)}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function VendorOrdersPage() {
  return (
    <Suspense fallback={loading}>
      <Orders />
    </Suspense>
  );
}

const filters = ["Open", "Closed", "All"] as const;

function Orders() {
  const { client, view, error } = useVendors();
  const { toast, busy, act } = useAct(client);
  const path = usePathname();
  const params = useSearchParams();
  const [filter, setFilter] = useState<(typeof filters)[number]>("Open");
  const [vendor, setVendor] = useState("");
  const [query, setQuery] = useState("");
  // The open order (?order=) and the new-order form (?new=vendor) live in the
  // address, so a notification or a chat can link straight to them.
  const opened = params.get("order");
  const placing = params.get("new");
  const go = (search: string) =>
    window.history.replaceState(null, "", path + search);
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const school = view.side === "school";
        const open = view.orders.filter((item) => !item.closed);
        const term = query.trim().toLowerCase();
        const shown = view.orders.filter(
          (item) =>
            (filter === "All" || item.closed === (filter === "Closed")) &&
            (!vendor || item.vendor === vendor) &&
            (!term ||
              [item.title, item.number, item.company, item.forClass]
                .join(" ")
                .toLowerCase()
                .includes(term)),
        );
        const count = (...statuses: OrderStatus[]) =>
          view.orders.filter((item) => statuses.includes(item.status)).length;
        const sellers = view.vendors.filter((item) => item.active);
        const isPlacing = placing !== null && view.canManage;
        return (
          <div className="pk-stack">
            {!opened && !isPlacing && toast.element}
            <SampleNote client={client} />
            <div className="pk-stats">
              <Stat
                icon={Package}
                label={school ? "Waiting for the vendor" : "New orders"}
                value={count("Placed")}
                tone={count("Placed") ? "warn" : undefined}
              />
              <Stat
                icon={Truck}
                label="On the way"
                value={count("Dispatched", "Out for delivery")}
              />
              <Stat
                icon={PackageCheck}
                label={school ? "Delivered, to check" : "Delivered"}
                value={count("Delivered")}
                tone={school && count("Delivered") ? "warn" : undefined}
              />
              <Stat
                icon={IndianRupee}
                label="Value of open orders"
                value={rupees(open.reduce((sum, item) => sum + item.total, 0))}
              />
            </div>
            <Card
              title="Orders"
              icon={Package}
              actions={
                view.canManage && (
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={!sellers.length}
                    title={sellers.length ? undefined : "Add a vendor first"}
                    onClick={() => go("?new=")}
                  >
                    <Plus size={16} aria-hidden="true" /> Place an order
                  </button>
                )
              }
            >
              <div className="pk-toolbar vendor-toolbar">
                <div className="segmented" role="group" aria-label="Show">
                  {filters.map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={filter === item}
                      onClick={() => setFilter(item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
                {school && view.vendors.length > 1 && (
                  <label className="pk-select">
                    <span className="sr-only">Vendor</span>
                    <select
                      value={vendor}
                      onChange={(e) => setVendor(e.target.value)}
                    >
                      <option value="">All vendors</option>
                      {view.vendors.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.company}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="pk-search">
                  <Search size={15} aria-hidden="true" />
                  <span className="sr-only">Search orders</span>
                  <input
                    type="search"
                    placeholder="Search orders"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              <OrderTable
                orders={shown}
                side={view.side}
                hrefOf={(order) => path + "?order=" + order.id}
                empty={
                  view.orders.length
                    ? "No orders match."
                    : !school
                      ? "No orders yet. New orders from the school appear here."
                      : sellers.length
                        ? "No orders yet. Place your first order."
                        : "Add a vendor first, then place an order."
                }
              />
            </Card>
            <Modal open={!!opened} title="Order" onClose={() => go("")} wide>
              {opened && (
                <>
                  {toast.element}
                  <OrderDetail
                    key={opened}
                    id={opened}
                    client={client}
                    canMessage={view.canMessage}
                    busy={busy}
                    act={act}
                  />
                </>
              )}
            </Modal>
            <Modal
              open={isPlacing}
              title="Place an order"
              onClose={() => go("")}
              wide
            >
              {isPlacing && (
                <>
                  {toast.element}
                  <OrderForm
                    vendors={sellers}
                    categories={view.categories}
                    today={view.today}
                    chosen={placing ?? ""}
                    busy={busy}
                    onCancel={() => go("")}
                    onPlace={(input) =>
                      void act(
                        () => vendorsServer.place(input),
                        "Order placed. The vendor can see it now.",
                      ).then((ok) => {
                        if (!ok) return;
                        setFilter("Open");
                        go("");
                      })
                    }
                  />
                </>
              )}
            </Modal>
          </div>
        );
      }}
    </Gate>
  );
}

/* ---------- One order ---------- */

const route: OrderStatus[] = [
  "Placed",
  "Accepted",
  "Packed",
  "Dispatched",
  "Out for delivery",
  "Delivered",
  "Received",
];
const ending = new Set<OrderStatus>(["Declined", "Cancelled", "Refunded"]);

function OrderDetail({
  id,
  client,
  canMessage,
  busy,
  act,
}: {
  id: string;
  client: boolean;
  canMessage: boolean;
  busy: boolean;
  act: Act;
}) {
  const { role } = useDemo();
  const [loaded, setLoaded] = useState<VendorOrderDetail>();
  const [failure, setFailure] = useState("");
  const [status, setStatus] = useState<OrderStatus>();
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!client) return;
    let live = true;
    const load = () =>
      vendorsServer
        .order(id)
        .then((order) => {
          if (!live) return;
          setLoaded(order);
          setFailure("");
          // Opening it clears its "updated" mark. A support session may not.
          if (order.unseen && canMessage)
            void vendorsServer.seen(id).catch(() => {});
        })
        .catch((error: Error) => live && setFailure(error.message));
    void load();
    const stop = onVendorEvent((event) => {
      if (
        event.type === "ready" ||
        (event.type === "order" && event.order === id)
      )
        void load();
    });
    return () => {
      live = false;
      stop();
    };
  }, [id, client, canMessage]);

  const order = client ? loaded : sampleOrder(id, role);
  if (!order) return failure ? <Empty>{failure}</Empty> : loading;
  const reached = new Set(order.events.map((event) => event.status));
  const furthest = Math.max(
    ...route.map((step, index) => (reached.has(step) ? index : -1)),
  );
  // The vendor's next step is ready to send. The school picks its own, so an
  // order isn't closed by mistake before it has arrived.
  const usual =
    role === "vendor" || order.status === "Delivered"
      ? order.next[0]
      : undefined;
  const chosen = status && order.next.includes(status) ? status : usual;
  const update = (event: FormEvent) => {
    event.preventDefault();
    if (!chosen) return;
    void act(
      () => vendorsServer.move(id, chosen, note.trim()).then(setLoaded),
      "Marked " + chosen.toLowerCase() + ".",
    ).then((ok) => {
      if (!ok) return;
      setNote("");
      setStatus(undefined);
    });
  };
  return (
    <div className="pk-stack">
      <div className="vendor-order-head">
        <div>
          <h3>{order.title}</h3>
          <p className="pk-muted">
            {[order.number, order.company, order.forClass, order.category]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <Pill tone={statusTone[order.status]}>{order.status}</Pill>
      </div>

      <ol className="vendor-steps" aria-label="Progress">
        {route.map((step, index) => (
          <li
            key={step}
            data-state={
              index <= furthest
                ? "done"
                : ending.has(order.status)
                  ? "stopped"
                  : "todo"
            }
            aria-current={step === order.status ? "step" : undefined}
          >
            <span>
              {index <= furthest && <Check size={12} aria-hidden="true" />}
            </span>
            {step}
          </li>
        ))}
      </ol>

      {order.next.length > 0 && (
        <form className="pk-form vendor-update" onSubmit={update}>
          <label>
            New status
            <select
              required
              value={chosen ?? ""}
              onChange={(e) => setStatus(e.target.value as OrderStatus)}
            >
              {!usual && <option value="">Choose…</option>}
              {order.next.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            Note (optional)
            <input
              maxLength={300}
              placeholder={
                role === "vendor"
                  ? "e.g. Courier number, delivery time"
                  : "e.g. 2 books were missing"
              }
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <button
            type="submit"
            className={
              "button " +
              (chosen && ending.has(chosen)
                ? "pk-danger-button"
                : "button-primary")
            }
            disabled={busy}
          >
            {!chosen
              ? "Update status"
              : (ending.has(chosen) ? "Mark " : "Update to ") +
                chosen.toLowerCase()}
          </button>
        </form>
      )}

      <div className="table-scroll">
        <table className="pk-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Quantity</th>
              <th>Price</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>
                  {item.quantity.toLocaleString("en-IN")} {item.unit}
                </td>
                <td>{item.unitPrice ? rupees(item.unitPrice) : "—"}</td>
                <td>
                  {item.unitPrice
                    ? rupees(item.unitPrice * item.quantity)
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
          {order.total > 0 && (
            <tfoot>
              <tr>
                <th colSpan={3}>Total</th>
                <td>
                  <strong>{rupees(order.total)}</strong>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="pk-muted">
        Ordered by {order.createdBy} on {timeLabel(order.createdAt)}
        {order.expectedOn && " · Needed by " + dateLabel(order.expectedOn)}
        {order.late && " (late)"}
      </p>
      {order.notes && <p className="vendor-notes">{order.notes}</p>}

      <section>
        <h4>Updates</h4>
        <ul className="pk-list pk-list-compact">
          {[...order.events].reverse().map((event) => (
            <li key={event.id}>
              <span>
                <strong>{event.status}</strong>
                <small>
                  {event.by} ({event.byVendor ? "vendor" : "school"})
                  {event.note && " · " + event.note}
                </small>
              </span>
              <small>{timeLabel(event.at)}</small>
            </li>
          ))}
        </ul>
      </section>
      {canMessage && (
        <div className="pk-row">
          <span className="pk-spacer" />
          <Link
            className="button button-outline"
            href={
              roleHref(role, "vendor-messages") +
              "?vendor=" +
              order.vendor +
              "&order=" +
              order.id
            }
          >
            <MessagesSquare size={15} aria-hidden="true" />
            Message {role === "vendor" ? "the school" : order.company}
          </Link>
        </div>
      )}
    </div>
  );
}

/* ---------- Place an order ---------- */

type Line = {
  key: number;
  name: string;
  quantity: string;
  unit: string;
  unitPrice: string;
};
const line = (key: number): Line => ({
  key,
  name: "",
  quantity: "",
  unit: "pcs",
  unitPrice: "",
});

function OrderForm({
  vendors,
  categories,
  today,
  chosen,
  busy,
  onCancel,
  onPlace,
}: {
  vendors: Vendor[];
  categories: string[];
  today: string;
  chosen: string;
  busy: boolean;
  onCancel: () => void;
  onPlace: (input: OrderInput) => void;
}) {
  const { records } = useDemo();
  const first = vendors.find((item) => item.id === chosen) ?? vendors[0];
  const [form, setForm] = useState({
    vendor: first?.id ?? "",
    title: "",
    category: first?.category ?? "",
    forClass: "",
    expectedOn: "",
    notes: "",
  });
  const [lines, setLines] = useState([line(0)]);
  const set = (next: Partial<typeof form>) => setForm({ ...form, ...next });
  const change = (key: number, next: Partial<Line>) =>
    setLines(
      lines.map((item) => (item.key === key ? { ...item, ...next } : item)),
    );
  const total = lines.reduce(
    (sum, item) => sum + Number(item.quantity) * Number(item.unitPrice),
    0,
  );
  const grades = [...new Set(records.sections.map((item) => item.grade))];
  const place = (event: FormEvent) => {
    event.preventDefault();
    onPlace({
      ...form,
      items: lines.map((item) => ({
        name: item.name,
        quantity: Number(item.quantity),
        unit: item.unit,
        unitPrice: Number(item.unitPrice || 0),
      })),
    });
  };
  return (
    <form className="pk-form" onSubmit={place}>
      <div className="field-row">
        <label>
          Vendor
          <select
            required
            value={form.vendor}
            onChange={(e) =>
              set({
                vendor: e.target.value,
                category:
                  vendors.find((item) => item.id === e.target.value)
                    ?.category ?? form.category,
              })
            }
          >
            {vendors.map((item) => (
              <option key={item.id} value={item.id}>
                {item.company} ({item.category})
              </option>
            ))}
          </select>
        </label>
        <label>
          What is it for?
          <input
            required
            maxLength={120}
            placeholder="e.g. Books for Class 1"
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        </label>
      </div>
      <div className="field-row vendor-three">
        <label>
          Category
          <input
            maxLength={60}
            list="order-categories"
            value={form.category}
            onChange={(e) => set({ category: e.target.value })}
          />
          <datalist id="order-categories">
            {categories.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </label>
        <label>
          Class (optional)
          <input
            maxLength={60}
            list="order-classes"
            placeholder="e.g. Class 1"
            value={form.forClass}
            onChange={(e) => set({ forClass: e.target.value })}
          />
          <datalist id="order-classes">
            {grades.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </label>
        <label>
          Needed by (optional)
          <input
            type="date"
            min={today}
            value={form.expectedOn}
            onChange={(e) => set({ expectedOn: e.target.value })}
          />
        </label>
      </div>
      <fieldset className="vendor-lines">
        <legend>Items</legend>
        {lines.map((item, index) => (
          <div className="vendor-line" key={item.key}>
            <label>
              <span>Item</span>
              <input
                required
                maxLength={120}
                placeholder="e.g. English reader"
                aria-label={"Item " + (index + 1)}
                value={item.name}
                onChange={(e) => change(item.key, { name: e.target.value })}
              />
            </label>
            <label>
              <span>Quantity</span>
              <input
                required
                type="number"
                min={1}
                max={100000}
                step={1}
                aria-label={"Quantity of item " + (index + 1)}
                value={item.quantity}
                onChange={(e) => change(item.key, { quantity: e.target.value })}
              />
            </label>
            <label>
              <span>Unit</span>
              <input
                maxLength={20}
                aria-label={"Unit of item " + (index + 1)}
                value={item.unit}
                onChange={(e) => change(item.key, { unit: e.target.value })}
              />
            </label>
            <label>
              <span>Price each (₹)</span>
              <input
                type="number"
                min={0}
                step={1}
                aria-label={"Price of item " + (index + 1)}
                value={item.unitPrice}
                onChange={(e) =>
                  change(item.key, { unitPrice: e.target.value })
                }
              />
            </label>
            <button
              type="button"
              className="icon-button"
              aria-label={"Remove item " + (index + 1)}
              disabled={lines.length === 1}
              onClick={() =>
                setLines(lines.filter((other) => other.key !== item.key))
              }
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
        <div className="pk-row">
          <button
            type="button"
            className="button button-outline"
            disabled={lines.length >= 100}
            onClick={() =>
              setLines([...lines, line(lines[lines.length - 1].key + 1)])
            }
          >
            <Plus size={15} aria-hidden="true" /> Add item
          </button>
          <span className="pk-spacer" />
          <strong>Total {rupees(total)}</strong>
        </div>
      </fieldset>
      <label>
        Instructions (optional)
        <textarea
          maxLength={1000}
          placeholder="e.g. Deliver to the store room between 9 am and 1 pm."
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      <div className="pk-row">
        <span className="pk-spacer" />
        <button
          type="button"
          className="button button-outline"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button type="submit" className="button button-primary" disabled={busy}>
          Place order
        </button>
      </div>
    </form>
  );
}
