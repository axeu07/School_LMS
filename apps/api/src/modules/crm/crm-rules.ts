import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * The CRM's fixed rules: values, matching, the secrecy check, email wording
 * and the tokens in links. No database access here.
 */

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

export const leadIntents = [
  "visit",
  "callback",
  "question",
  "phone",
  "walk-in",
  "other",
] as const;
export const leadSources = [
  "website",
  "phone",
  "walk-in",
  "referral",
  "social",
  "event",
  "other",
] as const;
export const channels = ["email", "phone", "whatsapp"] as const;
export const releaseStages = [
  "soft-launch",
  "revealed",
  "registration-open",
] as const;
export type ReleaseStage = (typeof releaseStages)[number];
export const subscriberStatuses = [
  "pending",
  "confirmed",
  "unsubscribed",
  "bounced",
] as const;
export type SubscriberStatus = (typeof subscriberStatuses)[number];

/* ---------- Matching ---------- */

const emailPattern = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

/** Lower-case and trimmed, or null when it isn't an email address. */
export function cleanEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && emailPattern.test(email) ? email : null;
}

/**
 * Digits with the country code: "098765 43210" and "+91 98765-43210" both
 * become 919876543210. A 10-digit number is taken as Indian.
 */
export function cleanPhone(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let digits = value.replace(/[\s().-]/g, "");
  if (!/^\+?\d+$/.test(digits)) return null;
  const international = digits.startsWith("+");
  digits = digits.replace(/^\+/, "");
  if (!international) {
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    if (digits.length === 10) digits = "91" + digits;
  }
  return /^\d{6,15}$/.test(digits) ? digits : null;
}

/* ---------- Secrecy before the reveal ---------- */

/**
 * Words that would tell the public what the school is, or which software
 * runs it. Until a school's release stage is "revealed", no email, sender,
 * link or public API reply may contain them.
 */
const revealing = [
  "pre-?school",
  "nursery",
  "kinder\\w*",
  "early[ -]years?",
  "play[ -]?(school|group)s?",
  "day[ -]?care",
  "cr[eè]che",
  "montessori",
  "toddlers?",
  "schools?",
  "campus",
  "admissions?",
  "programm?es?",
  "fees?",
  "registrations?",
  "register",
  "enrol(l?ment)?s?",
  "enroll(ment)?s?",
  "intake",
  "lms",
  "lesson ?box",
  "acadmaxis",
];
const revealingPattern = new RegExp("\\b(" + revealing.join("|") + ")\\b", "i");

/** The first revealing word in `text`, or null. */
export function revealingWord(text: string): string | null {
  return revealingPattern.exec(text)?.[0] ?? null;
}

/* ---------- Email wording ---------- */

export const emailKeys = ["confirm", "welcome", "day3", "day7"] as const;
export type EmailKey = (typeof emailKeys)[number];
export type EmailWording = { subject: string; body: string; approved: boolean };

/** When each newsletter email goes out, after the subscriber confirms. */
export const newsletterSeries: { key: EmailKey; afterDays: number }[] = [
  { key: "welcome", afterDays: 0 },
  { key: "day3", afterDays: 3 },
  { key: "day7", afterDays: 7 },
];

/** Emails that may go out only once the school is revealed. */
export const afterReveal: readonly EmailKey[] = ["day7"];

/**
 * Starting wording, marked as draft: the school edits and approves it in
 * Website settings. Placeholders: {brand}, {firstName}, {link}.
 */
export const draftEmails: Record<EmailKey, EmailWording> = {
  confirm: {
    subject: "Confirm your {brand} subscription",
    body: "Hello{firstName},\n\nPlease confirm that you would like to hear from {brand}:\n{link}\n\nThe link works for 48 hours. If you didn't ask for this, ignore this email and we won't write again.",
    approved: false,
  },
  welcome: {
    subject: "You're on the {brand} list",
    body: "Hello{firstName},\n\nThank you for confirming. We'll write now and then with what we're thinking about and making.\n\n{brand}",
    approved: false,
  },
  day3: {
    subject: "What helps us feel safe enough to be curious?",
    body: "Hello{firstName},\n\n[Draft: this letter needs the founder's wording.]\n\n{brand}",
    approved: false,
  },
  day7: {
    subject: "Seven questions to take on a campus visit",
    body: "Hello{firstName},\n\n[Draft: this letter needs the founder's wording.]\n\n{brand}",
    approved: false,
  },
};

export const emailLabels: Record<EmailKey, string> = {
  confirm: "Confirm subscription",
  welcome: "Welcome (on confirming)",
  day3: "Day 3",
  day7: "Day 7 (only after the reveal)",
};

