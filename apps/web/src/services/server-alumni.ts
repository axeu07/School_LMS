"use client";

import { api, ApiError } from "./api-client";
import { createServerStore } from "./care/server-store";

/**
 * Phase 4C alumni and community. A client school's records live on the
 * server (GET /school/lifecycle and /school/alumni/*); demo schools show a
 * read-only sample (features/alumni/alumni-demo.ts). The server applies
 * every rule: privacy, consent, guardians and module switches.
 */

export type Capacity = "student" | "staff";
export type Completeness = { percent: number; missing: string[] };
export type AccountState =
  | "erased"
  | "rejoined"
  | "guardian-managed"
  | "suspended"
  | "deactivated"
  | "awaiting-acceptance"
  | "active"
  | "invited"
  | "not-invited"
  | "no-sign-in-details";

export type AlumniRecord = {
  id: string;
  member: string;
  name: string;
  types: Capacity[];
  batch: string;
  lastPosition: string;
  reason: string;
  exitedOn: string;
  guardianManaged: boolean;
  account: AccountState;
  consent: boolean;
  visibility: "school" | "alumni";
  profileUpdatedAt: string | null;
  reminderSentAt: string | null;
  completeness: Completeness;
};

export type Education = { institution: string; qualification: string; field: string; year: string };
export type Career = { company: string; designation: string; from: string; to: string };
export type Achievement = { title: string; year: string; detail: string };
export const offerKeys = [
  "mentoring",
  "guest-lectures",
  "internships",
  "jobs",
  "school-support",
] as const;
export type OfferKey = (typeof offerKeys)[number];
export const offerLabels: Record<OfferKey, string> = {
  mentoring: "Mentoring students",
  "guest-lectures": "Guest lectures",
  internships: "Offering internships",
  jobs: "Sharing job openings",
  "school-support": "Supporting the school",
};

export type SelfReported = {
  bio: string;
  contactEmail: string;
  contactEmailVerified: boolean;
  contactPhone: string;
  contactPhoneVerified: boolean;
  city: string;
  state: string;
  country: string;
  employmentStatus: string;
  company: string;
  designation: string;
  industry: string;
  education: Education[];
  career: Career[];
  achievements: Achievement[];
  linkedin: string;
  portfolio: string;
  website: string;
  offers: Record<OfferKey, boolean>;
};

export type DirectoryRow = AlumniRecord & {
  city: string;
  country: string;
  company: string;
  designation: string;
  industry: string;
};
export type Directory = {
  total: number;
  page: number;
  pages: number;
  pageSize: number;
  batches: string[];
  rows: DirectoryRow[];
};
export type Tally = { label: string; count: number }[];
export type AlumniStats = {
  total: number;
  students: number;
  staff: number;
  guardianManaged: number;
  signedUp: number;
  consented: number;
  outOfDate: number;
  averageCompleteness: number;
  byIndustry: Tally;
  byEmployer: Tally;
  byEmployment: Tally;
  byCountry: Tally;
  byBatch: Tally;
  contributions: Tally;
};
export type AlumniDetail = AlumniRecord & {
  selfReported: SelfReported | null;
  schoolMayContact: boolean;
  photo: string;
  dateOfBirth: string;
  history: {
    capacity: Capacity;
    reason: string;
    effectiveOn: string;
    lastPosition: string;
    rejoined: boolean;
  }[];
  events: { title: string; response: string }[];
  opportunities: { title: string; status: string }[];
};

export type AlumniPost = {
  id: string;
  kind: "announcement" | "event" | "reunion";
  title: string;
  body: string;
  eventDate: string;
  eventTime: string;
  location: string;
  batches: string[];
  status: "Draft" | "Published" | "Cancelled";
  publishedAt: string | null;
};
export type OpportunityKind =
  | "mentoring"
  | "guest-lecture"
  | "internship"
  | "job"
  | "school-support";
export const opportunityLabels: Record<OpportunityKind, string> = {
  mentoring: "Mentoring",
  "guest-lecture": "Guest lecture",
  internship: "Internship",
  job: "Job",
  "school-support": "School support",
};
export type Opportunity = {
  id: string;
  kind: OpportunityKind;
  title: string;
  details: string;
  closesOn: string;
  status: "Open" | "Closed";
};
export type AdminCommunity = {
  posts: (AlumniPost & { responses: Record<string, number> })[];
  opportunities: (Opportunity & {
    responses: {
      profile: string;
      name: string;
      batch: string;
      message: string;
      status: string;
      at: string;
    }[];
  })[];
};

