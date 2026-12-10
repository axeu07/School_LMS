"use client";

import { useState } from "react";
import { FormSteps } from "@/features/demo/form-steps";
import {
  BusFront,
  CircleCheck,
  Clock,
  DoorOpen,
  KeyRound,
  LogIn,
  LogOut,
  MessageCircle,
  Phone,
  Plus,
  QrCode as QrIcon,
  ScanLine,
  ShieldCheck,
  Trash2,
  UserCheck,
  UsersRound,
} from "lucide-react";
import {
  addDays,
  addPickupPerson,
  allowedCollectors,
  approvePickupPerson,
  cancelPass,
  checkIn,
  checkOut,
  createPass,
  dayStatus,
  removePickupPerson,
  riderOf,
  verifyPass,
  emptySchool,
  type GateMethod,
  type PickupPass,
  type PreschoolState,
} from "@/services/preschool-model";
import { updatePreschoolState } from "@/services/preschool-store";
import {
  issuedSecrets,
  loadServerPickup,
  pickupServer,
  useServerPickup,
} from "@/services/server-pickup";
import { useServerTransport } from "@/services/server-transport";
import { passWindowChoices } from "@/services/care/pickup-rules";
import { useModuleOn } from "@/features/demo/school-modules";
import {
  confirmAction,
  FormDialog,
  type FormConfig,
} from "@/features/demo/form-dialog";
import { formatDate } from "@/features/demo/format";
import {
  Avatar,
  Card,
  ClassFilter,
  Empty,
  Modal,
  Note,
  PhotoField,
  Pill,
  QrCode,
  Ready,
  Stat,
  dayLabel,
  friendlyTime,
  usePreschool,
  type Preschool,
} from "./ui";

export function PickupPage() {
  const p = usePreschool();
  const d = usePickupData(p);
  return (
    <Ready now={d.ready ? p.now : undefined}>
      {d.error ? (
        <Empty>{d.error}</Empty>
      ) : p.role === "parent" ? (
        <ParentPickup p={p} d={d} />
      ) : (
        <StaffPickup p={p} d={d} />
      )}
      {p.toast.element}
    </Ready>
  );
}

/**
 * Where the page's records come from. A demo school runs the browser model
 * (unchanged); a client school reads the server (4B.4) and every action is
 * a server command, with the school's own date and time.
 */
function usePickupData(p: Preschool) {
  const client = !p.browserRecords;
  const server = useServerPickup(client);
  const busOn = useModuleOn(p.role, "transport");
  const bus = useServerTransport(client && busOn);
  const view = server.view;
  const school = client
    ? {
        ...emptySchool,
        pickupPeople: view?.pickupPeople ?? [],
        passes: view?.passes ?? [],
        gate: view?.gate ?? [],
        vehicles: bus.view?.vehicles ?? [],
        routes: bus.view?.routes ?? [],
        riders: bus.view?.riders ?? [],
      }
    : p.school;
  /** The guardians and pickup people who may collect a child. */
  const collectors = (student: string) =>
    client
      ? [
          ...(view?.guardians ?? [])
            .filter((g) => g.student === student)
            .map((g) => ({
              id: g.id,
              student,
              name: g.name,
              relation: g.relation,
              photo: "",
              phone: "",
              status: "Approved" as const,
            })),
          ...school.pickupPeople.filter((item) => item.student === student),
        ]
      : allowedCollectors(school, p.records, student);
  const isGuardian = (id: string) =>
    client
      ? (view?.guardians ?? []).some((g) => g.id === id)
      : p.records.guardians.some((g) => g.id === id);
  /** Runs the demo command, or the server command for a client school. */
  const act = async (
    demo: (state: PreschoolState) => PreschoolState,
    remote: () => Promise<unknown>,
    success: string,
  ) => {
    if (!client) return p.act(demo, success);
    try {
      await remote();
      p.toast.show(success);
      return true;
    } catch (failure) {
      p.toast.show((failure as Error).message, "error");
      return false;
    }
  };
  return {
    client,
    ready: !client || !!view || !!server.error,
    error: server.error,
    view,
    school,
    today: view?.today ?? p.today,
    time: view?.time ?? p.time,
    collectors,
    isGuardian,
    act,
  };
}
type PickupData = ReturnType<typeof usePickupData>;

function statusTone(state: string) {
  return state === "In school"
    ? "good"
    : state === "Picked up"
      ? "info"
      : "muted";
}

/* ========================================================================
   Parent
   ======================================================================== */

