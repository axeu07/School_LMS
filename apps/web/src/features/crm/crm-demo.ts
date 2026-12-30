import type {
  ContactView,
  CrmOverview,
  CrmSettingsView,
  LeadsView,
  NewsletterView,
} from "@/services/server-crm";
import { leadStages } from "@/services/server-crm";

/*
 * Read-only sample records for demo schools: made-up people, so the CRM
 * pages can be shown without a website or a server.
 */

const day = 86_400_000;
const ago = (days: number, hours = 0) =>
  new Date(Date.now() - days * day - hours * 3_600_000).toISOString();
const ahead = (days: number) => new Date(Date.now() + days * day).toISOString();

const team = [
  { id: "t-admin", name: "Admissions Desk" },
  { id: "t-anita", name: "Anita Kapoor" },
];

const sampleLeads: LeadsView["leads"] = [
  ["Riya Sharma", "riya.sharma@example.test", "919800000101", "visit", "website", "Toddlers", "2-3 years", "Visit confirmed", "t-anita", "Show the garden and the reading corner", 2, 1],
  ["Kabir Mehta", "kabir.m@example.test", "", "callback", "website", "Nursery", "3-4 years", "New", "", "", 0, 0],
  ["Sara Thomas", "", "919800000103", "phone", "phone", "Playgroup", "1.5-2 years", "Contacted", "t-admin", "Send the visit times", 1, 3],
  ["Arjun Nair", "arjun.nair@example.test", "919800000104", "question", "social", "Nursery", "3-4 years", "Qualified", "t-anita", "Call back after 5 pm", -1, 5],
  ["Meher Gill", "meher.gill@example.test", "", "visit", "referral", "Toddlers", "2-3 years", "Attended", "t-anita", "Share the registration form after the reveal", 3, 8],
  ["Dev Iyer", "dev.iyer@example.test", "919800000106", "walk-in", "walk-in", "Kindergarten", "4-5 years", "Waitlisted", "t-admin", "", 0, 12],
  ["Leela Rao", "leela.rao@example.test", "", "callback", "event", "Playgroup", "2-3 years", "Closed", "t-admin", "", 0, 20],
].map(([name, email, phone, intent, source, programme, ageBand, stage, owner, nextAction, due, age], index) => ({
  id: "lead-" + (index + 1),
  contactId: "contact-" + (index + 1),
  name: name as string,
  email: email as string,
  phone: phone as string,
  needsReview: index === 3,
  intent: intent as string,
  source: source as string,
  programme: programme as string,
  ageBand: ageBand as string,
  stage: stage as string,
  owner: owner as string,
  ownerName: team.find((person) => person.id === owner)?.name ?? "",
  nextAction: nextAction as string,
  nextActionDue: nextAction ? ahead(due as number) : "",
  createdAt: ago(age as number, 2),
  lastActivityAt: ago(Math.max(0, (age as number) - 1)),
}));

export const sampleLeadsView: LeadsView = {
  leads: sampleLeads,
  team,
  stages: [...leadStages],
  intents: ["visit", "callback", "question", "phone", "walk-in", "other"],
  sources: ["website", "phone", "walk-in", "referral", "social", "event", "other"],
  channels: ["email", "phone", "whatsapp"],
};

export function sampleContact(leadId: string): ContactView {
  const lead = sampleLeads.find((item) => item.id === leadId) ?? sampleLeads[0];
  return {
    lead: lead.id,
    contact: {
      id: lead.contactId,
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      preferredChannel: lead.email ? "email" : "phone",
      needsReview: lead.needsReview,
      reviewNote: lead.needsReview
        ? "Phone 919800000104 also belongs to another contact. Check whether they are the same person."
        : "",
    },
    leads: [
      {
        id: lead.id,
        intent: lead.intent,
        source: lead.source,
        programme: lead.programme,
        ageBand: lead.ageBand,
        page: lead.source === "website" ? "/visit" : "",
        campaign: "",
        stage: lead.stage,
        owner: lead.owner,
        nextAction: lead.nextAction,
        nextActionDue: lead.nextActionDue,
        createdAt: lead.createdAt,
      },
    ],
    subscriber: lead.email ? { id: "sub-" + lead.id, status: "confirmed", confirmedAt: lead.createdAt } : null,
    timeline: [
      { id: "a3", kind: "note", body: "Parents asked about the settling-in weeks.", lead: lead.id, by: "Anita Kapoor", at: ago(0, 3) },
      { id: "a2", kind: "stage", body: "Stage: New → " + lead.stage + ".", lead: lead.id, by: "Admissions Desk", at: ago(1) },
      { id: "a1", kind: "created", body: "Lead added (" + lead.source + ", " + lead.intent + ").", lead: lead.id, by: "Admissions Desk", at: lead.createdAt },
    ],
    team,
  };
}

const byStage = Object.fromEntries(leadStages.map((stage) => [stage, sampleLeads.filter((lead) => lead.stage === stage).length]));

