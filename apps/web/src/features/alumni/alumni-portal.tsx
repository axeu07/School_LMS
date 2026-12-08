"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  CalendarDays,
  Download,
  Lock,
  Mail,
  Network,
  Plus,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { useAuthState } from "@/services/auth-store";
import { FormSteps } from "@/features/demo/form-steps";
import {
  alumniServer,
  offerKeys,
  offerLabels,
  opportunityLabels,
  useAlumniMe,
  useGuardianAlumni,
  usePeers,
  type Achievement,
  type AlumniMe,
  type Career,
  type Education,
  type GuardianAlumni,
  type OfferKey,
} from "@/services/server-alumni";
import { downloadFile } from "@/features/demo/download";
import { signOutTo } from "@/features/demo/session-guard";
import { useIsClientSchool } from "@/features/demo/school-modules";
import { useToast } from "@/features/demo/toast";
import {
  Avatar,
  Card,
  Empty,
  Note,
  PhotoField,
  Pill,
  Stat,
} from "@/features/preschool/ui";
import { demoMe, demoPeers } from "./alumni-demo";
import { DemoSampleNote, updatedLabel } from "./alumni-office";

type Profile = AlumniMe["profile"];

const offerColumns: Record<OfferKey, string> = {
  mentoring: "offersMentoring",
  "guest-lectures": "offersGuestLectures",
  internships: "offersInternships",
  jobs: "offersJobs",
  "school-support": "offersSchoolSupport",
};

const employmentOptions = [
  "",
  "Studying",
  "Employed",
  "Self-employed",
  "Looking for work",
  "Retired",
  "Other",
];

const loading = (
  <div className="pk-loading" aria-busy="true">
    <span />
    <span />
    <span />
  </div>
);

/** The alumnus's own data: the server's view, or the demo sample. */
function useMe() {
  const client = useIsClientSchool();
  const server = useAlumniMe(client);
  return {
    client,
    data: client ? server.view : demoMe,
    error: client ? server.error : undefined,
  };
}

