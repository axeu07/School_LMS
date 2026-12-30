"use client";

import { api, ApiError } from "./api-client";
import { createServerStore } from "./care/server-store";

/* The CRM's records for a client school (apps/api/src/modules/crm). */

export const leadStages = [
  "New",
  "Assigned",
  "Contacted",
  "Qualified",
  "Visit requested",
  "Visit confirmed",
  "Attended",
  "Registration started",
  "Paid",
  "School decision",
  "Closed",
  "Waitlisted",
] as const;
export type LeadStage = (typeof leadStages)[number];

export type TeamMember = { id: string; name: string };

export type CrmOverview = {
  releaseStage: string;
  websiteUrl: string;
  siteKeys: number;
  leads: {
    total: number;
    newThisWeek: number;
    followUpsDue: number;
    unassigned: number;
    byStage: { stage: string; count: number }[];
  };
  contactsToReview: number;
  subscribers: {
    pending: number;
    confirmed: number;
    unsubscribed: number;
    bounced: number;
  };
  emails: { waiting: number; needAttention: number };
};

export type LeadRow = {
  id: string;
  contactId: string;
  name: string;
  email: string;
  phone: string;
  needsReview: boolean;
  intent: string;
  source: string;
  programme: string;
  ageBand: string;
  stage: string;
  owner: string;
  ownerName: string;
  nextAction: string;
  nextActionDue: string;
  createdAt: string;
  lastActivityAt: string;
};

export type LeadsView = {
  leads: LeadRow[];
  team: TeamMember[];
  stages: string[];
  intents: string[];
  sources: string[];
  channels: string[];
};

export type ContactView = {
  lead: string | null;
  contact: {
    id: string;
    name: string;
    email: string;
    phone: string;
    preferredChannel: string;
    needsReview: boolean;
    reviewNote: string;
  };
  leads: {
    id: string;
    intent: string;
    source: string;
    programme: string;
    ageBand: string;
    page: string;
    campaign: string;
    stage: string;
    owner: string;
    nextAction: string;
    nextActionDue: string;
    createdAt: string;
  }[];
  subscriber: { id: string; status: string; confirmedAt: string } | null;
  timeline: {
    id: string;
    kind: string;
    body: string;
    lead: string;
    by: string;
    at: string;
  }[];
  team: TeamMember[];
};

export type LeadInput = {
  name: string;
  email?: string;
  phone?: string;
  preferredChannel?: string;
  intent: string;
  source: string;
  programme?: string;
  ageBand?: string;
  page?: string;
  campaign?: string;
  note?: string;
  owner?: string;
};
export type LeadChange = {
  stage?: string;
  owner?: string | null;
  nextAction?: string;
  nextActionDue?: string | null;
  programme?: string;
  ageBand?: string;
  note?: string;
};

export type EmailJob = {
  id: string;
  email: string;
  template: string;
  to: string;
  dueAt: string;
  status: "queued" | "sending" | "sent" | "failed" | "cancelled" | "unknown";
  waitingFor: string;
  attempts: number;
  lastError: string;
  sentAt: string;
  logged: boolean;
};

export type NewsletterView = {
  releaseStage: string;
  production: boolean;
  subscribers: {
    id: string;
    contactId: string;
    email: string;
    firstName: string;
    status: "pending" | "confirmed" | "unsubscribed" | "bounced";
    source: string;
    createdAt: string;
    confirmedAt: string;
    unsubscribedAt: string;
    bouncedAt: string;
    bounceNote: string;
  }[];
  queue: EmailJob[];
  recent: EmailJob[];
  emails: {
    key: string;
    label: string;
    subject: string;
    approved: boolean;
    afterReveal: boolean;
  }[];
  bounceTracking: "not-configured";
};

export type SiteKey = {
  id: string;
  label: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string;
  revokedAt: string;
};