export type AlumniMe = {
  today: string;
  school: string;
  profile: AlumniRecord &
    SelfReported & {
      photo: string;
      schoolMayContact: boolean;
      notify: { announcements: boolean; events: boolean; opportunities: boolean };
      consentAt: string | null;
      consentWithdrawnAt: string | null;
      signInEmail: string;
      canUseForSignIn: boolean;
    };
  posts: (AlumniPost & { myResponse: string; past: boolean })[];
  opportunities: (Opportunity & { myStatus: string; myMessage: string })[];
};

export type Peers = {
  total: number;
  page: number;
  pages: number;
  listed: boolean;
  rows: {
    id: string;
    name: string;
    types: Capacity[];
    batch: string;
    city: string;
    country: string;
    company: string;
    designation: string;
    industry: string;
    offers: OfferKey[];
  }[];
};

export type GuardianAlumni = {
  children: (AlumniRecord & {
    bio: string;
    city: string;
    state: string;
    country: string;
    education: Education[];
    achievements: Achievement[];
    notify: { announcements: boolean; events: boolean };
    consentAt: string | null;
    consentWithdrawnAt: string | null;
    photo: string;
  })[];
};

export type LifecycleView = {
  today: string;
  people: { id: string; name: string; capacities: Capacity[]; roles: string[] }[];
  exits: {
    id: string;
    member: string;
    name: string;
    capacity: Capacity;
    reason: string;
    effectiveOn: string;
    lastPosition: string;
    source: "exit" | "import";
    rejoined: string | null;
  }[];
  classes: {
    id: string;
    name: string;
    graduating: boolean;
    sections: {
      id: string;
      name: string;
      year: string;
      yearStatus: string;
      enrolled: number;
    }[];
  }[];
};
export type GraduationPreview = {
  section: string;
  name: string;
  year: string;
  graduating: boolean;
  yearOpen: boolean;
  students: { id: string; name: string; graduated: boolean }[];
};

export type ImportPreview = {
  ready: number;
  blocked: number;
  rows: {
    line: number;
    type: Capacity;
    name: string;
    email: string;
    batch: string;
    reason: string;
    problems: string[];
    warnings: string[];
  }[];
};

/** Runs a request; throws an Error with the server's message. */
async function call<T>(path: string, method = "GET", body?: unknown) {
  try {
    return await api<T>(path, { method, body });
  } catch (error) {
    if (error instanceof ApiError) throw new Error(error.message);
    throw error;
  }
}

const lifecycle = createServerStore<LifecycleView>("/school/lifecycle");
const me = createServerStore<AlumniMe>("/school/alumni/me");
const community = createServerStore<AdminCommunity>("/school/alumni/posts");
const stats = createServerStore<AlumniStats>("/school/alumni/stats");
const directory = createServerStore<Directory>("/school/alumni/directory");
const peers = createServerStore<Peers>("/school/alumni/peers");
const guardian = createServerStore<GuardianAlumni>("/school/alumni/guardian");

export const useLifecycle = lifecycle.useView;
export const useAlumniMe = me.useView;
export const useCommunity = community.useView;
export const useAlumniStats = stats.useView;
export const useDirectory = directory.useView;
export const usePeers = peers.useView;
export const useGuardianAlumni = guardian.useView;

const query = (params: Record<string, string>) => {
  const search = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value),
  ).toString();
  return search ? "?" + search : "";
};