function useAct() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await work();
      toast.show(success);
      return true;
    } catch (failure) {
      toast.show((failure as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { toast, busy, act };
}

function ConsentGate({
  profile,
  client,
  act,
  busy,
}: {
  profile: Profile;
  client: boolean;
  busy: boolean;
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  if (profile.consent) return null;
  return (
    <Card
      title="Keep your alumni profile with the school?"
      icon={ShieldCheck}
      tone="alert"
    >
      <p>
        The school always keeps its own record of your time here. Your alumni
        profile (what you do now, where you live, how you can help) is saved
        only if you agree. You can change this, download your data or erase the
        profile at any time from Privacy.
      </p>
      <button
        type="button"
        className="button"
        disabled={!client || busy}
        onClick={() =>
          void act(
            () => alumniServer.setConsent(true),
            "Thank you. You can now complete your profile.",
          )
        }
      >
        I agree
      </button>
    </Card>
  );
}

// ---------- Home ----------

export function AlumniHome() {
  const { client, data, error } = useMe();
  const { toast, busy, act } = useAct();
  if (error) return <Empty>{error}</Empty>;
  if (!data) return loading;
  const { profile } = data;
  const upcoming = data.posts.filter(
    (post) =>
      post.kind !== "announcement" && post.status === "Published" && !post.past,
  );
  const news = data.posts.filter(
    (post) => post.kind === "announcement" && post.status === "Published",
  );
  const open = data.opportunities.filter((item) => item.status === "Open");
  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <ConsentGate profile={profile} client={client} busy={busy} act={act} />
      <div className="pk-stats">
        <Stat
          icon={UserRound}
          label="Profile complete"
          value={profile.completeness.percent + "%"}
          hint={updatedLabel(profile.profileUpdatedAt)}
          tone={profile.completeness.percent >= 80 ? "good" : "warn"}
        />
        <Stat
          icon={CalendarDays}
          label="Upcoming events"
          value={upcoming.length}
        />
        <Stat
          icon={BriefcaseBusiness}
          label="Open requests"
          value={open.length}
          hint="Ways to help the school"
        />
      </div>
      {profile.consent && profile.completeness.missing.length > 0 && (
        <Note>
          Add these to complete your profile:{" "}
          {profile.completeness.missing.join(", ")}.
        </Note>
      )}
      <div className="pk-grid-2">
        <Card title="Coming up" icon={CalendarDays}>
          {upcoming.length ? (
            <ul className="pk-list">
              {upcoming.map((post) => (
                <li key={post.id}>
                  <span>
                    <strong>{post.title}</strong>
                    <small>
                      {post.eventDate} {post.eventTime}{" "}
                      {post.location && "· " + post.location}
                    </small>
                  </span>
                  {post.myResponse && (
                    <Pill tone="good">{post.myResponse}</Pill>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No events planned yet.</Empty>
          )}
        </Card>
        <Card title="School news" icon={Mail}>
          {news.length ? (
            <ul className="pk-list">
              {news.map((post) => (
                <li key={post.id}>
                  <span>
                    <strong>{post.title}</strong>
                    <small>{post.body}</small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No announcements yet.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------- My profile ----------

const blankEducation: Education = {
  institution: "",
  qualification: "",
  field: "",
  year: "",
};
const blankCareer: Career = { company: "", designation: "", from: "", to: "" };
const blankAchievement: Achievement = { title: "", year: "", detail: "" };

function ListEditor<T extends Record<string, string>>({
  title,
  rows,
  blank,
  fields,
  onChange,
}: {
  title: string;
  rows: T[];
  blank: T;
  fields: [keyof T & string, string][];
  onChange: (rows: T[]) => void;
}) {
  return (
    <fieldset className="pk-form">
      <legend>{title}</legend>
      {rows.map((row, index) => (
        <div className="field-row" key={index}>
          {fields.map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                value={row[key]}
                onChange={(e) =>
                  onChange(
                    rows.map((item, i) =>
                      i === index ? { ...item, [key]: e.target.value } : item,
                    ),
                  )
                }
              />
            </label>
          ))}
          <button
            type="button"
            className="text-button"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      {rows.length < 10 && (
        <button
          type="button"
          className="text-button"
          onClick={() => onChange([...rows, { ...blank }])}
        >
          <Plus size={14} aria-hidden="true" /> Add
        </button>
      )}
    </fieldset>
  );
}

function formOf(profile: Profile) {
  return {
    bio: profile.bio,
    contactEmail: profile.contactEmail,
    contactPhone: profile.contactPhone,
    city: profile.city,
    state: profile.state,
    country: profile.country,
    employmentStatus: profile.employmentStatus,
    company: profile.company,
    designation: profile.designation,
    industry: profile.industry,
    education: profile.education,
    career: profile.career,
    achievements: profile.achievements,
    linkedin: profile.linkedin,
    portfolio: profile.portfolio,
    website: profile.website,
    offers: profile.offers,
  };
}

export function AlumniProfilePage() {
  const { client, data, error } = useMe();
  if (error) return <Empty>{error}</Empty>;
  if (!data) return loading;
  // Keyed by the last update, so a save from the server resets the form.
  return (
    <ProfileForm
      key={data.profile.profileUpdatedAt ?? "new"}
      data={data}
      client={client}
    />
  );
}

function ProfileForm({ data, client }: { data: AlumniMe; client: boolean }) {
  const { toast, busy, act } = useAct();
  const profile = data.profile;
  const [form, setForm] = useState(() => formOf(profile));
  const [codes, setCodes] = useState({ email: "", phone: "" });
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const editable = client && profile.consent;
  const save = () => {
    const { offers, ...rest } = form;
    return act(
      () =>
        alumniServer.saveMe({
          ...rest,
          ...Object.fromEntries(
            offerKeys.map((key) => [offerColumns[key], offers[key]]),
          ),
        }),
      "Profile saved.",
    );
  };
  const contact = (channel: "email" | "phone") => {
    const verified =
      channel === "email"
        ? profile.contactEmailVerified
        : profile.contactPhoneVerified;
    const saved =
      channel === "email" ? profile.contactEmail : profile.contactPhone;
    const typed = channel === "email" ? form.contactEmail : form.contactPhone;
    if (!saved || typed !== saved) return null;
    if (verified) return <Pill tone="good">Confirmed</Pill>;
    return (
      <span className="pk-row">
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() =>
            void act(
              () => alumniServer.sendCode(channel),
              "Code sent. It expires shortly.",
            )
          }
        >
          Send code
        </button>
        <input
          aria-label="Code"
          inputMode="numeric"
          size={8}
          value={codes[channel]}
          onChange={(e) => setCodes({ ...codes, [channel]: e.target.value })}
        />
        <button
          type="button"
          className="text-button"
          disabled={busy || !codes[channel]}
          onClick={() =>
            void act(
              () => alumniServer.verifyCode(channel, codes[channel]),
              "Confirmed.",
            )
          }
        >
          Confirm
        </button>
      </span>
    );
  };
  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <ConsentGate profile={profile} client={client} busy={busy} act={act} />
      <Card
        title={profile.name}
        subtitle={
          "Batch " +
          profile.batch +
          " · " +
          profile.lastPosition +
          " · " +
          profile.completeness.percent +
          "% complete · " +
          updatedLabel(profile.profileUpdatedAt)
        }
        icon={UserRound}
      >
        <PhotoField
          value={profile.photo}
          name={profile.name}
          onChange={(photo) =>
            void act(
              () => alumniServer.setPhoto(photo),
              photo ? "Photo saved." : "Photo removed.",
            )
          }
          onError={(message) => toast.show(message, "error")}
        />
        <form
          className="pk-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (editable) void save();
          }}
        >
          <FormSteps
            steps={[
              {
                title: "About you",
                content: (
                  <fieldset disabled={!editable || busy} className="pk-stack">
                    <label>
                      About you
                      <textarea
                        rows={3}
                        maxLength={2000}
                        value={form.bio}
                        onChange={(e) => set({ bio: e.target.value })}
                      />
                    </label>
                    <div className="field-row">
                      <label>
                        Personal email
                        <input
                          type="email"
                          value={form.contactEmail}
                          onChange={(e) =>
                            set({ contactEmail: e.target.value })
                          }
                        />
                      </label>
                      {contact("email")}
                      <label>
                        Mobile number
                        <input
                          type="tel"
                          value={form.contactPhone}
                          onChange={(e) =>
                            set({ contactPhone: e.target.value })
                          }
                        />
                      </label>
                      {contact("phone")}
                    </div>
                    <div className="field-row">
                      <label>
                        City
                        <input
                          value={form.city}
                          onChange={(e) => set({ city: e.target.value })}
                        />
                      </label>
                      <label>
                        State
                        <input
                          value={form.state}
                          onChange={(e) => set({ state: e.target.value })}
                        />
                      </label>
                      <label>
                        Country
                        <input
                          value={form.country}
                          onChange={(e) => set({ country: e.target.value })}
                        />
                      </label>
                    </div>
                  </fieldset>
                ),
              },
              {
                title: "Work and career",
                content: (
                  <fieldset disabled={!editable || busy} className="pk-stack">
                    <div className="field-row">
                      <label>
                        Now
                        <select
                          value={form.employmentStatus}
                          onChange={(e) =>
                            set({ employmentStatus: e.target.value })
                          }
                        >
                          {employmentOptions.map((option) => (
                            <option key={option} value={option}>
                              {option || "Choose"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Company or institution
                        <input
                          value={form.company}
                          onChange={(e) => set({ company: e.target.value })}
                        />
                      </label>
                      <label>
                        Role
                        <input
                          value={form.designation}
                          onChange={(e) => set({ designation: e.target.value })}
                        />
                      </label>
                      <label>
                        Industry
                        <input
                          value={form.industry}
                          onChange={(e) => set({ industry: e.target.value })}
                        />
                      </label>
                    </div>
                    <ListEditor
                      title="Career"
                      rows={form.career}
                      blank={blankCareer}
                      onChange={(career) => set({ career })}
                      fields={[
                        ["company", "Company"],
                        ["designation", "Role"],
                        ["from", "From (YYYY-MM)"],
                        ["to", "To (blank if current)"],
                      ]}
                    />
                  </fieldset>
                ),
              },
              {
                title: "Education and achievements",
                content: (
                  <fieldset disabled={!editable || busy} className="pk-stack">
                    <ListEditor
                      title="Education"
                      rows={form.education}
                      blank={blankEducation}
                      onChange={(education) => set({ education })}
                      fields={[
                        ["institution", "Institution"],
                        ["qualification", "Qualification"],
                        ["field", "Field"],
                        ["year", "Year"],
                      ]}
                    />
                    <ListEditor
                      title="Achievements"
                      rows={form.achievements}
                      blank={blankAchievement}
                      onChange={(achievements) => set({ achievements })}
                      fields={[
                        ["title", "Achievement"],
                        ["year", "Year"],
                        ["detail", "Detail"],
                      ]}
                    />
                  </fieldset>
                ),
              },
              {
                title: "Links and help",
                content: (
                  <fieldset disabled={!editable || busy} className="pk-stack">
                    <div className="field-row">
                      <label>
                        LinkedIn
                        <input
                          type="url"
                          placeholder="https://"
                          value={form.linkedin}
                          onChange={(e) => set({ linkedin: e.target.value })}
                        />
                      </label>
                      <label>
                        Portfolio
                        <input
                          type="url"
                          placeholder="https://"
                          value={form.portfolio}
                          onChange={(e) => set({ portfolio: e.target.value })}
                        />
                      </label>
                      <label>
                        Website
                        <input
                          type="url"
                          placeholder="https://"
                          value={form.website}
                          onChange={(e) => set({ website: e.target.value })}
                        />
                      </label>
                    </div>
                    <fieldset>
                      <legend>I&apos;m happy to help with</legend>
                      {offerKeys.map((key) => (
                        <label key={key} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={form.offers[key]}
                            onChange={(e) =>
                              set({
                                offers: {
                                  ...form.offers,
                                  [key]: e.target.checked,
                                },
                              })
                            }
                          />
                          {offerLabels[key]}
                        </label>
                      ))}
                    </fieldset>
                  </fieldset>
                ),
              },
            ]}
            actions={
              <button
                type="submit"
                className="button"
                disabled={!editable || busy}
              >
                Save profile
              </button>
            }
          />
        </form>
        <Note>
          A changed email or mobile number must be confirmed with a code before
          the school uses it.
        </Note>
      </Card>
    </div>
  );
}

// ---------- Events and announcements ----------

export function AlumniEventsPage() {
  const { client, data, error } = useMe();
  const { toast, busy, act } = useAct();
  if (error) return <Empty>{error}</Empty>;
  if (!data) return loading;
  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <Card title="Events, reunions and announcements" icon={CalendarDays}>
        {data.posts.length ? (
          <ul className="pk-list">
            {data.posts.map((post) => (
              <li key={post.id}>
                <span>
                  <strong>{post.title}</strong>
                  <small>
                    {post.kind === "announcement"
                      ? "Announcement"
                      : post.eventDate +
                        (post.eventTime ? " " + post.eventTime : "") +
                        (post.location ? " · " + post.location : "")}
                  </small>
                  <small>{post.body}</small>
                </span>
                {post.status === "Cancelled" ? (
                  <Pill tone="muted">Cancelled</Pill>
                ) : post.kind === "announcement" ? null : post.past ? (
                  <Pill tone="muted">Past</Pill>
                ) : (
                  <span className="pk-row">
                    {(["Going", "Maybe", "Not going"] as const).map(
                      (answer) => (
                        <button
                          key={answer}
                          type="button"
                          className={
                            post.myResponse === answer
                              ? "button"
                              : "button button-outline"
                          }
                          disabled={!client || busy}
                          onClick={() =>
                            void act(
                              () => alumniServer.respond(post.id, answer),
                              "Response saved.",
                            )
                          }
                        >
                          {answer}
                        </button>
                      ),
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            Nothing yet. The school will post events and reunions here.
          </Empty>
        )}
      </Card>
    </div>
  );
}

// ---------- Mentoring and opportunities ----------

export function AlumniOpportunitiesPage() {
  const { client, data, error } = useMe();
  const { toast, busy, act } = useAct();
  const [messages, setMessages] = useState<Record<string, string>>({});
  if (error) return <Empty>{error}</Empty>;
  if (!data) return loading;
  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <Card
        title="Ways to help the school"
        icon={BriefcaseBusiness}
        subtitle="The school posts these. Offer to help, and the school will reply in the app."
      >
        {data.opportunities.length ? (
          <ul className="pk-list">
            {data.opportunities.map((item) => (
              <li key={item.id}>
                <span>
                  <strong>{item.title}</strong>
                  <small>
                    {opportunityLabels[item.kind]}
                    {item.closesOn ? " · closes " + item.closesOn : ""}
                  </small>
                  <small>{item.details}</small>
                  {item.myStatus && (
                    <small>
                      Your offer: {item.myMessage || "Offered to help"}
                    </small>
                  )}
                </span>
                {item.myStatus && (
                  <Pill
                    tone={
                      item.myStatus === "Accepted"
                        ? "good"
                        : item.myStatus === "Declined" ||
                            item.myStatus === "Withdrawn"
                          ? "muted"
                          : "info"
                    }
                  >
                    {item.myStatus}
                  </Pill>
                )}
                {item.status === "Open" &&
                  (!item.myStatus || item.myStatus === "Withdrawn") && (
                    <span className="pk-row">
                      <input
                        aria-label="Message to the school"
                        placeholder="How you can help (optional)"
                        value={messages[item.id] ?? ""}
                        onChange={(e) =>
                          setMessages({
                            ...messages,
                            [item.id]: e.target.value,
                          })
                        }
                      />
                      <button
                        type="button"
                        className="button"
                        disabled={!client || busy || !data.profile.consent}
                        onClick={() =>
                          void act(
                            () =>
                              alumniServer.offer(item.id, {
                                message: messages[item.id],
                              }),
                            "Offer sent. Thank you.",
                          )
                        }
                      >
                        Offer to help
                      </button>
                    </span>
                  )}
                {item.myStatus === "Offered" && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={!client || busy}
                    onClick={() =>
                      void act(
                        () => alumniServer.offer(item.id, { withdraw: true }),
                        "Offer withdrawn.",
                      )
                    }
                  >
                    Withdraw
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No open requests right now.</Empty>
        )}
      </Card>
    </div>
  );
}

// ---------- Fellow alumni (opt-in) ----------

export function AlumniNetworkPage() {
  const { client, data } = useMe();
  const { toast, busy, act } = useAct();
  const server = usePeers(
    client && !!data?.profile.consent && data.profile.visibility === "alumni",
  );
  const peers = client ? server.view : demoPeers;
  const [q, setQ] = useState("");
  if (!data) return loading;
  const listed = data.profile.consent && data.profile.visibility === "alumni";
  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <Card
        title="Fellow alumni"
        icon={Network}
        subtitle="Only alumni who chose to be listed appear here, and only with their name, batch, city and work. Contact details are never shown."
      >
        {!listed ? (
          <>
            <Note>
              You see fellow alumni once you list yourself. Your profile is
              visible only to the school now.
            </Note>
            <button
              type="button"
              className="button"
              disabled={!client || busy || !data.profile.consent}
              onClick={() =>
                void act(
                  () => alumniServer.saveMe({ visibility: "alumni" }),
                  "You're now listed for fellow alumni.",
                )
              }
            >
              List me for fellow alumni
            </button>
          </>
        ) : server.error ? (
          <Empty>{server.error}</Empty>
        ) : !peers ? (
          loading
        ) : (
          <>
            <form
              className="pk-toolbar"
              onSubmit={(event) => {
                event.preventDefault();
                if (client) void alumniServer.loadPeers({ q });
              }}
            >
              <input
                aria-label="Search"
                placeholder="Name, batch, city or company"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <button type="submit" className="button" disabled={!client}>
                Search
              </button>
            </form>
            {peers.rows.length ? (
              <ul className="pk-list">
                {peers.rows.map((peer) => (
                  <li key={peer.id}>
                    <span className="pk-row">
                      <Avatar name={peer.name} size={36} />
                      <span>
                        <strong>{peer.name}</strong>
                        <small>
                          {peer.types.includes("staff")
                            ? "Former staff"
                            : "Batch " + peer.batch}{" "}
                          ·{" "}
                          {[peer.city, peer.country].filter(Boolean).join(", ")}
                        </small>
                        <small>
                          {[peer.designation, peer.company, peer.industry]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </span>
                    </span>
                    {peer.offers.map((key) => (
                      <Pill key={key} tone="info">
                        {offerLabels[key]}
                      </Pill>
                    ))}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No other alumni are listed yet.</Empty>
            )}
            <button
              type="button"
              className="text-button"
              disabled={!client || busy}
              onClick={() =>
                void act(
                  () => alumniServer.saveMe({ visibility: "school" }),
                  "You're no longer listed.",
                )
              }
            >
              Stop listing me
            </button>
          </>
        )}
      </Card>
    </div>
  );
}

// ---------- Privacy and sign-in ----------

export function AlumniPrivacyPage() {
  const { client, data, error } = useMe();
  const { toast, busy, act } = useAct();
  const { session } = useAuthState();
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  if (error) return <Empty>{error}</Empty>;
  if (!data) return loading;
  const { profile } = data;
  const toggle = (patch: Record<string, boolean | string>) =>
    act(() => alumniServer.saveMe(patch), "Saved.");
  const leave = () => session && signOutTo(router, session, "signedOut");
  return (
    <div className="pk-stack">
      {toast.element}
      {!client && <DemoSampleNote />}
      <Card title="Who sees your profile" icon={Lock}>
        <fieldset
          className="pk-form"
          disabled={!client || busy || !profile.consent}
        >
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={profile.visibility === "alumni"}
              onChange={(e) =>
                void act(
                  () =>
                    alumniServer.saveMe({
                      visibility: e.target.checked ? "alumni" : "school",
                    }),
                  "Saved.",
                )
              }
            />
            List me for fellow alumni (name, batch, city and work only)
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={profile.schoolMayContact}
              onChange={(e) =>
                void toggle({ schoolMayContact: e.target.checked })
              }
            />
            The school may contact me on my confirmed email or mobile
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={profile.notify.announcements}
              onChange={(e) =>
                void toggle({ notifyAnnouncements: e.target.checked })
              }
            />
            Tell me about school announcements
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={profile.notify.events}
              onChange={(e) => void toggle({ notifyEvents: e.target.checked })}
            />
            Tell me about events and reunions
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={profile.notify.opportunities}
              onChange={(e) =>
                void toggle({ notifyOpportunities: e.target.checked })
              }
            />
            Tell me when the school needs help I offered
          </label>
        </fieldset>
        <Note>
          Your personal contact details are never shown to other alumni.
        </Note>
      </Card>

      <Card title="Signing in for the long term" icon={Mail}>
        <p>
          You sign in with {profile.signInEmail || "your student number"}.
          {profile.canUseForSignIn &&
            " Your confirmed personal email can become your sign-in, so you keep access after leaving."}
        </p>
        {profile.canUseForSignIn && (
          <button
            type="button"
            className="button button-outline"
            disabled={!client || busy}
            onClick={() =>
              void act(
                () => alumniServer.useEmailForSignIn(),
                "Your personal email is now your sign-in. Use Forgot password if you ever lose access.",
              )
            }
          >
            Sign in with {profile.contactEmail}
          </button>
        )}
      </Card>

      <Card title="Your data" icon={ShieldCheck}>
        <div className="pk-row">
          <button
            type="button"
            className="button button-outline"
            disabled={!client || busy}
            onClick={() =>
              void act(
                async () =>
                  downloadFile(
                    "my-alumni-profile.json",
                    JSON.stringify(await alumniServer.exportMine(), null, 2),
                    "application/json",
                  ),
                "Downloaded.",
              )
            }
          >
            <Download size={15} aria-hidden="true" /> Download my data
          </button>
          {profile.consent ? (
            <button
              type="button"
              className="button button-outline"
              disabled={!client || busy}
              onClick={() =>
                void act(
                  () => alumniServer.setConsent(false),
                  "Consent withdrawn. The school now keeps only its own record of your time here.",
                )
              }
            >
              Withdraw consent
            </button>
          ) : (
            <button
              type="button"
              className="button"
              disabled={!client || busy}
              onClick={() =>
                void act(() => alumniServer.setConsent(true), "Thank you.")
              }
            >
              Give consent again
            </button>
          )}
          <button
            type="button"
            className="button button-outline"
            disabled={!client || busy}
            onClick={() =>
              void act(
                alumniServer.deactivate,
                "Your alumni access is switched off. Ask the school to restore it.",
              ).then((ok) => ok && leave())
            }
          >
            Switch off my alumni access
          </button>
        </div>
        <form
          className="pk-form"
          onSubmit={(event) => {
            event.preventDefault();
            void act(
              alumniServer.erase,
              "Your alumni profile was erased.",
            ).then((ok) => ok && leave());
          }}
        >
          <label>
            Erase my alumni profile. Type ERASE to confirm. The school keeps
            only the record of your enrolment or employment, as the law
            requires.
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
          <button
            type="submit"
            className="button button-danger"
            disabled={!client || busy || confirm !== "ERASE"}
          >
            <Trash2 size={15} aria-hidden="true" /> Erase profile
          </button>
        </form>
      </Card>
    </div>
  );
}

// ---------- Guardians of minor alumni ----------

type Child = GuardianAlumni["children"][number];

function GuardianChild({ child }: { child: Child }) {
  const { toast, busy, act } = useAct();
  const [form, setForm] = useState({
    bio: child.bio,
    city: child.city,
    state: child.state,
    country: child.country,
    education: child.education,
    achievements: child.achievements,
  });
  const [confirm, setConfirm] = useState("");
  return (
    <Card
      title={child.name}
      subtitle={
        "Batch " +
        child.batch +
        " · " +
        child.lastPosition +
        " · " +
        updatedLabel(child.profileUpdatedAt)
      }
      icon={UserRound}
    >
      {toast.element}
      <Note>
        You manage this alumni profile until the school verifies {child.name} is
        18. Then it becomes theirs alone.
      </Note>
      {!child.consent ? (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() =>
            void act(
              () => alumniServer.guardianConsent(child.id, true),
              "Thank you. You can now complete the profile.",
            )
          }
        >
          Agree to the school keeping an alumni profile
        </button>
      ) : (
        <>
          <PhotoField
            value={child.photo}
            name={child.name}
            onChange={(photo) =>
              void act(
                () => alumniServer.guardianPhoto(child.id, photo),
                "Photo saved.",
              )
            }
            onError={(message) => toast.show(message, "error")}
          />
          <form
            className="pk-form"
            onSubmit={(event) => {
              event.preventDefault();
              void act(
                () => alumniServer.guardianSave(child.id, form),
                "Saved.",
              );
            }}
          >
            <FormSteps
              steps={[
                {
                  title: "About",
                  content: (
                    <fieldset disabled={busy} className="pk-stack">
                      <label>
                        About
                        <textarea
                          rows={2}
                          value={form.bio}
                          onChange={(e) =>
                            setForm({ ...form, bio: e.target.value })
                          }
                        />
                      </label>
                      <div className="field-row">
                        <label>
                          City
                          <input
                            value={form.city}
                            onChange={(e) =>
                              setForm({ ...form, city: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          State
                          <input
                            value={form.state}
                            onChange={(e) =>
                              setForm({ ...form, state: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Country
                          <input
                            value={form.country}
                            onChange={(e) =>
                              setForm({ ...form, country: e.target.value })
                            }
                          />
                        </label>
                      </div>
                    </fieldset>
                  ),
                },
                {
                  title: "Education and achievements",
                  content: (
                    <fieldset disabled={busy} className="pk-stack">
                      <ListEditor
                        title="Education"
                        rows={form.education}
                        blank={blankEducation}
                        onChange={(education) =>
                          setForm({ ...form, education })
                        }
                        fields={[
                          ["institution", "School or institution"],
                          ["qualification", "Grade or course"],
                          ["year", "Year"],
                        ]}
                      />
                      <ListEditor
                        title="Achievements"
                        rows={form.achievements}
                        blank={blankAchievement}
                        onChange={(achievements) =>
                          setForm({ ...form, achievements })
                        }
                        fields={[
                          ["title", "Achievement"],
                          ["year", "Year"],
                        ]}
                      />
                    </fieldset>
                  ),
                },
              ]}
              actions={
                <button type="submit" className="button" disabled={busy}>
                  Save
                </button>
              }
            />
          </form>
          <div className="pk-row">
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={() =>
                void act(
                  () => alumniServer.guardianConsent(child.id, false),
                  "Consent withdrawn.",
                )
              }
            >
              Withdraw consent
            </button>
            <input
              aria-label="Type ERASE to confirm"
              placeholder="Type ERASE"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
            <button
              type="button"
              className="button button-danger"
              disabled={busy || confirm !== "ERASE"}
              onClick={() =>
                void act(
                  () => alumniServer.guardianErase(child.id),
                  "Profile erased.",
                )
              }
            >
              Erase profile
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

export function GuardianAlumniPage() {
  const client = useIsClientSchool();
  const server = useGuardianAlumni(client);
  if (!client)
    return (
      <div className="pk-stack">
        <DemoSampleNote />
        <Empty>
          Guardians manage a former student&apos;s alumni profile here until the
          school verifies they are 18.
        </Empty>
      </div>
    );
  if (server.error) return <Empty>{server.error}</Empty>;
  if (!server.view) return loading;
  return (
    <div className="pk-stack">
      {server.view.children.length ? (
        server.view.children.map((child) => (
          <GuardianChild
            key={child.id + (child.profileUpdatedAt ?? "")}
            child={child}
          />
        ))
      ) : (
        <Empty>
          None of your children has a guardian-managed alumni profile. Adult
          alumni manage their own.
        </Empty>
      )}
    </div>
  );
}