export const sampleOverview: CrmOverview = {
  releaseStage: "soft-launch",
  websiteUrl: "https://www.example-preschool.test",
  siteKeys: 1,
  leads: {
    total: sampleLeads.length,
    newThisWeek: 3,
    followUpsDue: 1,
    unassigned: 1,
    byStage: leadStages.map((stage) => ({ stage, count: byStage[stage] ?? 0 })),
  },
  contactsToReview: 1,
  subscribers: { pending: 2, confirmed: 14, unsubscribed: 1, bounced: 1 },
  emails: { waiting: 3, needAttention: 1 },
};

export const sampleNewsletter: NewsletterView = {
  releaseStage: "soft-launch",
  production: true,
  subscribers: [
    ["Priya", "priya.k@example.test", "confirmed", 6],
    ["Rahul", "rahul.v@example.test", "confirmed", 5],
    ["Nisha", "nisha.p@example.test", "pending", 0],
    ["Omar", "omar.s@example.test", "unsubscribed", 9],
    ["", "old.address@example.test", "bounced", 11],
  ].map(([firstName, email, status, days], index) => ({
    id: "sub-" + index,
    contactId: "contact-s" + index,
    email: email as string,
    firstName: firstName as string,
    status: status as NewsletterView["subscribers"][number]["status"],
    source: "welcome-page",
    createdAt: ago(days as number, 1),
    confirmedAt: status === "pending" ? "" : ago(days as number),
    unsubscribedAt: status === "unsubscribed" ? ago(2) : "",
    bouncedAt: status === "bounced" ? ago(10) : "",
    bounceNote: status === "bounced" ? "SMTP 550: mailbox not found" : "",
  })),
  queue: [
    { id: "j1", email: "Day 3", template: "day3", to: "rahul.v@example.test", dueAt: ago(0, 4), status: "queued", waitingFor: "Waiting for approved wording", attempts: 0, lastError: "", sentAt: "", logged: false },
    { id: "j2", email: "Day 7 (only after the reveal)", template: "day7", to: "priya.k@example.test", dueAt: ago(0, 2), status: "queued", waitingFor: "Waiting for the reveal", attempts: 0, lastError: "", sentAt: "", logged: false },
    { id: "j3", email: "Day 7 (only after the reveal)", template: "day7", to: "rahul.v@example.test", dueAt: ahead(1), status: "queued", waitingFor: "", attempts: 0, lastError: "", sentAt: "", logged: false },
    { id: "j4", email: "Welcome (on confirming)", template: "welcome", to: "old.address@example.test", dueAt: ago(10), status: "failed", waitingFor: "", attempts: 1, lastError: "SMTP 550: mailbox not found", sentAt: "", logged: false },
  ],
  recent: [
    { id: "j5", email: "Confirm subscription", template: "confirm", to: "nisha.p@example.test", dueAt: ago(0, 1), status: "sent", waitingFor: "", attempts: 1, lastError: "", sentAt: ago(0, 1), logged: false },
    { id: "j6", email: "Welcome (on confirming)", template: "welcome", to: "priya.k@example.test", dueAt: ago(6), status: "sent", waitingFor: "", attempts: 1, lastError: "", sentAt: ago(6), logged: false },
  ],
  emails: [
    { key: "confirm", label: "Confirm subscription", subject: "Confirm your {brand} subscription", approved: true, afterReveal: false },
    { key: "welcome", label: "Welcome (on confirming)", subject: "You're on the {brand} list", approved: true, afterReveal: false },
    { key: "day3", label: "Day 3", subject: "What helps us feel safe enough to be curious?", approved: false, afterReveal: false },
    { key: "day7", label: "Day 7 (only after the reveal)", subject: "Seven questions to take on a campus visit", approved: false, afterReveal: true },
  ],
  bounceTracking: "not-configured",
};

export const sampleSettings: CrmSettingsView = {
  websiteUrl: "https://www.example-preschool.test",
  releaseStage: "soft-launch",
  releaseStages: ["soft-launch", "revealed", "registration-open"],
  intakeOpen: false,
  contactHours: "Monday to Friday, 9 am to 5 pm",
  brandName: "Oak & Ivy",
  defaultBrand: "Oak & Ivy Demo",
  senderName: "Oak & Ivy",
  senderEmail: "hello@example-preschool.test",
  replyTo: "hello@example-preschool.test",
  secrecyProblems: [],
  emails: sampleNewsletter.emails.map((email) => ({
    ...email,
    subject: email.subject,
    body: "Hello{firstName},\n\n[Sample wording]\n\n{brand}",
    preview: "Hello Asha,\n\n[Sample wording]\n\nOak & Ivy",
    problem: "",
  })),
  keys: [
    { id: "k1", label: "Website", prefix: "sk_Ab3x", createdAt: ago(20), lastUsedAt: ago(0, 1), revokedAt: "" },
  ],
};