export const alumniServer = {
  // ----- Lifecycle (People) -----
  setGraduating: (id: string, graduating: boolean) =>
    lifecycle.run("/classes/" + id, "PUT", { graduating }),
  graduationPreview: (section: string) =>
    call<GraduationPreview>("/school/lifecycle/graduate/" + section),
  graduate: async (body: { section: string; effectiveOn: string; students: string[] }) => {
    const result = await call<{ graduated: number; alreadyGraduated: number }>(
      "/school/lifecycle/graduate",
      "POST",
      body,
    );
    await lifecycle.load("", true);
    return result;
  },
  recordExit: (body: {
    member: string;
    capacity: Capacity;
    reason: string;
    effectiveOn: string;
    note?: string;
    dateOfBirth?: string;
  }) => lifecycle.run("/exits", "POST", body),
  rejoin: (id: string) => lifecycle.run("/exits/" + id + "/rejoin", "POST"),

  // ----- Office -----
  loadDirectory: (params: Record<string, string>) =>
    directory.load(query(params), true),
  reloadStats: () => stats.load("", true),
  detail: (id: string) => call<AlumniDetail>("/school/alumni/profiles/" + id),
  verifyAdult: (id: string, dateOfBirth: string) =>
    call<AlumniDetail>("/school/alumni/profiles/" + id + "/adult", "POST", { dateOfBirth }),
  invite: (id: string) =>
    call<{ sent: boolean; code: string; studentNumber: string }>(
      "/school/alumni/profiles/" + id + "/invite",
      "POST",
    ),
  setAccess: (id: string, active: boolean) =>
    call<AlumniDetail>("/school/alumni/profiles/" + id + "/access", "PUT", { active }),
  remind: (ids?: string[]) =>
    call<{ sent: number; skipped: number }>("/school/alumni/reminders", "POST", { ids }),
  exportCsv: (params: Record<string, string>) =>
    call<{ filename: string; csv: string }>("/school/alumni/export" + query(params)),
  importPreview: (csv: string) =>
    call<ImportPreview>("/school/alumni/import/preview", "POST", { csv }),
  importConfirm: (csv: string) =>
    call<{ imported: number }>("/school/alumni/import/confirm", "POST", { csv, confirm: true }),
  savePost: (
    id: string | null,
    body: Omit<AlumniPost, "id" | "status" | "publishedAt">,
  ) => (id ? community.run("/" + id, "PUT", body) : community.run("", "POST", body)),
  setPostStatus: (id: string, status: "Published" | "Cancelled") =>
    community.run("/" + id + "/status", "PUT", { status }),
  saveOpportunity: async (
    id: string | null,
    body: { kind: OpportunityKind; title: string; details: string; closesOn: string; status?: string },
  ) => {
    const result = await call<AdminCommunity>(
      "/school/alumni/opportunities" + (id ? "/" + id : ""),
      id ? "PUT" : "POST",
      { ...body, closesOn: body.closesOn || undefined },
    );
    await community.load("", true);
    return result;
  },
  decide: async (opportunity: string, profile: string, status: "Accepted" | "Declined") => {
    await call("/school/alumni/opportunities/" + opportunity + "/responses/" + profile, "PUT", {
      status,
    });
    await community.load("", true);
  },

  // ----- The alumnus -----
  saveMe: (body: Record<string, unknown>) => me.run("", "PUT", body),
  setPhoto: (photo: string) => me.run("/photo", "PUT", { photo }),
  setConsent: (consent: boolean) => me.run("/consent", "PUT", { consent }),
  sendCode: (channel: "email" | "phone") =>
    call("/school/alumni/me/contact/send", "POST", { channel }),
  verifyCode: (channel: "email" | "phone", code: string) =>
    me.run("/contact/verify", "POST", { channel, code }),
  useEmailForSignIn: () => me.run("/contact/sign-in-email", "POST"),
  exportMine: () => call<unknown>("/school/alumni/me/export"),
  deactivate: () => call("/school/alumni/me/deactivate", "POST"),
  erase: () => call("/school/alumni/me/erase", "POST", { confirm: "ERASE" }),
  respond: async (post: string, response: string) => {
    await call("/school/alumni/posts/" + post + "/response", "PUT", { response });
    await me.load("", true);
  },
  offer: async (opportunity: string, body: { message?: string; withdraw?: boolean }) => {
    await call("/school/alumni/opportunities/" + opportunity + "/offer", "PUT", body);
    await me.load("", true);
  },
  loadPeers: (params: Record<string, string>) => peers.load(query(params), true),

  // ----- Guardians of minor alumni -----
  guardianSave: (id: string, body: Record<string, unknown>) =>
    guardian.run("/" + id, "PUT", body),
  guardianPhoto: (id: string, photo: string) =>
    guardian.run("/" + id + "/photo", "PUT", { photo }),
  guardianConsent: (id: string, consent: boolean) =>
    guardian.run("/" + id + "/consent", "PUT", { consent }),
  guardianErase: (id: string) =>
    guardian.run("/" + id + "/erase", "POST", { confirm: "ERASE" }),
};
