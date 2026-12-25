"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Globe,
  KeyRound,
  Mail,
  MailCheck,
  MailX,
  PhoneCall,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  StickyNote,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { useDemo } from "@/features/demo/demo-context";
import { roleHref } from "@/features/demo/navigation";
import { Card, Empty, Modal, Note, Pill, Stat } from "@/features/preschool/ui";
import {
  crmServer,
  useCrmLeads,
  useCrmNewsletter,
  useCrmOverview,
  useCrmSettings,
  type ContactView,
  type CrmSettingsView,
  type LeadInput,
  type LeadRow,
  type SettingsInput,
} from "@/services/server-crm";
import {
  sampleContact,
  sampleLeadsView,
  sampleNewsletter,
  sampleOverview,
  sampleSettings,
} from "./crm-demo";
import {
  Gate,
  SampleNote,
  channelLabel,
  dateLabel,
  intentLabel,
  jobStatus,
  releaseLabel,
  sourceLabel,
  stageTone,
  subscriberStatus,
  timeLabel,
  useAct,
  useCan,
  useCrmSource,
} from "./crm-kit";

const closedStages = new Set(["Closed", "Paid"]);
const overdue = (lead: { nextActionDue: string; stage: string }) =>
  !!lead.nextActionDue &&
  !closedStages.has(lead.stage) &&
  new Date(lead.nextActionDue).getTime() < Date.now();

/* ---------- Overview ---------- */

export function CrmOverviewPage() {
  const { role } = useDemo();
  const { client, view, error } = useCrmSource(useCrmOverview, sampleOverview);
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const most = Math.max(1, ...view.leads.byStage.map((row) => row.count));
        const setup: { text: string; slug: string }[] = [];
        if (!view.websiteUrl) setup.push({ text: "Add the website address", slug: "crm-settings" });
        if (!view.siteKeys) setup.push({ text: "Create a website key", slug: "crm-settings" });
        if (view.contactsToReview)
          setup.push({ text: view.contactsToReview + " contact(s) to check: email and phone match different people", slug: "crm-leads" });
        if (view.leads.unassigned)
          setup.push({ text: view.leads.unassigned + " open lead(s) with no owner", slug: "crm-leads" });
        if (view.emails.needAttention)
          setup.push({ text: view.emails.needAttention + " email(s) failed or need checking", slug: "crm-newsletter" });
        if (view.emails.waiting)
          setup.push({ text: view.emails.waiting + " email(s) waiting (wording, reveal or settings)", slug: "crm-newsletter" });
        return (
          <div className="pk-stack">
            <SampleNote client={client} />
            <div className="pk-row">
              <Pill tone={view.releaseStage === "soft-launch" ? "warn" : "good"} icon={Globe}>
                {releaseLabel[view.releaseStage] ?? view.releaseStage}
              </Pill>
              {view.releaseStage === "soft-launch" && (
                <span className="pk-muted">
                  Emails and website replies don&apos;t name the school type until the reveal.
                </span>
              )}
            </div>
            <div className="pk-stats">
              <Stat icon={Users} label="Open leads" value={view.leads.total} hint={view.leads.newThisWeek + " new this week"} />
              <Stat
                icon={CalendarClock}
                label="Follow-ups due"
                value={view.leads.followUpsDue}
                tone={view.leads.followUpsDue ? "warn" : "good"}
              />
              <Stat icon={MailCheck} label="Subscribers" value={view.subscribers.confirmed} hint={view.subscribers.pending + " waiting for confirmation"} />
              <Stat
                icon={AlertTriangle}
                label="Emails needing attention"
                value={view.emails.needAttention}
                tone={view.emails.needAttention ? "warn" : "good"}
              />
            </div>
            <div className="pk-columns crm-columns">
              <Card title="Leads by stage" icon={Users}>
                <ul className="crm-bars">
                  {view.leads.byStage.map((row) => (
                    <li key={row.stage}>
                      <span>{row.stage}</span>
                      <span className="crm-bar" aria-hidden="true">
                        <span style={{ width: (row.count / most) * 100 + "%" }} data-tone={stageTone[row.stage]} />
                      </span>
                      <strong>{row.count}</strong>
                    </li>
                  ))}
                </ul>
              </Card>
              <Card title="To do" icon={CheckCircle2}>
                {setup.length ? (
                  <ul className="pk-list">
                    {setup.map((item) => (
                      <li key={item.text}>
                        <AlertTriangle size={16} aria-hidden="true" className="crm-warn-icon" />
                        <span>{item.text}</span>
                        <Link className="button button-outline" href={roleHref(role, item.slug)}>
                          Open
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>Nothing waiting.</Empty>
                )}
              </Card>
            </div>
          </div>
        );
      }}
    </Gate>
  );
}