function ParentPickup({ p, d }: { p: Preschool; d: PickupData }) {
  const child = p.data.child;
  const [adding, setAdding] = useState(false);
  const [passing, setPassing] = useState(false);
  const [full, setFull] = useState(false);
  if (!child) return <Empty>No children are linked to your account.</Empty>;
  const first = child.name.split(" ")[0];
  const today = d.today;
  const status = dayStatus(d.school, child.id, today);
  const people = d.school.pickupPeople.filter(
    (item) => item.student === child.id,
  );
  const passes = d.school.passes
    .filter((item) => item.student === child.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const active = passes.filter(
    (item) =>
      (item.status === "Active" || item.status === "Locked") &&
      item.date >= today,
  );
  // The last week by default; a client school's parent can open the
  // child's whole retained history.
  const dates = full
    ? [
        ...new Set(
          d.school.gate
            .filter((g) => g.student === child.id)
            .map((g) => g.date),
        ),
      ]
        .filter((date) => date < today)
        .sort()
        .reverse()
    : [1, 2, 3, 4, 5, 6, 7].map((back) => addDays(today, -back));
  const history = dates
    .map((date) => ({ date, ...dayStatus(d.school, child.id, date) }))
    .filter((row) => row.in || row.out)
    .slice(0, full ? undefined : 5);
  const bus = riderOf(d.school, child.id);

  return (
    <div className="pk-stack">
      <section className="pk-today" data-state={status.state}>
        <span className="pk-today-icon">
          {status.state === "In school" ? (
            <ShieldCheck size={26} aria-hidden="true" />
          ) : status.state === "Picked up" ? (
            <CircleCheck size={26} aria-hidden="true" />
          ) : (
            <Clock size={26} aria-hidden="true" />
          )}
        </span>
        <div>
          <small>Today · {formatDate(today)}</small>
          <h2>
            {status.state === "In school"
              ? first + " is safely in school"
              : status.state === "Picked up"
                ? first + " has been picked up"
                : first + " hasn't arrived yet"}
          </h2>
          <p>
            {status.in &&
              "Checked in at " +
                friendlyTime(status.in.time) +
                " · " +
                (status.in.method === "School bus"
                  ? "came by school bus"
                  : "dropped off by " + status.in.person)}
            {status.out &&
              " · Checked out at " +
                friendlyTime(status.out.time) +
                " by " +
                status.out.person +
                " (" +
                status.out.method +
                ")"}
            {!status.in &&
              (bus
                ? "Bus pickup at " +
                  bus.stop.name +
                  ", " +
                  friendlyTime(bus.stop.am) +
                  "."
                : "School opens at 8:30 am.")}
          </p>
        </div>
      </section>

      <Card
        icon={KeyRound}
        title="Someone else picking up?"
        subtitle={
          "Create a one-day pickup pass. The person shows its QR code or tells the OTP at the gate, and the school checks " +
          first +
          " out only after it matches."
        }
        actions={
          <button
            type="button"
            className="button button-primary"
            onClick={() => setPassing(true)}
          >
            <Plus size={15} aria-hidden="true" /> New pickup pass
          </button>
        }
      >
        {active.length ? (
          <div className="pk-passes">
            {active.map((pass) => (
              <PassCard
                key={pass.id}
                pass={pass}
                childName={first}
                schoolName={p.data.school.name}
                today={today}
                client={d.client}
                onCancel={() =>
                  confirmAction(
                    "Cancel the pickup pass for " + pass.name + "?",
                  ) &&
                  void d.act(
                    (state) => cancelPass(state, p.records, p.actor, pass.id),
                    () => pickupServer.cancelPass(pass.id),
                    "Pickup pass cancelled.",
                  )
                }
                onReissue={() =>
                  confirmAction(
                    "Make a new OTP and QR for " +
                      pass.name +
                      "? The old ones stop working.",
                  ) &&
                  void d.act(
                    (state) => state,
                    () => pickupServer.reissuePass(pass.id),
                    "New OTP and QR made. Share them again.",
                  )
                }
              />
            ))}
          </div>
        ) : (
          <Empty>No active pickup passes.</Empty>
        )}
        {passes.some((item) => item.status !== "Active") && (
          <ul className="pk-list pk-list-compact">
            {passes
              .filter((item) => item.status !== "Active")
              .slice(0, 4)
              .map((pass) => (
                <li key={pass.id}>
                  <span>
                    <strong>{pass.name}</strong> · {pass.relation}
                  </span>
                  <small>{formatDate(pass.date)}</small>
                  <Pill tone={pass.status === "Used" ? "good" : "muted"}>
                    {pass.status === "Used"
                      ? "Verified " +
                        (pass.usedAt
                          ? new Date(pass.usedAt).toTimeString().slice(0, 5)
                          : "")
                      : pass.status}
                  </Pill>
                </li>
              ))}
          </ul>
        )}
      </Card>

      <Card
        icon={UsersRound}
        title="People allowed to collect"
        subtitle="The gate staff compare the person with this photo before handing over your child."
        actions={
          <button
            type="button"
            className="button button-outline"
            onClick={() => setAdding(true)}
          >
            <Plus size={15} aria-hidden="true" /> Add person
          </button>
        }
      >
        <ul className="pk-people">
          {d
            .collectors(child.id)
            .filter((item) => !people.some((own) => own.id === item.id))
            .map((item) => (
              <li key={item.id}>
                <Avatar name={item.name} size={52} />
                <span className="pk-people-copy">
                  <strong>{item.name}</strong>
                  <small>{item.relation} · on the school record</small>
                </span>
                <Pill tone="good" icon={ShieldCheck}>
                  Guardian
                </Pill>
              </li>
            ))}
          {people.map((item) => (
            <li key={item.id}>
              <Avatar name={item.name} photo={item.photo} size={52} />
              <span className="pk-people-copy">
                <strong>{item.name}</strong>
                <small>
                  {item.relation} · {item.phone}
                </small>
              </span>
              {item.status === "Approved" ? (
                <Pill tone="good" icon={UserCheck}>
                  Approved
                </Pill>
              ) : (
                <Pill tone="warn" icon={Clock}>
                  Awaiting office approval
                </Pill>
              )}
              <button
                type="button"
                className="icon-button"
                aria-label={"Remove " + item.name}
                onClick={() =>
                  confirmAction(
                    "Remove " + item.name + " from the pickup list?",
                  ) &&
                  void d.act(
                    (state) =>
                      removePickupPerson(state, p.records, p.actor, item.id),
                    () => pickupServer.removePerson(item.id),
                    item.name + " removed from the pickup list.",
                  )
                }
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <Note>
          New people are approved by the school office after an ID check,
          usually within a day. Until then, use a pickup pass.
        </Note>
      </Card>

      <Card
        icon={DoorOpen}
        title="Gate log"
        subtitle="Drop-off and pickup times recorded at the gate."
        actions={
          d.client && !full ? (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setFull(true);
                void loadServerPickup("?from=2000-01-01", true);
              }}
            >
              Show full history
            </button>
          ) : undefined
        }
      >
        {history.length ? (
          <div className="table-scroll">
            <table className="pk-table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Arrived</th>
                  <th>Left</th>
                  <th>Collected by</th>
                </tr>
              </thead>
              <tbody>
                {history.map((row) => (
                  <tr key={row.date}>
                    <td>{dayLabel(row.date, today)}</td>
                    <td>{row.in ? friendlyTime(row.in.time) : "—"}</td>
                    <td>{row.out ? friendlyTime(row.out.time) : "—"}</td>
                    <td>
                      {row.out ? row.out.person + " · " + row.out.method : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No gate records yet.</Empty>
        )}
      </Card>

      <AddPersonDialog
        open={adding}
        onClose={() => setAdding(false)}
        onSave={(input) =>
          void d
            .act(
              (state) =>
                addPickupPerson(state, p.records, p.actor, {
                  ...input,
                  student: child.id,
                }),
              () => pickupServer.addPerson({ ...input, student: child.id }),
              input.name + " added. The office will approve them shortly.",
            )
            .then((ok) => ok && setAdding(false))
        }
        onError={(message) => p.toast.show(message, "error")}
      />
      <PassDialog
        open={passing}
        today={today}
        onClose={() => setPassing(false)}
        onSave={(input) =>
          void d
            .act(
              (state) =>
                createPass(
                  state,
                  p.records,
                  p.actor,
                  { ...input, student: child.id },
                  today,
                  p.iso,
                ),
              () => pickupServer.createPass({ ...input, student: child.id }),
              "Pickup pass created. Share the QR code or OTP with " +
                input.name +
                (d.client ? " now: they're shown only this once." : "."),
            )
            .then((ok) => ok && setPassing(false))
        }
      />
    </div>
  );
}

function PassCard({
  pass,
  childName,
  schoolName,
  today,
  client,
  onCancel,
  onReissue,
}: {
  pass: PickupPass;
  childName: string;
  schoolName: string;
  today: string;
  client: boolean;
  onCancel: () => void;
  onReissue: () => void;
}) {
  // A client school's secrets exist only in the response that issued them.
  const issued = client ? issuedSecrets(pass.id) : undefined;
  const otp = client ? (issued?.otp ?? "") : pass.otp;
  const code = client ? (issued?.code ?? "") : pass.code;
  const qr = client ? (issued?.qr ?? "") : pass.code;
  const share =
    schoolName +
    " pickup pass for " +
    childName +
    " on " +
    formatDate(pass.date) +
    " at " +
    friendlyTime(pass.time) +
    ". OTP: " +
    otp +
    ". Pass code: " +
    code +
    ". Show this at the school gate with a photo ID.";
  const locked = pass.status === "Locked";
  return (
    <article className="pk-pass">
      {qr ? (
        <QrCode text={qr} size={150} />
      ) : (
        <span className="pk-qr pk-muted" style={{ width: 150, height: 150 }}>
          {locked ? "Locked" : "Shown once"}
        </span>
      )}
      <div className="pk-pass-copy">
        <Pill tone="accent" icon={QrIcon}>
          {dayLabel(pass.date, today)} · {friendlyTime(pass.time)}
        </Pill>
        <h3>{pass.name}</h3>
        <p>
          {pass.relation} · {pass.phone}
        </p>
        {otp ? (
          <>
            <div
              className="pk-otp"
              aria-label={"OTP " + otp.split("").join(" ")}
            >
              {otp.split("").map((digit, index) => (
                <span key={index}>{digit}</span>
              ))}
            </div>
            <small>
              OTP · pass code <code>{code}</code>
            </small>
          </>
        ) : (
          <p className="pk-muted">
            {locked
              ? "Locked after too many wrong codes. The school office can unlock it."
              : "The OTP and QR were shown once, when the pass was made. Lost them? Make new ones."}
          </p>
        )}
        {pass.note && <p className="pk-muted">“{pass.note}”</p>}
        <div className="pk-row">
          {otp ? (
            <a
              className="button button-outline"
              href={"https://wa.me/?text=" + encodeURIComponent(share)}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle size={15} aria-hidden="true" /> Share on WhatsApp
            </a>
          ) : (
            client &&
            !locked && (
              <button
                type="button"
                className="button button-outline"
                onClick={onReissue}
              >
                <KeyRound size={15} aria-hidden="true" /> New OTP and QR
              </button>
            )
          )}
          <button type="button" className="text-button" onClick={onCancel}>
            Cancel pass
          </button>
        </div>
      </div>
    </article>
  );
}

function AddPersonDialog({
  open,
  onClose,
  onSave,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (input: {
    name: string;
    relation: string;
    phone: string;
    photo: string;
  }) => void;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState({
    name: "",
    relation: "",
    phone: "",
    photo: "",
  });
  return (
    <Modal
      open={open}
      title="Add a person to the pickup list"
      onClose={() => {
        setForm({ name: "", relation: "", phone: "", photo: "" });
        onClose();
      }}
    >
      <form
        className="pk-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(form);
        }}
      >
        <PhotoField
          value={form.photo}
          name={form.name}
          onChange={(photo) => setForm({ ...form, photo })}
          onError={onError}
        />
        <label>
          Full name
          <input
            required
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </label>
        <div className="field-row">
          <label>
            Relation to child
            <input
              required
              placeholder="e.g. Grandfather"
              value={form.relation}
              onChange={(event) =>
                setForm({ ...form, relation: event.target.value })
              }
            />
          </label>
          <label>
            Mobile number
            <input
              required
              inputMode="tel"
              placeholder="98765 43210"
              value={form.phone}
              onChange={(event) =>
                setForm({ ...form, phone: event.target.value })
              }
            />
          </label>
        </div>
        <p className="field-hint">
          A clear face photo helps the gate staff. They will also check a photo
          ID the first time.
        </p>
        <div className="academic-toolbar">
          <button
            type="button"
            className="button button-outline"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="button button-primary">
            Send for approval
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PassDialog({
  open,
  today,
  onClose,
  onSave,
}: {
  open: boolean;
  today: string;
  onClose: () => void;
  onSave: (input: {
    name: string;
    relation: string;
    phone: string;
    date: string;
    time: string;
    note: string;
  }) => void;
}) {
  const blank = {
    name: "",
    relation: "",
    phone: "",
    date: today,
    time: "13:30",
    note: "",
  };
  const [form, setForm] = useState(blank);
  const set = (patch: Partial<typeof blank>) => setForm({ ...form, ...patch });
  return (
    <Modal
      open={open}
      title="New pickup pass"
      onClose={() => {
        setForm(blank);
        onClose();
      }}
    >
      <form
        className="pk-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(form);
        }}
      >
        <FormSteps
          steps={[
            {
              title: "Person",
              content: (
                <>
                  <label>
                    Who is picking up?
                    <input
                      required
                      value={form.name}
                      onChange={(e) => set({ name: e.target.value })}
                    />
                  </label>
                  <div className="field-row">
                    <label>
                      Relation
                      <input
                        required
                        placeholder="e.g. Aunt"
                        value={form.relation}
                        onChange={(e) => set({ relation: e.target.value })}
                      />
                    </label>
                    <label>
                      Their mobile
                      <input
                        required
                        inputMode="tel"
                        value={form.phone}
                        onChange={(e) => set({ phone: e.target.value })}
                      />
                    </label>
                  </div>
                </>
              ),
            },
            {
              title: "When",
              content: (
                <>
                  <div className="field-row">
                    <label>
                      Date
                      <input
                        type="date"
                        required
                        min={today}
                        max={addDays(today, 7)}
                        value={form.date}
                        onChange={(e) => set({ date: e.target.value })}
                      />
                    </label>
                    <label>
                      Pickup time
                      <input
                        type="time"
                        required
                        value={form.time}
                        onChange={(e) => set({ time: e.target.value })}
                      />
                    </label>
                  </div>
                  <label>
                    Note for the teacher (optional)
                    <input
                      maxLength={200}
                      value={form.note}
                      onChange={(e) => set({ note: e.target.value })}
                    />
                  </label>
                  <p className="field-hint">
                    We&apos;ll create a QR pass and a 6-digit OTP. The pass
                    works once, on the chosen day only, around the pickup time.
                    The person also shows a photo ID at the gate.
                  </p>
                </>
              ),
            },
          ]}
          cancel={
            <button
              type="button"
              className="button button-outline"
              onClick={onClose}
            >
              Cancel
            </button>
          }
          actions={
            <button type="submit" className="button button-primary">
              Create pass
            </button>
          }
        />
      </form>
    </Modal>
  );
}

/* ========================================================================
   Teacher & office: the gate board
   ======================================================================== */

function StaffPickup({ p, d }: { p: Preschool; d: PickupData }) {
  const [section, setSection] = useState(
    p.role === "teacher" ? (p.sections[0]?.id ?? "all") : "all",
  );
  const [checkingIn, setCheckingIn] = useState<string>();
  const [checkingOut, setCheckingOut] = useState<string>();
  const [form, setForm] = useState<FormConfig>();
  const office = p.role === "school-admin";
  const roster = p.children
    .filter((child) => section === "all" || child.section === section)
    .map((child) => ({
      child,
      status: dayStatus(d.school, child.id, d.today),
    }));
  const count = (state: string) =>
    roster.filter((row) => row.status.state === state).length;
  const ids = new Set(roster.map((row) => row.child.id));
  const passesToday = d.school.passes.filter(
    (item) => item.date === d.today && ids.has(item.student),
  );
  const pending = d.school.pickupPeople.filter(
    (item) => item.status === "Pending approval" && ids.has(item.student),
  );
  const nameOf = (id: string) =>
    p.children.find((child) => child.id === id)?.name ?? "Child";
  const inChild = roster.find((row) => row.child.id === checkingIn)?.child;
  const outChild = roster.find((row) => row.child.id === checkingOut)?.child;

  return (
    <div className="pk-stack">
      <div className="pk-toolbar">
        <ClassFilter
          value={section}
          onChange={setSection}
          sections={p.sections}
        />
        <span className="pk-spacer" />
        {d.client && office && d.view && (
          <button
            type="button"
            className="button button-outline"
            onClick={() =>
              setForm({
                title: "Pickup pass window",
                description:
                  "A pass works on its own day only, this long either side of its pickup time.",
                fields: [
                  {
                    name: "window",
                    label: "Window",
                    type: "select",
                    options: passWindowChoices.map((value) => ({
                      value: String(value),
                      label: "± " + value + " minutes",
                    })),
                  },
                ],
                values: {
                  window: String(d.view!.settings.passWindowMinutes),
                },
                onSubmit: async (data) => {
                  await pickupServer.saveWindow(Number(data.get("window")));
                  p.toast.show("Pass window saved.");
                },
              })
            }
          >
            Pass window ± {d.view.settings.passWindowMinutes} min
          </button>
        )}
        <Pill tone="info" icon={Clock}>
          {formatDate(d.today)} · {friendlyTime(d.time)}
        </Pill>
      </div>
      <div className="pk-stats">
        <Stat
          icon={ShieldCheck}
          label="In school now"
          value={count("In school")}
          tone="good"
        />
        <Stat icon={LogOut} label="Picked up" value={count("Picked up")} />
        <Stat
          icon={Clock}
          label="Not arrived"
          value={count("Not arrived")}
          tone={count("Not arrived") ? "warn" : undefined}
        />
        <Stat
          icon={KeyRound}
          label="Pickup passes today"
          value={passesToday.length}
        />
      </div>

      {passesToday.length > 0 && (
        <Card
          icon={KeyRound}
          title="Someone else is collecting today"
          subtitle="Check a photo ID, then scan the QR pass or ask for the 6-digit OTP."
        >
          <ul className="pk-list">
            {passesToday.map((pass) => (
              <li key={pass.id}>
                <Avatar name={pass.name} size={36} />
                <span>
                  <strong>
                    {pass.name} → {nameOf(pass.student)}
                  </strong>
                  <small>
                    {pass.relation} · {pass.phone} · expected{" "}
                    {friendlyTime(pass.time)}
                    {pass.note && " · “" + pass.note + "”"}
                  </small>
                </span>
                <Pill
                  tone={
                    pass.status === "Used"
                      ? "good"
                      : pass.status === "Active"
                        ? "accent"
                        : pass.status === "Locked"
                          ? "warn"
                          : "muted"
                  }
                >
                  {pass.status === "Used"
                    ? "Verified · " + pass.verifiedBy
                    : pass.status}
                </Pill>
                {d.client && office && pass.status === "Locked" && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      setForm({
                        title: "Unlock the pass for " + pass.name,
                        description:
                          "Unlock only after confirming with the parent. The reason is kept in the audit log.",
                        submitLabel: "Unlock",
                        fields: [{ name: "reason", label: "Reason" }],
                        onSubmit: async (data) => {
                          await pickupServer.unlockPass(
                            pass.id,
                            String(data.get("reason") ?? ""),
                          );
                          p.toast.show("Pass unlocked.");
                        },
                      })
                    }
                  >
                    Unlock
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {p.role === "school-admin" && pending.length > 0 && (
        <Card
          icon={UserCheck}
          title="Waiting for approval"
          subtitle="People parents added to a pickup list. Check their photo ID before approving."
        >
          <ul className="pk-list">
            {pending.map((person) => (
              <li key={person.id}>
                <Avatar name={person.name} photo={person.photo} size={36} />
                <span>
                  <strong>{person.name}</strong>
                  <small>
                    {person.relation} of {nameOf(person.student)} ·{" "}
                    {person.phone}
                  </small>
                </span>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() =>
                    void d.act(
                      (state) =>
                        approvePickupPerson(
                          state,
                          p.records,
                          p.actor,
                          person.id,
                        ),
                      () => pickupServer.approvePerson(person.id),
                      person.name + " approved for pickup.",
                    )
                  }
                >
                  Approve
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        icon={DoorOpen}
        title="Gate board"
        subtitle="Check children in as they arrive, and out when they are collected."
      >
        <div className="table-scroll">
          <table className="pk-table pk-gate">
            <thead>
              <tr>
                <th>Child</th>
                <th>Status</th>
                <th>Arrived</th>
                <th>Left</th>
                <th>
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {roster.map(({ child, status }) => (
                <tr key={child.id}>
                  <td>
                    <span className="pk-cell-person">
                      <Avatar name={child.name} size={34} />
                      <span>
                        <strong>{child.name}</strong>
                        <small>{child.sectionLabel}</small>
                      </span>
                    </span>
                  </td>
                  <td>
                    <Pill tone={statusTone(status.state)}>{status.state}</Pill>
                  </td>
                  <td>
                    {status.in ? (
                      <span className="pk-cell-time">
                        {friendlyTime(status.in.time)}
                        <small>
                          {status.in.method === "School bus"
                            ? "Bus"
                            : status.in.person}
                        </small>
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    {status.out ? (
                      <span className="pk-cell-time">
                        {friendlyTime(status.out.time)}
                        <small>
                          {status.out.person} · {status.out.method}
                        </small>
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="pk-cell-action">
                    {d.client && office && (status.out ?? status.in) && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          const row = (status.out ?? status.in)!;
                          setForm({
                            title:
                              "Correct " +
                              child.name +
                              "'s " +
                              (row.kind === "in" ? "check-in" : "check-out"),
                            description:
                              "The original record is kept; this correction replaces it in the log.",
                            submitLabel: "Save correction",
                            fields: [
                              { name: "time", label: "Time", type: "time" },
                              { name: "person", label: "Who" },
                              {
                                name: "voided",
                                label:
                                  "This record was a mistake (remove it from the log)",
                                type: "checkbox",
                                required: false,
                              },
                              {
                                name: "reason",
                                label: "Reason",
                                type: "textarea",
                              },
                            ],
                            values: { time: row.time, person: row.person },
                            onSubmit: async (data) => {
                              await pickupServer.correct(row.id, {
                                reason: String(data.get("reason") ?? ""),
                                time: String(data.get("time") ?? row.time),
                                person: String(
                                  data.get("person") ?? row.person,
                                ),
                                voided: data.get("voided") === "on",
                              });
                              p.toast.show("Gate record corrected.");
                            },
                          });
                        }}
                      >
                        Correct
                      </button>
                    )}
                    {status.state === "Not arrived" && (
                      <button
                        type="button"
                        className="button button-outline"
                        onClick={() => setCheckingIn(child.id)}
                      >
                        <LogIn size={15} aria-hidden="true" /> Check in
                      </button>
                    )}
                    {status.state === "In school" && (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => setCheckingOut(child.id)}
                      >
                        <LogOut size={15} aria-hidden="true" /> Check out
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={!!inChild}
        title={inChild ? "Check in " + inChild.name : ""}
        onClose={() => setCheckingIn(undefined)}
      >
        {inChild && (
          <CheckInForm
            p={p}
            d={d}
            student={inChild.id}
            onDone={() => setCheckingIn(undefined)}
          />
        )}
      </Modal>
      <Modal
        open={!!outChild}
        title={outChild ? "Check out " + outChild.name : ""}
        onClose={() => setCheckingOut(undefined)}
        wide
      >
        {outChild && (
          <CheckOutForm
            p={p}
            d={d}
            student={outChild.id}
            name={outChild.name}
            onDone={() => setCheckingOut(undefined)}
          />
        )}
      </Modal>
      <FormDialog config={form} onClose={() => setForm(undefined)} />
    </div>
  );
}

function CheckInForm({
  p,
  d,
  student,
  onDone,
}: {
  p: Preschool;
  d: PickupData;
  student: string;
  onDone: () => void;
}) {
  const people = d
    .collectors(student)
    .filter((item) => item.status === "Approved");
  const bus = riderOf(d.school, student);
  const options = [
    ...people.map((item) => ({
      key: item.id,
      label: item.name + " (" + item.relation + ")",
      method: (d.isGuardian(item.id)
        ? "Parent"
        : "Authorised person") as GateMethod,
      person: item.name,
    })),
    ...(bus
      ? [
          {
            key: "bus",
            label: bus.vehicle.label + " · " + bus.vehicle.number,
            method: "School bus" as GateMethod,
            person: "Bus attendant",
          },
        ]
      : []),
  ];
  const [choice, setChoice] = useState(options[0]?.key ?? "");
  const picked = options.find((item) => item.key === choice);
  return (
    <form
      className="pk-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!picked) return;
        void d
          .act(
            (state) =>
              checkIn(
                state,
                p.records,
                p.actor,
                student,
                picked.person,
                picked.method,
                p.today,
                p.time,
              ),
            () =>
              pickupServer.checkIn({
                student,
                method: picked.method,
                collector: picked.key === "bus" ? undefined : picked.key,
              }),
            "Checked in at " +
              friendlyTime(d.time) +
              ". Parents have been notified.",
          )
          .then((ok) => ok && onDone());
      }}
    >
      <fieldset className="pk-choice-list">
        <legend>Who dropped the child off?</legend>
        {options.map((item) => (
          <label key={item.key} className="pk-choice">
            <input
              type="radio"
              name="dropoff"
              checked={choice === item.key}
              onChange={() => setChoice(item.key)}
            />
            {item.key === "bus" ? (
              <span className="pk-avatar pk-avatar-icon">
                <BusFront size={18} aria-hidden="true" />
              </span>
            ) : (
              <Avatar name={item.person} size={36} />
            )}
            <span>{item.label}</span>
          </label>
        ))}
      </fieldset>
      <p className="field-hint">
        Time recorded: {friendlyTime(d.time)}
        {d.client ? " (the school's clock)" : ""}. The parent gets an “arrived
        safely” notification.
      </p>
      <div className="academic-toolbar">
        <button
          type="button"
          className="button button-outline"
          onClick={onDone}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="button button-primary"
          disabled={!picked}
        >
          <LogIn size={15} aria-hidden="true" /> Check in
        </button>
      </div>
    </form>
  );
}

function CheckOutForm({
  p,
  d,
  student,
  name,
  onDone,
}: {
  p: Preschool;
  d: PickupData;
  student: string;
  name: string;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"list" | "pass">("list");
  const [chosen, setChosen] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [secret, setSecret] = useState("");
  const [idChecked, setIdChecked] = useState(false);
  const [error, setError] = useState("");
  /** Errors stay inside the dialog, where the gate staff are looking. */
  const attempt = async (
    change: Parameters<typeof updatePreschoolState>[0],
    remote: () => Promise<unknown>,
    success: string,
  ) => {
    try {
      if (d.client) await remote();
      else updatePreschoolState(change);
      p.toast.show(success);
      onDone();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  const people = d.collectors(student);
  const pass = d.school.passes.find(
    (item) =>
      item.student === student &&
      item.date === d.today &&
      (item.status === "Active" || item.status === "Locked"),
  );
  const first = name.split(" ")[0];
  return (
    <div className="pk-form">
      <div
        className="pk-segment pk-segment-wide"
        role="group"
        aria-label="How is the child being collected?"
      >
        <button
          type="button"
          aria-pressed={mode === "list"}
          onClick={() => setMode("list")}
        >
          <UsersRound size={15} aria-hidden="true" /> Pickup list
        </button>
        <button
          type="button"
          aria-pressed={mode === "pass"}
          onClick={() => setMode("pass")}
        >
          <ScanLine size={15} aria-hidden="true" /> OTP or QR pass
          {pass && (
            <span className="pk-dot" aria-label="A pass is active today" />
          )}
        </button>
      </div>
      {mode === "list" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void attempt(
              (state) =>
                checkOut(
                  state,
                  p.records,
                  p.actor,
                  student,
                  chosen,
                  p.today,
                  p.time,
                ),
              () =>
                pickupServer.checkOut({
                  student,
                  collector: chosen,
                  idChecked: confirmed,
                }),
              first + " checked out. Parents have been notified.",
            );
          }}
          className="pk-form"
        >
          <p className="field-hint">
            Match the person in front of you with their photo, then confirm.
          </p>
          <div className="pk-collectors">
            {people.map((item) => (
              <label
                key={item.id}
                className="pk-collector"
                data-pending={item.status !== "Approved" ? "" : undefined}
              >
                <input
                  type="radio"
                  name="collector"
                  value={item.id}
                  checked={chosen === item.id}
                  onChange={() => {
                    setChosen(item.id);
                    setConfirmed(false);
                  }}
                />
                <Avatar name={item.name} photo={item.photo} size={64} />
                <strong>{item.name}</strong>
                <small>{item.relation}</small>
                {item.status !== "Approved" && (
                  <Pill tone="warn">Not approved</Pill>
                )}
              </label>
            ))}
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={!chosen}
            />
            I have matched this person with their photo.
          </label>
          <div className="academic-toolbar">
            <button
              type="button"
              className="button button-outline"
              onClick={onDone}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button button-primary"
              disabled={!chosen || !confirmed}
            >
              <LogOut size={15} aria-hidden="true" /> Hand over {first}
            </button>
          </div>
        </form>
      ) : (
        <form
          className="pk-form"
          onSubmit={(event) => {
            event.preventDefault();
            void attempt(
              (state) =>
                verifyPass(
                  state,
                  p.records,
                  p.actor,
                  student,
                  secret,
                  p.today,
                  p.iso,
                  p.time,
                ),
              () => pickupServer.verify({ student, secret, idChecked }),
              "Pass verified. " + first + " checked out.",
            );
          }}
        >
          {pass ? (
            <div className="pk-expected">
              <Avatar name={pass.name} size={44} />
              <span>
                <strong>Expected: {pass.name}</strong>
                <small>
                  {pass.relation} · {pass.phone} · around{" "}
                  {friendlyTime(pass.time)}
                </small>
              </span>
            </div>
          ) : (
            <Note>
              No pass for {first} today. Any code entered will be rejected.
            </Note>
          )}
          <label>
            OTP or pass code
            <input
              autoFocus
              value={secret}
              onChange={(event) => {
                setSecret(event.target.value);
                setError("");
              }}
              placeholder="6-digit OTP, or scan the QR pass"
              autoComplete="off"
            />
            <span className="field-hint">
              <ScanLine size={13} aria-hidden="true" /> The gate QR scanner
              types the pass code here automatically.
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={idChecked}
              onChange={(event) => setIdChecked(event.target.checked)}
            />
            I have checked this person&apos;s photo ID against the pass.
          </label>
          <div className="academic-toolbar">
            <button
              type="button"
              className="button button-outline"
              onClick={onDone}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button button-primary"
              disabled={!secret.trim() || !idChecked}
            >
              <ShieldCheck size={15} aria-hidden="true" /> Verify & hand over
            </button>
          </div>
          {pass && !d.client && (
            <p className="pk-demo-hint">
              Demo: the OTP is <code>{pass.otp}</code> and the pass code is{" "}
              <code>{pass.code}</code>.
            </p>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <p className="pk-muted">
        <Phone size={13} aria-hidden="true" /> Unsure? Call the parent before
        handing over the child.
      </p>
    </div>
  );
}
