"use client";

import { useState } from "react";
import {
  BriefcaseBusiness,
  CalendarDays,
  Download,
  FileUp,
  GraduationCap,
  Megaphone,
  Send,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { useAuthState } from "@/services/auth-store";
import {
  alumniServer,
  offerKeys,
  offerLabels,
  opportunityLabels,
  useAlumniStats,
  useCommunity,
  useDirectory,
  type AccountState,
  type AlumniDetail,
  type AlumniPost,
  type ImportPreview,
  type OpportunityKind,
  type Tally,
} from "@/services/server-alumni";
import { downloadFile } from "@/features/demo/download";
import { FormSteps } from "@/features/demo/form-steps";
import { useIsClientSchool } from "@/features/demo/school-modules";
import { useToast } from "@/features/demo/toast";
import {
  Avatar,
  Card,
  Empty,
  Modal,
  Note,
  Pill,
  Stat,
  type Tone,
} from "@/features/preschool/ui";
import { demoCommunity, demoDirectory, demoStats } from "./alumni-demo";

export const accountLabels: Record<AccountState, [string, Tone]> = {
  erased: ["Profile erased", "muted"],
  rejoined: ["Rejoined the school", "info"],
  "guardian-managed": ["Guardian-managed", "warn"],
  suspended: ["Suspended", "danger"],
  deactivated: ["Switched off by them", "muted"],
  "awaiting-acceptance": ["Awaiting their acceptance", "info"],
  active: ["Signs in", "good"],
  invited: ["Invited", "info"],
  "not-invited": ["Not invited yet", "muted"],
  "no-sign-in-details": ["No email or student number", "muted"],
};

export const typeLabel = (types: string[]) =>
  types.length
    ? types
        .map((type) => (type === "staff" ? "Former staff" : "Former student"))
        .join(" & ")
    : "Rejoined";

export const updatedLabel = (iso: string | null) =>
  iso
    ? "Updated " +
      new Date(iso).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Never updated";

/** Shown on demo schools: the sample is fixed and nothing is saved. */
export function DemoSampleNote() {
  return (
    <Note>
      Demo sample. Client schools keep alumni records on the LessonBox server;
      this demo school shows representative alumni and saves nothing.
    </Note>
  );
}

function useCan() {
  const { session } = useAuthState();
  return (code: string) =>
    !session?.api?.permissions || session.api.permissions.includes(code);
}

function Bars({
  title,
  rows,
  label = (value: string) => value,
}: {
  title: string;
  rows: Tally;
  label?: (value: string) => string;
}) {
  const top = Math.max(1, ...rows.map((row) => row.count));
  return (
    <Card title={title}>
      {rows.length ? (
        <ul className="pk-list">
          {rows.map((row) => (
            <li key={row.label}>
              <span>{label(row.label)}</span>
              <meter
                min={0}
                max={top}
                value={row.count}
                aria-label={label(row.label)}
              />
              <strong>{row.count}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No self-reported answers yet.</Empty>
      )}
    </Card>
  );
}

// ---------- Directory, statistics and profiles ----------

const blankFilters = {
  q: "",
  batch: "",
  type: "",
  location: "",
  education: "",
  industry: "",
  employer: "",
  offer: "",
  account: "",
};

export function AlumniDirectoryPage() {
  const client = useIsClientSchool();
  const can = useCan();
  const toast = useToast();
  const server = useDirectory(client);
  const serverStats = useAlumniStats(client);
  const data = client ? server.view : demoDirectory;
  const stats = client ? serverStats.view : demoStats;
  const [filters, setFilters] = useState(blankFilters);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<AlumniDetail | null>(null);
  const [busy, setBusy] = useState(false);

  const search = (next = filters, nextPage = 1) => {
    setPage(nextPage);
    if (client)
      void alumniServer.loadDirectory({ ...next, page: String(nextPage) });
  };
  const act = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await work();
      toast.show(success);
    } catch (failure) {
      toast.show((failure as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const openProfile = (id: string) =>
    client
      ? act(
          async () => setOpen(await alumniServer.detail(id)),
          "Profile opened.",
        )
      : toast.show(
          "Profiles open in client schools. This is a demo sample.",
          "error",
        );

  if (client && (server.error || serverStats.error))
    return <Empty>{server.error ?? serverStats.error}</Empty>;
  if (!data || !stats)
    return (
      <div className="pk-loading" aria-busy="true">
        <span />
        <span />
        <span />
      </div>
    );

  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <div className="pk-stats">
        <Stat
          icon={UsersRound}
          label="Alumni"
          value={stats.total}
          hint={
            stats.students +
            " former students · " +
            stats.staff +
            " former staff"
          }
        />
        <Stat
          icon={ShieldCheck}
          label="Share their profile"
          value={stats.consented}
          hint={stats.signedUp + " sign in"}
        />
        <Stat
          icon={GraduationCap}
          label="Guardian-managed"
          value={stats.guardianManaged}
          hint="Under 18 or age not verified"
        />
        <Stat
          icon={CalendarDays}
          label="Profiles out of date"
          value={stats.outOfDate}
          hint={"Average " + stats.averageCompleteness + "% complete"}
          tone={stats.outOfDate ? "warn" : "good"}
        />
      </div>

      <Card
        title="Alumni directory"
        subtitle="Self-reported details appear only for alumni who share their profile, with the date they last updated it."
        icon={UsersRound}
        actions={
          <div className="pk-row">
            {can("alumni.manage") && (
              <button
                type="button"
                className="button button-outline"
                disabled={!client || busy}
                onClick={() =>
                  act(async () => {
                    const sent = await alumniServer.remind();
                    toast.show("Reminders sent: " + sent.sent + ".");
                  }, "Reminders sent.")
                }
              >
                <Send size={15} aria-hidden="true" /> Remind out-of-date
              </button>
            )}
            {can("alumni.export") && (
              <button
                type="button"
                className="button button-outline"
                disabled={!client || busy}
                onClick={() =>
                  act(async () => {
                    const file = await alumniServer.exportCsv(filters);
                    downloadFile(file.filename, file.csv, "text/csv");
                  }, "Export downloaded. Contact details are included only where alumni allow it.")
                }
              >
                <Download size={15} aria-hidden="true" /> Export CSV
              </button>
            )}
          </div>
        }
      >
        <form
          className="pk-toolbar pk-form"
          onSubmit={(event) => {
            event.preventDefault();
            search();
          }}
        >
          <input
            aria-label="Search by name"
            placeholder="Search by name"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
          <select
            aria-label="Batch"
            value={filters.batch}
            onChange={(e) => setFilters({ ...filters, batch: e.target.value })}
          >
            <option value="">All batches</option>
            {data.batches.map((batch) => (
              <option key={batch}>{batch}</option>
            ))}
          </select>
          <select
            aria-label="Type"
            value={filters.type}
            onChange={(e) => setFilters({ ...filters, type: e.target.value })}
          >
            <option value="">Students and staff</option>
            <option value="student">Former students</option>
            <option value="staff">Former staff</option>
          </select>
          <input
            aria-label="Location"
            placeholder="City or country"
            value={filters.location}
            onChange={(e) =>
              setFilters({ ...filters, location: e.target.value })
            }
          />
          <input
            aria-label="Education"
            placeholder="University or degree"
            value={filters.education}
            onChange={(e) =>
              setFilters({ ...filters, education: e.target.value })
            }
          />
          <input
            aria-label="Industry"
            placeholder="Industry"
            value={filters.industry}
            onChange={(e) =>
              setFilters({ ...filters, industry: e.target.value })
            }
          />
          <input
            aria-label="Employer"
            placeholder="Employer"
            value={filters.employer}
            onChange={(e) =>
              setFilters({ ...filters, employer: e.target.value })
            }
          />
          <select
            aria-label="Can help with"
            value={filters.offer}
            onChange={(e) => setFilters({ ...filters, offer: e.target.value })}
          >
            <option value="">Any contribution</option>
            {offerKeys.map((key) => (
              <option key={key} value={key}>
                {offerLabels[key]}
              </option>
            ))}
          </select>
          <select
            aria-label="Account"
            value={filters.account}
            onChange={(e) =>
              setFilters({ ...filters, account: e.target.value })
            }
          >
            <option value="">Any account state</option>
            {Object.entries(accountLabels).map(([key, [text]]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
          <button type="submit" className="button" disabled={!client}>
            Search
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setFilters(blankFilters);
              search(blankFilters);
            }}
          >
            Clear
          </button>
        </form>
        {data.rows.length ? (
          <div className="table-scroll">
            <table className="pk-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Batch</th>
                  <th>Now</th>
                  <th>Location</th>
                  <th>Profile</th>
                  <th>Account</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => void openProfile(row.id)}
                      >
                        {row.name}
                      </button>
                      <small className="pk-muted">
                        {" "}
                        {typeLabel(row.types)} · {row.lastPosition}
                      </small>
                    </td>
                    <td>{row.batch}</td>
                    <td>
                      {[row.designation, row.company]
                        .filter(Boolean)
                        .join(", ") ||
                        row.industry ||
                        "—"}
                    </td>
                    <td>
                      {[row.city, row.country].filter(Boolean).join(", ") ||
                        "—"}
                    </td>
                    <td>
                      {row.consent
                        ? row.completeness.percent + "% · "
                        : "Not shared · "}
                      <small className="pk-muted">
                        {updatedLabel(row.profileUpdatedAt)}
                      </small>
                    </td>
                    <td>
                      <Pill tone={accountLabels[row.account][1]}>
                        {accountLabels[row.account][0]}
                      </Pill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No alumni match these filters.</Empty>
        )}
        {data.pages > 1 && (
          <div className="pk-row">
            <button
              type="button"
              className="button button-outline"
              disabled={page <= 1}
              onClick={() => search(filters, page - 1)}
            >
              Previous
            </button>
            <span>
              Page {data.page} of {data.pages} · {data.total} alumni
            </span>
            <button
              type="button"
              className="button button-outline"
              disabled={page >= data.pages}
              onClick={() => search(filters, page + 1)}
            >
              Next
            </button>
          </div>
        )}
      </Card>

      <div className="pk-grid-2">
        <Bars title="Industries" rows={stats.byIndustry} />
        <Bars title="Employers" rows={stats.byEmployer} />
        <Bars title="Countries" rows={stats.byCountry} />
        <Bars title="Employment" rows={stats.byEmployment} />
        <Bars title="Batches" rows={stats.byBatch} />
        <Bars
          title="Ready to help with"
          rows={stats.contributions}
          label={(key) => offerLabels[key as keyof typeof offerLabels] ?? key}
        />
      </div>

      <Modal
        open={!!open}
        title={open?.name ?? ""}
        onClose={() => setOpen(null)}
        wide
      >
        {open && (
          <ProfileDetail
            profile={open}
            busy={busy}
            canManage={can("alumni.manage")}
            onChange={(next) => {
              setOpen(next);
              search(filters, page);
              void alumniServer.reloadStats();
            }}
            act={act}
          />
        )}
      </Modal>
    </div>
  );
}

function ProfileDetail({
  profile,
  busy,
  canManage,
  onChange,
  act,
}: {
  profile: AlumniDetail;
  busy: boolean;
  canManage: boolean;
  onChange: (next: AlumniDetail) => void;
  act: (work: () => Promise<unknown>, success: string) => Promise<void>;
}) {
  const [dob, setDob] = useState("");
  const [code, setCode] = useState("");
  const mine = profile.selfReported;
  return (
    <div className="pk-stack">
      <div className="pk-row">
        <Avatar name={profile.name} photo={profile.photo} size={56} />
        <div>
          <strong>
            {typeLabel(profile.types)} · batch {profile.batch}
          </strong>
          <p className="pk-muted">
            {profile.lastPosition} · {profile.reason} {profile.exitedOn} ·{" "}
            {updatedLabel(profile.profileUpdatedAt)}
          </p>
          <Pill tone={accountLabels[profile.account][1]}>
            {accountLabels[profile.account][0]}
          </Pill>
        </div>
      </div>
      {mine ? (
        <>
          <Note>
            Self-reported by the alumnus. Check anything important with them.
          </Note>
          {mine.bio && <p>{mine.bio}</p>}
          <ul className="pk-list">
            <li>
              <span>Lives in</span>
              <strong>
                {[mine.city, mine.state, mine.country]
                  .filter(Boolean)
                  .join(", ") || "—"}
              </strong>
            </li>
            <li>
              <span>Work</span>
              <strong>
                {[
                  mine.employmentStatus,
                  mine.designation,
                  mine.company,
                  mine.industry,
                ]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </strong>
            </li>
            <li>
              <span>Education</span>
              <strong>
                {mine.education
                  .map((e) =>
                    [e.qualification, e.institution, e.year]
                      .filter(Boolean)
                      .join(", "),
                  )
                  .join("; ") || "—"}
              </strong>
            </li>
            <li>
              <span>Career</span>
              <strong>
                {mine.career
                  .map((c) => c.designation + " at " + c.company)
                  .join("; ") || "—"}
              </strong>
            </li>
            <li>
              <span>Achievements</span>
              <strong>
                {mine.achievements.map((a) => a.title).join("; ") || "—"}
              </strong>
            </li>
            <li>
              <span>Links</span>
              <strong>
                {[mine.linkedin, mine.portfolio, mine.website]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </strong>
            </li>
            <li>
              <span>Happy to help with</span>
              <strong>
                {offerKeys
                  .filter((key) => mine.offers[key])
                  .map((key) => offerLabels[key])
                  .join(", ") || "—"}
              </strong>
            </li>
            <li>
              <span>Contact</span>
              <strong>
                {profile.schoolMayContact
                  ? [mine.contactEmail, mine.contactPhone]
                      .filter(Boolean)
                      .join(" · ") || "No verified contact yet"
                  : "They haven't allowed the school to contact them"}
              </strong>
            </li>
          </ul>
          {(profile.events.length > 0 || profile.opportunities.length > 0) && (
            <p className="pk-muted">
              {profile.events
                .map((e) => e.title + ": " + e.response)
                .join(" · ")}
              {profile.opportunities
                .map((o) => " · Offered: " + o.title + " (" + o.status + ")")
                .join("")}
            </p>
          )}
        </>
      ) : (
        <Note>
          {profile.guardianManaged
            ? "Guardian-managed: their guardian keeps this profile until the school verifies they are 18 or over."
            : "They haven't shared a profile, or withdrew consent. Only the school's own record is shown."}
        </Note>
      )}
      <h3>School record</h3>
      <ul className="pk-list">
        {profile.history.map((item, index) => (
          <li key={index}>
            <span>
              {item.capacity === "staff" ? "Staff" : "Student"} · {item.reason}
            </span>
            <strong>
              {item.effectiveOn} · {item.lastPosition || "—"}
              {item.rejoined ? " · rejoined later" : ""}
            </strong>
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="pk-stack">
          {profile.account === "guardian-managed" && (
            <form
              className="pk-form pk-row"
              onSubmit={(event) => {
                event.preventDefault();
                void act(
                  async () =>
                    onChange(await alumniServer.verifyAdult(profile.id, dob)),
                  "Verified as an adult. Their alumni profile is now theirs.",
                );
              }}
            >
              <label>
                Date of birth (checked against an ID)
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                />
              </label>
              <button type="submit" className="button" disabled={busy}>
                Verify 18 or over
              </button>
            </form>
          )}
          <div className="pk-row">
            {(profile.account === "not-invited" ||
              profile.account === "invited") && (
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const result = await alumniServer.invite(profile.id);
                    setCode(
                      result.code
                        ? result.code +
                            " (student number " +
                            result.studentNumber +
                            ")"
                        : "",
                    );
                  }, "Invitation sent.")
                }
              >
                <Send size={15} aria-hidden="true" /> Invite to sign in
              </button>
            )}
            {profile.account === "suspended" ||
            profile.account === "deactivated" ||
            profile.account === "erased" ? (
              <button
                type="button"
                className="button button-outline"
                disabled={busy}
                onClick={() =>
                  void act(
                    async () =>
                      onChange(await alumniServer.setAccess(profile.id, true)),
                    "Access restored.",
                  )
                }
              >
                Restore access
              </button>
            ) : (
              profile.account !== "guardian-managed" &&
              profile.account !== "rejoined" && (
                <button
                  type="button"
                  className="button button-outline"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      async () =>
                        onChange(
                          await alumniServer.setAccess(profile.id, false),
                        ),
                      "Access suspended. Their alumni sessions ended.",
                    )
                  }
                >
                  Suspend access
                </button>
              )
            )}
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() =>
                void act(
                  () => alumniServer.remind([profile.id]),
                  "Reminder sent in the app.",
                )
              }
            >
              Send update reminder
            </button>
          </div>
          {code && (
            <Note>
              Activation code {code}. Hand it over only after checking their
              identity. It expires in 72 hours.
            </Note>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Events, announcements and opportunities ----------

const blankPost = {
  kind: "event" as AlumniPost["kind"],
  title: "",
  body: "",
  eventDate: "",
  eventTime: "",
  location: "",
  batches: "",
};

export function AlumniCommunityPage() {
  const client = useIsClientSchool();
  const can = useCan();
  const toast = useToast();
  const server = useCommunity(client);
  const data = client ? server.view : demoCommunity;
  const [post, setPost] = useState(blankPost);
  const [opportunity, setOpportunity] = useState({
    kind: "mentoring" as OpportunityKind,
    title: "",
    details: "",
    closesOn: "",
  });
  const manage = client && can("alumni.manage");
  const act = async (work: () => Promise<unknown>, success: string) => {
    try {
      await work();
      toast.show(success);
      return true;
    } catch (failure) {
      toast.show((failure as Error).message, "error");
      return false;
    }
  };
  if (client && server.error) return <Empty>{server.error}</Empty>;
  if (!data)
    return (
      <div className="pk-loading" aria-busy="true">
        <span />
        <span />
        <span />
      </div>
    );
  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <div className="pk-grid-2">
        <Card
          title="Announcements, events and reunions"
          icon={Megaphone}
          subtitle="Published posts reach alumni in the app, as each of them chose."
        >
          {data.posts.length ? (
            <ul className="pk-list">
              {data.posts.map((item) => (
                <li key={item.id}>
                  <span>
                    <strong>{item.title}</strong>
                    <small>
                      {item.kind === "announcement"
                        ? "Announcement"
                        : (item.kind === "reunion" ? "Reunion" : "Event") +
                          " · " +
                          item.eventDate +
                          (item.eventTime ? " " + item.eventTime : "") +
                          (item.location ? " · " + item.location : "")}
                      {item.batches.length
                        ? " · batches " + item.batches.join(", ")
                        : " · all alumni"}
                      {item.kind !== "announcement" &&
                      item.status === "Published"
                        ? " · " +
                          item.responses.Going +
                          " going, " +
                          item.responses.Maybe +
                          " maybe"
                        : ""}
                    </small>
                  </span>
                  <Pill
                    tone={
                      item.status === "Published"
                        ? "good"
                        : item.status === "Draft"
                          ? "info"
                          : "muted"
                    }
                  >
                    {item.status}
                  </Pill>
                  {manage && item.status === "Draft" && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() =>
                        void act(
                          () =>
                            alumniServer.setPostStatus(item.id, "Published"),
                          "Published.",
                        )
                      }
                    >
                      Publish
                    </button>
                  )}
                  {manage && item.status === "Published" && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() =>
                        void act(
                          () =>
                            alumniServer.setPostStatus(item.id, "Cancelled"),
                          "Cancelled. Alumni were told.",
                        )
                      }
                    >
                      Cancel
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing posted yet.</Empty>
          )}
          {manage && (
            <form
              className="pk-form"
              onSubmit={(event) => {
                event.preventDefault();
                void act(
                  () =>
                    alumniServer.savePost(null, {
                      ...post,
                      batches: post.batches
                        .split(",")
                        .map((b) => b.trim())
                        .filter(Boolean),
                    }),
                  "Saved as a draft. Publish it when ready.",
                ).then((ok) => ok && setPost(blankPost));
              }}
            >
              <h3>New post</h3>
              <FormSteps
                steps={[
                  {
                    title: "Post",
                    content: (
                      <>
                        <div className="field-row">
                          <label>
                            Kind
                            <select
                              value={post.kind}
                              onChange={(e) =>
                                setPost({
                                  ...post,
                                  kind: e.target.value as AlumniPost["kind"],
                                })
                              }
                            >
                              <option value="event">Event</option>
                              <option value="reunion">Reunion</option>
                              <option value="announcement">Announcement</option>
                            </select>
                          </label>
                          <label>
                            Batches (blank for all)
                            <input
                              placeholder="2016, 2017"
                              value={post.batches}
                              onChange={(e) =>
                                setPost({ ...post, batches: e.target.value })
                              }
                            />
                          </label>
                        </div>
                        <label>
                          Title
                          <input
                            required
                            value={post.title}
                            onChange={(e) =>
                              setPost({ ...post, title: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Details
                          <textarea
                            required
                            rows={3}
                            value={post.body}
                            onChange={(e) =>
                              setPost({ ...post, body: e.target.value })
                            }
                          />
                        </label>
                      </>
                    ),
                  },
                  {
                    title: "When and where",
                    hidden: post.kind === "announcement",
                    content: (
                      <div className="field-row">
                        <label>
                          Date
                          <input
                            type="date"
                            required
                            value={post.eventDate}
                            onChange={(e) =>
                              setPost({ ...post, eventDate: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Time
                          <input
                            type="time"
                            value={post.eventTime}
                            onChange={(e) =>
                              setPost({ ...post, eventTime: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Place
                          <input
                            value={post.location}
                            onChange={(e) =>
                              setPost({ ...post, location: e.target.value })
                            }
                          />
                        </label>
                      </div>
                    ),
                  },
                ]}
                actions={
                  <button type="submit" className="button">
                    Save draft
                  </button>
                }
              />
            </form>
          )}
        </Card>

        <Card
          title="Mentoring and opportunities"
          icon={BriefcaseBusiness}
          subtitle="Ask alumni for help. Those who offered that kind of help are told first."
        >
          {data.opportunities.length ? (
            <ul className="pk-list">
              {data.opportunities.map((item) => (
                <li key={item.id}>
                  <span>
                    <strong>{item.title}</strong>
                    <small>
                      {opportunityLabels[item.kind]}
                      {item.closesOn ? " · closes " + item.closesOn : ""} ·{" "}
                      {item.details}
                    </small>
                    {item.responses.map((response) => (
                      <small key={response.profile}>
                        {response.name} ({response.batch}):{" "}
                        {response.message || "Offered to help"} ·{" "}
                        {response.status}
                        {manage && response.status === "Offered" && (
                          <>
                            {" "}
                            <button
                              type="button"
                              className="text-button"
                              onClick={() =>
                                void act(
                                  () =>
                                    alumniServer.decide(
                                      item.id,
                                      response.profile,
                                      "Accepted",
                                    ),
                                  "Accepted. They were told in the app.",
                                )
                              }
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              onClick={() =>
                                void act(
                                  () =>
                                    alumniServer.decide(
                                      item.id,
                                      response.profile,
                                      "Declined",
                                    ),
                                  "Declined politely.",
                                )
                              }
                            >
                              Decline
                            </button>
                          </>
                        )}
                      </small>
                    ))}
                  </span>
                  <Pill tone={item.status === "Open" ? "good" : "muted"}>
                    {item.status}
                  </Pill>
                  {manage && item.status === "Open" && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() =>
                        void act(
                          () =>
                            alumniServer.saveOpportunity(item.id, {
                              ...item,
                              status: "Closed",
                            }),
                          "Closed.",
                        )
                      }
                    >
                      Close
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No open requests.</Empty>
          )}
          {manage && (
            <form
              className="pk-form"
              onSubmit={(event) => {
                event.preventDefault();
                void act(
                  () => alumniServer.saveOpportunity(null, opportunity),
                  "Posted. Alumni who offered this help were told.",
                ).then(
                  (ok) =>
                    ok &&
                    setOpportunity({
                      kind: "mentoring",
                      title: "",
                      details: "",
                      closesOn: "",
                    }),
                );
              }}
            >
              <h3>New request</h3>
              <div className="field-row">
                <label>
                  Kind
                  <select
                    value={opportunity.kind}
                    onChange={(e) =>
                      setOpportunity({
                        ...opportunity,
                        kind: e.target.value as OpportunityKind,
                      })
                    }
                  >
                    {Object.entries(opportunityLabels).map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Closes
                  <input
                    type="date"
                    value={opportunity.closesOn}
                    onChange={(e) =>
                      setOpportunity({
                        ...opportunity,
                        closesOn: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <label>
                Title
                <input
                  required
                  value={opportunity.title}
                  onChange={(e) =>
                    setOpportunity({ ...opportunity, title: e.target.value })
                  }
                />
              </label>
              <label>
                Details
                <textarea
                  required
                  rows={3}
                  value={opportunity.details}
                  onChange={(e) =>
                    setOpportunity({ ...opportunity, details: e.target.value })
                  }
                />
              </label>
              <button type="submit" className="button">
                Post request
              </button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------- CSV import of historical alumni ----------

const template =
  "type,name,email,phone,student_number,batch,reason,last_position,date_of_birth\n" +
  "student,Anita Desai,anita@example.com,,ST-0412,2012,Graduated,Grade 12 A,1994-08-21\n" +
  "staff,Vikram Rao,vikram@example.com,,,2020,Retired,Mathematics teacher,\n";

export function AlumniImportPage() {
  const client = useIsClientSchool();
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (failure) {
      toast.show((failure as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <Card
        title="Import historical alumni"
        icon={FileUp}
        subtitle="Check the file first. Nothing is saved until you confirm, and nobody gets access until the school verifies and invites them."
      >
        <div className="pk-row">
          <label className="button button-outline file-button">
            <FileUp size={15} aria-hidden="true" /> Choose CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                if (file.size > 1_000_000)
                  return toast.show("The file must be under 1 MB.", "error");
                void file.text().then((text) => {
                  setCsv(text);
                  setPreview(null);
                });
              }}
            />
          </label>
          <button
            type="button"
            className="text-button"
            onClick={() =>
              downloadFile("alumni-template.csv", template, "text/csv")
            }
          >
            Download template
          </button>
        </div>
        <label className="pk-form">
          Or paste the rows
          <textarea
            rows={6}
            value={csv}
            onChange={(e) => {
              setCsv(e.target.value);
              setPreview(null);
            }}
            placeholder={template}
          />
        </label>
        <div className="pk-row">
          <button
            type="button"
            className="button button-outline"
            disabled={!client || !csv || busy}
            onClick={() =>
              void run(async () =>
                setPreview(await alumniServer.importPreview(csv)),
              )
            }
          >
            Check file
          </button>
          <button
            type="button"
            className="button"
            disabled={!client || !preview || preview.blocked > 0 || busy}
            onClick={() =>
              void run(async () => {
                const result = await alumniServer.importConfirm(csv);
                toast.show(
                  result.imported +
                    " alumni imported. Verify ages and invite them from the directory.",
                );
                setCsv("");
                setPreview(null);
              })
            }
          >
            Confirm import{preview ? " of " + preview.ready : ""}
          </button>
        </div>
        {preview && (
          <>
            <p>
              {preview.ready} ready · {preview.blocked} need fixing
              {preview.blocked ? " (fix them in the file and check again)" : ""}
            </p>
            <div className="table-scroll">
              <table className="pk-table">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Name</th>
                    <th>Type</th>
                    <th>Batch</th>
                    <th>Check</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((row) => (
                    <tr key={row.line}>
                      <td>{row.line}</td>
                      <td>
                        {row.name}
                        <small className="pk-muted"> {row.email}</small>
                      </td>
                      <td>{row.type}</td>
                      <td>{row.batch}</td>
                      <td>
                        {row.problems.map((text) => (
                          <Pill key={text} tone="danger">
                            {text}
                          </Pill>
                        ))}
                        {row.warnings.map((text) => (
                          <Pill key={text} tone="warn">
                            {text}
                          </Pill>
                        ))}
                        {!row.problems.length && !row.warnings.length && (
                          <Pill tone="good">Ready</Pill>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