/* ---------- Leads ---------- */

const blankLead: LeadInput = {
  name: "",
  email: "",
  phone: "",
  preferredChannel: "email",
  intent: "visit",
  source: "phone",
  programme: "",
  ageBand: "",
  note: "",
  owner: "",
};

export function CrmLeadsPage() {
  const { client, view, error } = useCrmSource(useCrmLeads, sampleLeadsView);
  const can = useCan();
  const manage = can("crm.manage");
  const { toast, busy, act } = useAct(client);
  const [stage, setStage] = useState("open");
  const [owner, setOwner] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<LeadInput | null>(null);
  const [step, setStep] = useState(1);
  const [openLead, setOpenLead] = useState<string | null>(null);

  return (
    <Gate view={view} error={error}>
      {(view) => {
        const needle = query.trim().toLowerCase();
        const rows = view.leads.filter(
          (lead) =>
            (stage === "all" ||
              (stage === "open" ? !closedStages.has(lead.stage) && lead.stage !== "Waitlisted" : lead.stage === stage)) &&
            (!owner || (owner === "none" ? !lead.owner : lead.owner === owner)) &&
            (!needle ||
              [lead.name, lead.email, lead.phone, lead.programme].some((value) => value.toLowerCase().includes(needle))),
        );
        const set = (next: Partial<LeadInput>) => setAdding((current) => current && { ...current, ...next });
        const submit = (event: FormEvent) => {
          event.preventDefault();
          if (!adding) return;
          if (step === 1) return setStep(2);
          void act(async () => {
            const made = await crmServer.addLead({ ...adding, owner: adding.owner || undefined });
            if (made.lead) setOpenLead(made.lead);
          }, "Lead added.").then((ok) => ok && setAdding(null));
        };
        return (
          <div className="pk-stack">
            {!adding && !openLead && toast.element}
            <SampleNote client={client} />
            <Card
              title="Leads"
              icon={Users}
              subtitle="Enquiries from the website, phone and visits. Newsletter subscribers are not leads."
              actions={
                manage && (
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => {
                      setStep(1);
                      setAdding({ ...blankLead });
                    }}
                  >
                    <Plus size={16} aria-hidden="true" /> Add lead
                  </button>
                )
              }
            >
              <div className="pk-toolbar crm-filters">
                <label className="pk-select">
                  <span className="crm-hidden">Stage</span>
                  <select value={stage} onChange={(e) => setStage(e.target.value)}>
                    <option value="open">Open leads</option>
                    <option value="all">All stages</option>
                    {view.stages.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="pk-select">
                  <span className="crm-hidden">Owner</span>
                  <select value={owner} onChange={(e) => setOwner(e.target.value)}>
                    <option value="">Everyone</option>
                    <option value="none">No owner</option>
                    {view.team.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="pk-search">
                  <Search size={16} aria-hidden="true" />
                  <span className="crm-hidden">Search</span>
                  <input
                    type="search"
                    placeholder="Name, email or phone"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              {rows.length ? (
                <div className="table-scroll">
                  <table className="pk-table crm-table">
                    <thead>
                      <tr>
                        <th>Person</th>
                        <th>Asked for</th>
                        <th>Stage</th>
                        <th>Owner</th>
                        <th>Next step</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((lead) => (
                        <LeadLine key={lead.id} lead={lead} onOpen={() => setOpenLead(lead.id)} />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No leads match.</Empty>
              )}
            </Card>

            <Modal open={!!adding} title={step === 1 ? "Add lead: the person" : "Add lead: the enquiry"} onClose={() => setAdding(null)} wide>
              {adding && (
                <form className="pk-form" onSubmit={submit}>
                  {toast.element}
                  <p className="pk-muted">Step {step} of 2</p>
                  {step === 1 ? (
                    <>
                      <label>
                        Name
                        <input required maxLength={120} value={adding.name} onChange={(e) => set({ name: e.target.value })} />
                      </label>
                      <div className="field-row">
                        <label>
                          Email
                          <input type="email" maxLength={254} value={adding.email} onChange={(e) => set({ email: e.target.value })} />
                        </label>
                        <label>
                          Phone
                          <input type="tel" maxLength={24} value={adding.phone} onChange={(e) => set({ phone: e.target.value })} />
                        </label>
                      </div>
                      <label>
                        Best way to reach them
                        <select value={adding.preferredChannel} onChange={(e) => set({ preferredChannel: e.target.value })}>
                          {view.channels.map((item) => (
                            <option key={item} value={item}>
                              {channelLabel[item] ?? item}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="pk-muted">Give an email or a phone number. A match to an existing contact is linked, never merged.</p>
                    </>
                  ) : (
                    <>
                      <div className="field-row">
                        <label>
                          They asked for
                          <select value={adding.intent} onChange={(e) => set({ intent: e.target.value })}>
                            {view.intents.map((item) => (
                              <option key={item} value={item}>
                                {intentLabel[item] ?? item}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Came from
                          <select value={adding.source} onChange={(e) => set({ source: e.target.value })}>
                            {view.sources.map((item) => (
                              <option key={item} value={item}>
                                {sourceLabel[item] ?? item}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="field-row">
                        <label>
                          Programme (optional)
                          <input maxLength={80} value={adding.programme} onChange={(e) => set({ programme: e.target.value })} />
                        </label>
                        <label>
                          Child&apos;s age band (optional)
                          <input maxLength={30} placeholder="e.g. 2-3 years" value={adding.ageBand} onChange={(e) => set({ ageBand: e.target.value })} />
                        </label>
                      </div>
                      <label>
                        Owner
                        <select value={adding.owner} onChange={(e) => set({ owner: e.target.value })}>
                          <option value="">No one yet</option>
                          {view.team.map((person) => (
                            <option key={person.id} value={person.id}>
                              {person.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Note (optional)
                        <textarea rows={3} maxLength={2000} value={adding.note} onChange={(e) => set({ note: e.target.value })} />
                      </label>
                    </>
                  )}
                  <div className="dialog-actions">
                    {step === 2 && (
                      <button type="button" className="button button-outline" onClick={() => setStep(1)}>
                        Back
                      </button>
                    )}
                    <button type="submit" className="button button-primary" disabled={busy}>
                      {step === 1 ? "Next" : "Add lead"}
                    </button>
                  </div>
                </form>
              )}
            </Modal>

            <Modal open={!!openLead} title="Lead" onClose={() => setOpenLead(null)} wide>
              {openLead && <LeadDetail id={openLead} client={client} manage={manage} onClose={() => setOpenLead(null)} />}
            </Modal>
          </div>
        );
      }}
    </Gate>
  );
}

function LeadLine({ lead, onOpen }: { lead: LeadRow; onOpen: () => void }) {
  const late = overdue(lead);
  return (
    <tr>
      <td data-label="Person">
        <strong>{lead.name || "No name"}</strong>
        {lead.needsReview && (
          <Pill tone="warn" icon={ShieldAlert}>
            Check contact
          </Pill>
        )}
        <br />
        <small className="pk-muted">{lead.email || lead.phone}</small>
      </td>
      <td data-label="Asked for">
        {intentLabel[lead.intent] ?? lead.intent}
        <br />
        <small className="pk-muted">
          {[lead.programme, lead.ageBand, sourceLabel[lead.source]].filter(Boolean).join(" · ")}
        </small>
      </td>
      <td data-label="Stage">
        <Pill tone={stageTone[lead.stage]}>{lead.stage}</Pill>
      </td>
      <td data-label="Owner">{lead.ownerName || <span className="pk-muted">No owner</span>}</td>
      <td data-label="Next step">
        {lead.nextAction || <span className="pk-muted">—</span>}
        {lead.nextActionDue && (
          <>
            <br />
            <small className={late ? "crm-late" : "pk-muted"}>
              {late ? <Clock size={12} aria-hidden="true" /> : null} {late ? "Overdue: " : "Due "}
              {dateLabel(lead.nextActionDue)}
            </small>
          </>
        )}
      </td>
      <td>
        <button type="button" className="button button-outline" onClick={onOpen}>
          Open
        </button>
      </td>
    </tr>
  );
}

function LeadDetail({ id, client, manage, onClose }: { id: string; client: boolean; manage: boolean; onClose: () => void }) {
  const [view, setView] = useState<ContactView | null>(client ? null : sampleContact(id));
  const [failed, setFailed] = useState("");
  const { toast, busy, act } = useAct(client);
  const [note, setNote] = useState("");
  const [kind, setKind] = useState<"note" | "call">("note");
  const [erasing, setErasing] = useState(false);
  const [edit, setEdit] = useState<{ stage: string; owner: string; nextAction: string; nextActionDue: string } | null>(null);

  useEffect(() => {
    if (!client) return;
    let live = true;
    crmServer.lead(id).then(
      (loaded) => live && setView(loaded),
      (error: Error) => live && setFailed(error.message),
    );
    return () => {
      live = false;
    };
  }, [client, id]);
  if (failed) return <Empty>{failed}</Empty>;
  if (!view) return <div className="pk-loading" aria-busy="true"><span /><span /><span /></div>;
  const lead = view.leads.find((item) => item.id === (view.lead ?? id)) ?? view.leads[0];
  const form = edit ?? {
    stage: lead?.stage ?? "New",
    owner: lead?.owner ?? "",
    nextAction: lead?.nextAction ?? "",
    nextActionDue: lead?.nextActionDue ? lead.nextActionDue.slice(0, 10) : "",
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!lead) return;
    void act(async () => {
      setView(
        await crmServer.changeLead(lead.id, {
          stage: form.stage,
          owner: form.owner || null,
          nextAction: form.nextAction,
          nextActionDue: form.nextActionDue ? new Date(form.nextActionDue + "T09:00:00").toISOString() : null,
        }),
      );
      setEdit(null);
    }, "Saved.");
  };
  const addNote = (event: FormEvent) => {
    event.preventDefault();
    if (!lead || !note.trim()) return;
    void act(async () => {
      setView(await crmServer.addActivity(lead.id, kind, note));
      setNote("");
    }, kind === "call" ? "Call logged." : "Note added.");
  };
  const exportData = () =>
    void act(async () => {
      const data = await crmServer.exportContact(view.contact.id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "contact-export.json";
      link.click();
      URL.revokeObjectURL(link.href);
    }, "Export downloaded.");
  const change = (next: Partial<typeof form>) => setEdit({ ...form, ...next });

  return (
    <div className="pk-stack">
      {toast.element}
      <div className="crm-person">
        <div>
          <h3>{view.contact.name || "No name"}</h3>
          <p className="pk-muted">
            {[view.contact.email, view.contact.phone && "+" + view.contact.phone].filter(Boolean).join(" · ")}
            {" · prefers "}
            {channelLabel[view.contact.preferredChannel] ?? view.contact.preferredChannel}
          </p>
        </div>
        {view.subscriber && (
          <Pill tone={subscriberStatus[view.subscriber.status]?.[1]} icon={Mail}>
            Newsletter: {subscriberStatus[view.subscriber.status]?.[0] ?? view.subscriber.status}
          </Pill>
        )}
      </div>
      {view.contact.needsReview && (
        <div className="crm-alert" role="status">
          <ShieldAlert size={18} aria-hidden="true" />
          <span>{view.contact.reviewNote || "Email and phone match different contacts."}</span>
          {manage && (
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={() => void act(async () => setView(await crmServer.reviewed(view.contact.id, "")), "Marked as checked.")}
            >
              Mark as checked
            </button>
          )}
        </div>
      )}
      {lead && (
        <form className="pk-form" onSubmit={save}>
          <p className="pk-muted">
            {intentLabel[lead.intent] ?? lead.intent} · {sourceLabel[lead.source] ?? lead.source}
            {lead.programme && " · " + lead.programme}
            {lead.ageBand && " · " + lead.ageBand}
            {" · added "}
            {dateLabel(lead.createdAt)}
          </p>
          <div className="field-row">
            <label>
              Stage
              <select disabled={!manage} value={form.stage} onChange={(e) => change({ stage: e.target.value })}>
                {sampleLeadsView.stages.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Owner
              <select disabled={!manage} value={form.owner} onChange={(e) => change({ owner: e.target.value })}>
                <option value="">No one</option>
                {view.team.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="field-row">
            <label>
              Next step
              <input disabled={!manage} maxLength={200} value={form.nextAction} onChange={(e) => change({ nextAction: e.target.value })} />
            </label>
            <label>
              Due
              <input disabled={!manage} type="date" value={form.nextActionDue} onChange={(e) => change({ nextActionDue: e.target.value })} />
            </label>
          </div>
          {manage && edit && (
            <div className="dialog-actions">
              <button type="button" className="button button-outline" onClick={() => setEdit(null)}>
                Undo
              </button>
              <button type="submit" className="button button-primary" disabled={busy}>
                Save
              </button>
            </div>
          )}
        </form>
      )}
      {manage && lead && (
        <form className="pk-form crm-note" onSubmit={addNote}>
          <div className="pk-segment" role="group" aria-label="Type">
            <button type="button" aria-pressed={kind === "note"} onClick={() => setKind("note")}>
              <StickyNote size={14} aria-hidden="true" /> Note
            </button>
            <button type="button" aria-pressed={kind === "call"} onClick={() => setKind("call")}>
              <PhoneCall size={14} aria-hidden="true" /> Call
            </button>
          </div>
          <textarea
            rows={2}
            maxLength={2000}
            placeholder={kind === "call" ? "How did the call go?" : "Add a note"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="dialog-actions">
            <button type="submit" className="button button-primary" disabled={busy || !note.trim()}>
              {kind === "call" ? "Log call" : "Add note"}
            </button>
          </div>
        </form>
      )}
      <section>
        <h4 className="crm-subhead">Timeline</h4>
        {view.timeline.length ? (
          <ol className="crm-timeline">
            {view.timeline.map((entry) => (
              <li key={entry.id} data-kind={entry.kind}>
                <span>{entry.body}</span>
                <small>
                  {timeLabel(entry.at)}
                  {entry.by && " · " + entry.by}
                </small>
              </li>
            ))}
          </ol>
        ) : (
          <Empty>Nothing yet.</Empty>
        )}
      </section>
      {manage && (
        <section className="crm-privacy">
          <h4 className="crm-subhead">Privacy</h4>
          {erasing ? (
            <div className="crm-alert" data-tone="danger" role="alert">
              <Trash2 size={18} aria-hidden="true" />
              <span>
                Erase {view.contact.name || "this person"}? Their enquiries, timeline, consent and emails are deleted for good.
              </span>
              <button type="button" className="button button-outline" onClick={() => setErasing(false)}>
                Keep
              </button>
              <button
                type="button"
                className="button button-danger"
                disabled={busy}
                onClick={() =>
                  void act(() => crmServer.erase(view.contact.id), "Erased.").then((ok) => ok && onClose())
                }
              >
                Erase
              </button>
            </div>
          ) : (
            <div className="pk-row">
              <button type="button" className="button button-outline" onClick={exportData}>
                <Download size={16} aria-hidden="true" /> Export their data
              </button>
              <button type="button" className="button button-outline" onClick={() => setErasing(true)}>
                <Trash2 size={16} aria-hidden="true" /> Erase their data
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* ---------- Newsletter ---------- */

export function CrmNewsletterPage() {
  const { client, view, error } = useCrmSource(useCrmNewsletter, sampleNewsletter);
  const manage = useCan()("crm.manage");
  const { toast, busy, act } = useAct(client);
  const [confirming, setConfirming] = useState<{ id: string; action: "bounced" | "unsubscribe" } | null>(null);
  const [filter, setFilter] = useState("all");
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const count = (status: string) => view.subscribers.filter((item) => item.status === status).length;
        const subscribers = view.subscribers.filter((item) => filter === "all" || item.status === filter);
        return (
          <div className="pk-stack">
            {toast.element}
            <SampleNote client={client} />
            <div className="pk-stats">
              <Stat icon={MailCheck} label="Subscribed" value={count("confirmed")} tone="good" />
              <Stat icon={Clock} label="Waiting for confirmation" value={count("pending")} />
              <Stat icon={MailX} label="Unsubscribed" value={count("unsubscribed")} />
              <Stat icon={XCircle} label="Bounced" value={count("bounced")} tone={count("bounced") ? "warn" : undefined} />
            </div>
            <Note>
              Automatic bounce tracking: not configured. Addresses the mail server refuses at once are marked as bounced;
              you can also mark one yourself.
            </Note>

            <Card title="Emails" icon={Mail} subtitle="Edit and approve the wording in Website settings.">
              <ul className="pk-list">
                {view.emails.map((email) => (
                  <li key={email.key}>
                    <span>
                      <strong>{email.label}</strong>
                      <small>{email.subject}</small>
                    </span>
                    {email.approved ? (
                      <Pill tone="good" icon={CheckCircle2}>
                        Approved
                      </Pill>
                    ) : (
                      <Pill tone="warn" icon={Clock}>
                        {view.production ? "Waiting for approved wording" : "Draft (sent to the console only)"}
                      </Pill>
                    )}
                    {email.afterReveal && view.releaseStage === "soft-launch" && (
                      <Pill tone="muted" icon={Clock}>
                        After the reveal
                      </Pill>
                    )}
                  </li>
                ))}
              </ul>
            </Card>

            <Card title="Scheduled and failed emails" icon={CalendarClock}>
              {view.queue.length ? (
                <div className="table-scroll">
                  <table className="pk-table crm-table">
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>To</th>
                        <th>Due</th>
                        <th>Status</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {view.queue.map((job) => {
                        const [label, tone] = jobStatus[job.status] ?? [job.status, "muted"];
                        const open = job.status === "failed" || job.status === "unknown";
                        return (
                          <tr key={job.id}>
                            <td data-label="Email">{job.email}</td>
                            <td data-label="To">{job.to}</td>
                            <td data-label="Due">{timeLabel(job.dueAt)}</td>
                            <td data-label="Status">
                              <Pill tone={job.waitingFor ? "warn" : tone}>{job.waitingFor || label}</Pill>
                              {job.lastError && (
                                <>
                                  <br />
                                  <small className="pk-muted">{job.lastError}</small>
                                </>
                              )}
                            </td>
                            <td>
                              {manage && (
                                <span className="crm-actions">
                                  {open && (
                                    <button type="button" className="button button-outline" disabled={busy} onClick={() => void act(() => crmServer.job(job.id, "retry"), "Queued again.")}>
                                      <RotateCcw size={14} aria-hidden="true" /> Retry
                                    </button>
                                  )}
                                  {job.status === "unknown" && (
                                    <button type="button" className="button button-outline" disabled={busy} onClick={() => void act(() => crmServer.job(job.id, "sent"), "Recorded as sent.")}>
                                      It arrived
                                    </button>
                                  )}
                                  {(open || job.status === "queued") && (
                                    <button type="button" className="button button-outline" disabled={busy} onClick={() => void act(() => crmServer.job(job.id, "cancel"), "Cancelled.")}>
                                      Cancel
                                    </button>
                                  )}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No emails waiting.</Empty>
              )}
            </Card>

            <Card
              title="Subscribers"
              icon={Users}
              actions={
                <label className="pk-select">
                  <span className="crm-hidden">Show</span>
                  <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="all">Everyone</option>
                    {Object.entries(subscriberStatus).map(([key, [label]]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              }
            >
              {subscribers.length ? (
                <div className="table-scroll">
                  <table className="pk-table crm-table">
                    <thead>
                      <tr>
                        <th>Subscriber</th>
                        <th>Status</th>
                        <th>Signed up</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {subscribers.map((item) => {
                        const [label, tone] = subscriberStatus[item.status];
                        const asking = confirming?.id === item.id ? confirming.action : null;
                        const active = item.status === "confirmed" || item.status === "pending";
                        return (
                          <tr key={item.id}>
                            <td data-label="Subscriber">
                              <strong>{item.firstName || "—"}</strong>
                              <br />
                              <small className="pk-muted">{item.email}</small>
                            </td>
                            <td data-label="Status">
                              <Pill tone={tone}>{label}</Pill>
                              {item.bounceNote && (
                                <>
                                  <br />
                                  <small className="pk-muted">{item.bounceNote}</small>
                                </>
                              )}
                            </td>
                            <td data-label="Signed up">
                              {dateLabel(item.createdAt)}
                              {item.source && <small className="pk-muted"> · {item.source}</small>}
                            </td>
                            <td>
                              {manage && active && (
                                <span className="crm-actions">
                                  {asking ? (
                                    <>
                                      <button type="button" className="button button-outline" onClick={() => setConfirming(null)}>
                                        Keep
                                      </button>
                                      <button
                                        type="button"
                                        className="button button-danger"
                                        disabled={busy}
                                        onClick={() =>
                                          void act(
                                            () => (asking === "bounced" ? crmServer.bounced(item.id, "") : crmServer.unsubscribe(item.id)),
                                            asking === "bounced" ? "Marked as bounced." : "Unsubscribed.",
                                          ).then(() => setConfirming(null))
                                        }
                                      >
                                        {asking === "bounced" ? "Mark bounced" : "Unsubscribe"}
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button type="button" className="button button-outline" onClick={() => setConfirming({ id: item.id, action: "unsubscribe" })}>
                                        Unsubscribe
                                      </button>
                                      <button type="button" className="button button-outline" onClick={() => setConfirming({ id: item.id, action: "bounced" })}>
                                        Bounced
                                      </button>
                                    </>
                                  )}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No subscribers yet. Signups from the website appear here.</Empty>
              )}
            </Card>

            {view.recent.length > 0 && (
              <Card title="Recently sent" icon={MailCheck}>
                <ul className="pk-list pk-list-compact">
                  {view.recent.map((job) => (
                    <li key={job.id}>
                      <span>
                        <strong>{job.email}</strong>
                        <small>
                          {job.to} · {timeLabel(job.sentAt || job.dueAt)}
                          {job.logged && " · printed to the API console (no email server set up)"}
                        </small>
                      </span>
                      <Pill tone={jobStatus[job.status]?.[1]}>{jobStatus[job.status]?.[0] ?? job.status}</Pill>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        );
      }}
    </Gate>
  );
}

/* ---------- Website settings ---------- */

export function CrmSettingsPage() {
  const { client, view, error } = useCrmSource(useCrmSettings, sampleSettings);
  return (
    <Gate view={view} error={error}>
      {(view) => <SettingsBody view={view} client={client} />}
    </Gate>
  );
}

function SettingsBody({ view, client }: { view: CrmSettingsView; client: boolean }) {
  const { toast, busy, act } = useAct(client);
  const [form, setForm] = useState<SettingsInput | null>(null);
  const [label, setLabel] = useState("Website");
  const [shown, setShown] = useState<{ key: string; label: string } | null>(null);
  const [revoking, setRevoking] = useState("");
  const [wording, setWording] = useState<Record<string, { subject: string; body: string; approved: boolean }>>({});
  const values = {
    websiteUrl: view.websiteUrl,
    releaseStage: view.releaseStage,
    intakeOpen: view.intakeOpen,
    contactHours: view.contactHours,
    brandName: view.brandName,
    senderName: view.senderName,
    senderEmail: view.senderEmail,
    replyTo: view.replyTo,
    ...form,
  };
  const set = (next: SettingsInput) => setForm({ ...form, ...next });
  const activeKeys = useMemo(() => view.keys.filter((key) => !key.revokedAt), [view.keys]);
  const save = (event: FormEvent) => {
    event.preventDefault();
    void act(() => crmServer.saveSettings(form ?? {}), "Saved.").then((ok) => ok && setForm(null));
  };

  return (
    <div className="pk-stack">
      {toast.element}
      <SampleNote client={client} />
      {view.secrecyProblems.length > 0 && (
        <div className="crm-alert" role="status">
          <ShieldAlert size={18} aria-hidden="true" />
          <span>
            <strong>Soft launch: emails are held until these are fixed.</strong>
            <br />
            {view.secrecyProblems.join(" ")}
          </span>
        </div>
      )}
      <Card title="Website" icon={Globe} subtitle="Confirm and unsubscribe links in emails open these pages on your website.">
        <form className="pk-form" onSubmit={save}>
          <label>
            Website address
            <input
              type="url"
              placeholder="https://www.your-school.in"
              maxLength={200}
              value={values.websiteUrl}
              onChange={(e) => set({ websiteUrl: e.target.value })}
            />
            <small className="pk-muted">
              Links go to {(values.websiteUrl || "https://…").replace(/\/+$/, "")}/newsletter/confirm and /newsletter/unsubscribe.
            </small>
          </label>
          <div className="field-row">
            <label>
              Release stage
              <select value={values.releaseStage} onChange={(e) => set({ releaseStage: e.target.value })}>
                {view.releaseStages.map((stage) => (
                  <option key={stage} value={stage}>
                    {releaseLabel[stage] ?? stage}
                  </option>
                ))}
              </select>
              <small className="pk-muted">
                During the soft launch, emails and website replies never name the school type, its programmes, fees or this
                system. The Day 7 email waits for the reveal.
              </small>
            </label>
            <label>
              Office hours for enquiries
              <input maxLength={120} placeholder="Monday to Friday, 9 am to 5 pm" value={values.contactHours} onChange={(e) => set({ contactHours: e.target.value })} />
            </label>
          </div>
          <label className="checkbox-label">
            <input type="checkbox" checked={values.intakeOpen} onChange={(e) => set({ intakeOpen: e.target.checked })} />
            Intake is open
          </label>
          <div className="field-row">
            <label>
              Name in emails
              <input maxLength={60} placeholder={view.defaultBrand} value={values.brandName} onChange={(e) => set({ brandName: e.target.value })} />
            </label>
            <label>
              Sender name
              <input maxLength={60} value={values.senderName} onChange={(e) => set({ senderName: e.target.value })} />
            </label>
          </div>
          <div className="field-row">
            <label>
              Sender email
              <input type="email" maxLength={254} value={values.senderEmail} onChange={(e) => set({ senderEmail: e.target.value })} />
            </label>
            <label>
              Replies go to
              <input type="email" maxLength={254} value={values.replyTo} onChange={(e) => set({ replyTo: e.target.value })} />
            </label>
          </div>
          <div className="dialog-actions">
            <button type="submit" className="button button-primary" disabled={busy || !form}>
              Save
            </button>
          </div>
        </form>
      </Card>

      <Card
        title="Website keys"
        icon={KeyRound}
        subtitle="Your website's server sends a key with each signup. Keep it on the server, never in the page's code."
      >
        {shown && (
          <div className="crm-key-once" role="status">
            <strong>Copy the key for “{shown.label}” now. It won&apos;t be shown again.</strong>
            <code>{shown.key}</code>
            <div className="pk-row">
              <button
                type="button"
                className="button button-outline"
                onClick={() => void navigator.clipboard?.writeText(shown.key).then(() => toast.show("Copied."))}
              >
                <Copy size={14} aria-hidden="true" /> Copy
              </button>
              <button type="button" className="button button-primary" onClick={() => setShown(null)}>
                I&apos;ve saved it
              </button>
            </div>
          </div>
        )}
        {view.keys.length ? (
          <ul className="pk-list">
            {view.keys.map((key) => (
              <li key={key.id}>
                <span>
                  <strong>
                    {key.label} <code className="crm-prefix">{key.prefix}…</code>
                  </strong>
                  <small>
                    Created {dateLabel(key.createdAt)} · {key.lastUsedAt ? "last used " + timeLabel(key.lastUsedAt) : "not used yet"}
                  </small>
                </span>
                {key.revokedAt ? (
                  <Pill tone="muted" icon={XCircle}>
                    Revoked
                  </Pill>
                ) : revoking === key.id ? (
                  <span className="crm-actions">
                    <button type="button" className="button button-outline" onClick={() => setRevoking("")}>
                      Keep
                    </button>
                    <button
                      type="button"
                      className="button button-danger"
                      disabled={busy}
                      onClick={() => void act(() => crmServer.revokeKey(key.id), "Revoked. The website can't use this key any more.").then(() => setRevoking(""))}
                    >
                      Revoke
                    </button>
                  </span>
                ) : (
                  <>
                    <Pill tone="good" icon={CheckCircle2}>
                      Active
                    </Pill>
                    <button type="button" className="button button-outline" onClick={() => setRevoking(key.id)}>
                      Revoke
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No keys yet. Create one and add it to your website&apos;s server settings.</Empty>
        )}
        <form
          className="pk-row crm-new-key"
          onSubmit={(event) => {
            event.preventDefault();
            void act(async () => setShown(await crmServer.createKey(label)), "");
          }}
        >
          <label>
            <span className="crm-hidden">Key name</span>
            <input maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <button type="submit" className="button button-primary" disabled={busy || activeKeys.length >= 5}>
            <UserPlus size={16} aria-hidden="true" /> Create key
          </button>
          <span className="pk-muted">To change a key: create a new one, update the website, then revoke the old one.</span>
        </form>
      </Card>

      <Card title="Email wording" icon={Mail} subtitle="Placeholders: {brand}, {firstName} and {link} (the confirm link). Unapproved wording is a draft.">
        <div className="pk-stack">
          {view.emails.map((email) => {
            const draft = wording[email.key] ?? { subject: email.subject, body: email.body, approved: email.approved };
            const change = (next: Partial<typeof draft>) => setWording({ ...wording, [email.key]: { ...draft, ...next } });
            return (
              <form
                key={email.key}
                className="pk-form crm-wording"
                onSubmit={(event) => {
                  event.preventDefault();
                  void act(() => crmServer.saveEmail(email.key, draft), "Saved.").then((ok) => {
                    if (ok) {
                      const next = { ...wording };
                      delete next[email.key];
                      setWording(next);
                    }
                  });
                }}
              >
                <div className="pk-row">
                  <h3>{email.label}</h3>
                  {email.approved ? (
                    <Pill tone="good" icon={CheckCircle2}>
                      Approved
                    </Pill>
                  ) : (
                    <Pill tone="warn" icon={Clock}>
                      Draft
                    </Pill>
                  )}
                  {email.problem && (
                    <Pill tone="danger" icon={ShieldAlert}>
                      {email.problem}
                    </Pill>
                  )}
                </div>
                <label>
                  Subject
                  <input required maxLength={150} value={draft.subject} onChange={(e) => change({ subject: e.target.value })} />
                </label>
                <label>
                  Text
                  <textarea required rows={5} maxLength={5000} value={draft.body} onChange={(e) => change({ body: e.target.value })} />
                </label>
                <details>
                  <summary>Preview</summary>
                  <pre className="crm-preview">{email.preview}</pre>
                </details>
                <label className="checkbox-label">
                  <input type="checkbox" checked={draft.approved} onChange={(e) => change({ approved: e.target.checked })} />
                  The wording is approved to send
                </label>
                <div className="dialog-actions">
                  <button type="submit" className="button button-primary" disabled={busy || !wording[email.key]}>
                    Save
                  </button>
                </div>
              </form>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