export type CrmSettingsView = {
  websiteUrl: string;
  releaseStage: string;
  releaseStages: string[];
  intakeOpen: boolean;
  contactHours: string;
  brandName: string;
  defaultBrand: string;
  senderName: string;
  senderEmail: string;
  replyTo: string;
  secrecyProblems: string[];
  emails: {
    key: string;
    label: string;
    subject: string;
    body: string;
    approved: boolean;
    afterReveal: boolean;
    preview: string;
    problem: string;
  }[];
  keys: SiteKey[];
};

export type SettingsInput = Partial<
  Pick<
    CrmSettingsView,
    | "websiteUrl"
    | "releaseStage"
    | "intakeOpen"
    | "contactHours"
    | "brandName"
    | "senderName"
    | "senderEmail"
    | "replyTo"
  >
>;

const overview = createServerStore<CrmOverview>("/school/crm/overview");
const leads = createServerStore<LeadsView>("/school/crm/leads");
const newsletter = createServerStore<NewsletterView>("/school/crm/newsletter");
const settings = createServerStore<CrmSettingsView>("/school/crm/settings");

export const useCrmOverview = overview.useView;
export const useCrmLeads = leads.useView;
export const useCrmNewsletter = newsletter.useView;
export const useCrmSettings = settings.useView;

async function call<T>(path: string, method: string, body?: unknown) {
  try {
    return await api<T>("/school/crm" + path, { method, body });
  } catch (error) {
    if (error instanceof ApiError) throw new Error(error.message);
    throw error;
  }
}

/** After a change to leads: the list and the overview read again. */
const refreshLeads = () => {
  void leads.load("", true);
  void overview.load("", true);
};

/** A newsletter action; the page and the overview read again. */
async function newsletterChange(path: string, body: unknown) {
  await call<NewsletterView>(path, "POST", body);
  await newsletter.load("", true);
  void overview.load("", true);
}

export const crmServer = {
  contact: (id: string) => call<ContactView>("/contacts/" + id, "GET"),
  lead: (id: string) => call<ContactView>("/leads/" + id, "GET"),
  async addLead(input: LeadInput) {
    const view = await call<ContactView>("/leads", "POST", input);
    refreshLeads();
    return view;
  },
  async changeLead(id: string, change: LeadChange) {
    const view = await call<ContactView>("/leads/" + id, "PATCH", change);
    refreshLeads();
    return view;
  },
  async addActivity(id: string, kind: "note" | "call", body: string) {
    const view = await call<ContactView>("/leads/" + id + "/activities", "POST", { kind, body });
    refreshLeads();
    return view;
  },
  async reviewed(contactId: string, note: string) {
    const view = await call<ContactView>("/contacts/" + contactId + "/reviewed", "POST", { note });
    refreshLeads();
    return view;
  },
  exportContact: (contactId: string) =>
    call<unknown>("/contacts/" + contactId + "/export", "GET"),
  async erase(contactId: string) {
    await call<unknown>("/contacts/" + contactId, "DELETE");
    refreshLeads();
    void newsletter.load("", true);
  },
  bounced: (id: string, note: string) =>
    newsletterChange("/subscribers/" + id + "/bounced", { note }),
  unsubscribe: (id: string) =>
    newsletterChange("/subscribers/" + id + "/unsubscribe", {}),
  job: (id: string, action: "retry" | "sent" | "cancel") =>
    newsletterChange("/jobs/" + id, { action }),
  async saveSettings(input: SettingsInput) {
    const view = await settings.run("", "PUT", input);
    void overview.load("", true);
    void newsletter.load("", true);
    return view;
  },
  saveEmail: (key: string, input: { subject: string; body: string; approved: boolean }) =>
    settings.run("/emails/" + key, "PUT", input),
  async createKey(label: string) {
    const made = await call<{ id: string; label: string; prefix: string; key: string }>("/keys", "POST", { label });
    void settings.load("", true);
    void overview.load("", true);
    return made;
  },
  async revokeKey(id: string) {
    await call<CrmSettingsView>("/keys/" + id + "/revoke", "POST");
    await settings.load("", true);
    void overview.load("", true);
  },
};