/** The school's wording for each email: its own, else the draft. */
export function wordingOf(stored: unknown): Record<EmailKey, EmailWording> {
  const saved =
    stored && typeof stored === "object" && !Array.isArray(stored)
      ? (stored as Record<string, Partial<EmailWording>>)
      : {};
  const result = {} as Record<EmailKey, EmailWording>;
  for (const key of emailKeys) {
    const own = saved[key];
    result[key] =
      own && typeof own.subject === "string" && typeof own.body === "string"
        ? { subject: own.subject, body: own.body, approved: own.approved === true }
        : draftEmails[key];
  }
  return result;
}

const escape = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
};

/**
 * Fills in an email. The footer is fixed: it names the website the person
 * signed up on and, once subscribed, gives the unsubscribe link.
 */
export function renderEmail(
  wording: EmailWording,
  values: {
    brand: string;
    firstName: string;
    link: string;
    websiteHost: string;
    unsubscribeLink: string | null;
  },
): RenderedEmail {
  const fill = (text: string) =>
    text
      .replaceAll("{brand}", values.brand)
      .replaceAll("{firstName}", values.firstName ? " " + values.firstName : "")
      .replaceAll("{link}", values.link);
  const footer = values.unsubscribeLink
    ? "You're receiving this because you subscribed at " +
      values.websiteHost +
      ".\nUnsubscribe: " +
      values.unsubscribeLink
    : "You're receiving this because this address was entered at " +
      values.websiteHost +
      ".";
  const subject = fill(wording.subject).replace(/\s+/g, " ").trim();
  const text = fill(wording.body).trim() + "\n\n--\n" + footer;
  const linked = (line: string) =>
    escape(line).replace(
      /https?:\/\/[^\s<]+/g,
      (url) => '<a href="' + url + '">' + url + "</a>",
    );
  const html =
    '<!doctype html><html><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1d2433">' +
    text
      .split(/\n{2,}/)
      .map((block) => "<p>" + block.split("\n").map(linked).join("<br>") + "</p>")
      .join("") +
    "</body></html>";
  return { subject, text, html };
}

/* ---------- Tokens ---------- */

export const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const random = (bytes: number) => randomBytes(bytes).toString("base64url");

/** A website key: shown once, stored as its hash. */
export function newSiteKey() {
  const key = "sk_" + random(24);
  return { key, prefix: key.slice(0, 7), hash: sha256(key) };
}

/**
 * The confirmation token in one confirmation email (48 hours, single use).
 * It is worked out again from the email job when the email is sent, so the
 * database keeps only its hash. A new confirmation email replaces the hash,
 * which makes every older link invalid.
 */
export const confirmHours = 48;
export function confirmToken(
  linkKey: string,
  schoolId: string,
  subscriberId: string,
  jobId: string,
) {
  return createHmac("sha256", Buffer.from(linkKey, "base64url"))
    .update("confirm:" + schoolId + ":" + subscriberId + ":" + jobId)
    .digest("base64url");
}

export const newLinkKey = () => random(32);

/**
 * The unsubscribe token in every newsletter email. Signed, not stored, so
 * any email can carry a working link; it names only the subscriber's ID and
 * keeps working after use (unsubscribing twice changes nothing).
 */
function signature(linkKey: string, schoolId: string, subscriberId: string) {
  return createHmac("sha256", Buffer.from(linkKey, "base64url"))
    .update("unsubscribe:" + schoolId + ":" + subscriberId)
    .digest()
    .subarray(0, 18);
}
const uuidHex = (id: string) => Buffer.from(id.replace(/-/g, ""), "hex");
export function unsubscribeToken(
  linkKey: string,
  schoolId: string,
  subscriberId: string,
) {
  return (
    "u1." +
    uuidHex(subscriberId).toString("base64url") +
    "." +
    signature(linkKey, schoolId, subscriberId).toString("base64url")
  );
}

/** The subscriber ID a token names, without checking it (null if malformed). */
export function unsubscribeSubject(token: string): string | null {
  const parts = /^u1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{24})$/.exec(token);
  if (!parts) return null;
  const hex = Buffer.from(parts[1], "base64url").toString("hex");
  if (hex.length !== 32) return null;
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function unsubscribeValid(
  token: string,
  linkKey: string,
  schoolId: string,
  subscriberId: string,
) {
  const given = Buffer.from(token.split(".")[2] ?? "", "base64url");
  const expected = signature(linkKey, schoolId, subscriberId);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** "https://oakandivy.in" from a stored website address (null if unusable). */
export function websiteOrigin(url: string): URL | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** The page on the school's website that a link opens, with its token. */
export function websiteLink(base: string, path: string, token: string) {
  const url = new URL(path, base.endsWith("/") ? base : base + "/");
  url.searchParams.set("token", token);
  return url.toString();
}
export const confirmPath = "newsletter/confirm";
export const unsubscribePath = "newsletter/unsubscribe";
