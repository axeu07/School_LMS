import {
  linkedStudents,
  normalizePhone,
  requireRule,
  type AcademicSchool,
} from "@/services/academic-model";
import type { AssignmentActor } from "@/services/assignment-model";
import {
  careSectionOf,
  careSections,
  carePersonName,
  requireFamilyOrOffice,
} from "./health-model";

/**
 * Emergency contacts and urgent broadcasts (Phase 4B.5). One set of rules
 * for the browser demo and the API (scripts/sync-lms-models.js copies this
 * file to modules/emergency/lms).
 *
 * - Contacts: up to five per child, in calling order, kept by the child's
 *   parents or the school office; any valid number, stored in E.164.
 * - Broadcasts: staff only; a teacher reaches their own sections only. The
 *   families who receive one are fixed when it is sent, and it closes by
 *   itself after the school's expiry (24 hours unless the school changes
 *   it), or earlier when the sender or the office closes it.
 */

export type EmergencyContact = {
  id: string;
  student: string;
  name: string;
  relation: string;
  phone: string;
  /** 1 is called first. */
  priority: number;
};

export const broadcastCategories = [
  "Early closure",
  "Rain / weather",
  "Transport delay",
  "Health",
  "Safety",
  "General",
] as const;
export type Broadcast = {
  id: string;
  title: string;
  message: string;
  category: (typeof broadcastCategories)[number];
  /** "all" or a section id. */
  audience: string;
  channels: string[];
  sentAt: string;
  by: string;
  byId: string;
  /** Guardians who have acknowledged it. */
  acks: string[];
  active: boolean;
  /** Guardians it reached, fixed when sent (older demo alerts: unset). */
  recipients?: string[];
  /** When it stops being urgent (unset: sentAt + the default expiry). */
  expiresAt?: string;
};

/** The part of a school's care records this module owns. */
export type EmergencySchool = {
  contacts: EmergencyContact[];
  broadcasts: Broadcast[];
};

/** Hours an alert stays active unless the school chooses otherwise. */
export const defaultExpiryHours = 24;
export const expiryChoices = [2, 4, 8, 12, 24, 48, 72] as const;

let counter = 0;
function newId(prefix: string) {
  counter += 1;
  return (
    prefix +
    "-" +
    Date.now().toString(36) +
    counter.toString(36) +
    Math.random().toString(36).slice(2, 6)
  );
}

/* ========================================================================
   Contacts
   ======================================================================== */

export function contactsOf(school: EmergencySchool, student: string) {
  return school.contacts
    .filter((item) => item.student === student)
    .sort((a, b) => a.priority - b.priority);
}

export function saveContact<S extends EmergencySchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: Pick<EmergencyContact, "student" | "name" | "relation" | "phone"> & {
    id?: string;
  },
  id = newId("contact"),
): S {
  requireFamilyOrOffice(records, actor, input.student);
  const name = input.name.trim();
  const relation = input.relation.trim();
  const phone = normalizePhone(input.phone);
  requireRule(
    name.length >= 2 && name.length <= 80,
    "Enter the contact's name.",
  );
  requireRule(
    relation.length >= 2 && relation.length <= 40,
    "Enter their relation.",
  );
  requireRule(phone, "Enter a valid phone number, e.g. 98200 11001.");
  const mine = contactsOf(school, input.student);
  if (input.id) {
    requireRule(
      mine.some((item) => item.id === input.id),
      "This contact isn't on the list.",
    );
    return {
      ...school,
      contacts: school.contacts.map((item) =>
        item.id === input.id ? { ...item, name, relation, phone } : item,
      ),
    };
  }
  requireRule(mine.length < 5, "Add up to five emergency contacts.");
  return {
    ...school,
    contacts: [
      ...school.contacts,
      {
        id,
        student: input.student,
        name,
        relation,
        phone,
        priority: mine.length + 1,
      },
    ],
  };
}

/** Removes a contact or moves it up one place in the calling order. */
export function changeContact<S extends EmergencySchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
  change: "remove" | "up",
): S {
  const row = school.contacts.find((item) => item.id === id);
  requireRule(row, "This contact isn't on the list.");
  requireFamilyOrOffice(records, actor, row.student);
  let list = contactsOf(school, row.student);
  if (change === "remove") {
    requireRule(list.length > 1, "Keep at least one emergency contact.");
    list = list.filter((item) => item.id !== id);
  } else {
    const index = list.findIndex((item) => item.id === id);
    if (index > 0)
      list = [
        ...list.slice(0, index - 1),
        list[index],
        list[index - 1],
        ...list.slice(index + 1),
      ];
  }
  const ordered = list.map((item, index) => ({ ...item, priority: index + 1 }));
  return {
    ...school,
    contacts: [
      ...school.contacts.filter((item) => item.student !== row.student),
      ...ordered,
    ],
  };
}

/* ========================================================================
   Broadcasts
   ======================================================================== */

/** Families an alert would reach now: guardians of children in the audience. */
export function broadcastFamilies(records: AcademicSchool, audience: string) {
  const ids = new Set(
    records.students
      .filter((item) => {
        const section = careSectionOf(records, item.id);
        return section && (audience === "all" || section === audience);
      })
      .map((item) => item.id),
  );
  return [
    ...new Set(
      records.links
        .filter((link) => ids.has(link.student))
        .map((link) => link.guardian),
    ),
  ];
}

/** The families it reached: fixed when sent. */
export function recipientsOf(records: AcademicSchool, item: Broadcast) {
  return item.recipients ?? broadcastFamilies(records, item.audience);
}

/** Acknowledgements from families it reached. */
export function acknowledgedBy(records: AcademicSchool, item: Broadcast) {
  const reached = new Set(recipientsOf(records, item));
  return item.acks.filter((id) => reached.has(id));
}

export function expiryOf(item: Broadcast) {
  return (
    item.expiresAt ??
    new Date(
      Date.parse(item.sentAt) + defaultExpiryHours * 3_600_000,
    ).toISOString()
  );
}

/** Still urgent: not closed and not expired. */
export function broadcastLive(item: Broadcast, now: string) {
  return item.active && Date.parse(now) < Date.parse(expiryOf(item));
}

export function sendBroadcast<S extends EmergencySchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: Pick<
    Broadcast,
    "title" | "message" | "category" | "audience" | "channels"
  >,
  now: string,
  id = newId("broadcast"),
  expiryHours: number = defaultExpiryHours,
): S {
  requireRule(
    actor.role === "teacher" || actor.role === "school-admin",
    "Only school staff can send alerts.",
  );
  if (actor.role === "teacher")
    requireRule(
      careSections(records, actor.person).some(
        (item) => item.id === input.audience,
      ),
      "Teachers can alert the families of their own classes only.",
    );
  else
    requireRule(
      input.audience === "all" ||
        records.sections.some((item) => item.id === input.audience),
      "Choose who receives the alert.",
    );
  requireRule(
    broadcastCategories.includes(input.category),
    "Choose a category.",
  );
  const title = input.title.trim();
  const message = input.message.trim();
  requireRule(
    title.length >= 4 && title.length <= 80,
    "Enter a title of 4 to 80 characters.",
  );
  requireRule(
    message.length >= 10 && message.length <= 500,
    "Enter a message of 10 to 500 characters.",
  );
  requireRule(
    Number.isInteger(expiryHours) && expiryHours >= 1 && expiryHours <= 168,
    "Choose how long the alert stays active.",
  );
  return {
    ...school,
    broadcasts: [
      {
        id,
        title,
        message,
        category: input.category,
        audience: input.audience,
        channels: [
          "App",
          ...input.channels.filter(
            (item) => item !== "App" && ["SMS", "WhatsApp"].includes(item),
          ),
        ],
        sentAt: now,
        by: carePersonName(records, actor),
        byId: actor.person,
        acks: [],
        active: true,
        recipients: broadcastFamilies(records, input.audience),
        expiresAt: new Date(
          Date.parse(now) + expiryHours * 3_600_000,
        ).toISOString(),
      },
      ...school.broadcasts,
    ],
  };
}

/**
 * Alerts the actor may see: the office every alert; a teacher whole-school
 * alerts and their own sections'; a parent the alerts that reached them,
 * while they are still linked to a child here.
 */
export function broadcastsFor(
  school: EmergencySchool,
  records: AcademicSchool,
  actor: AssignmentActor,
) {
  if (actor.role === "school-admin") return school.broadcasts;
  if (actor.role === "teacher") {
    const own = new Set(
      careSections(records, actor.person).map((item) => item.id),
    );
    return school.broadcasts.filter(
      (item) =>
        item.audience === "all" ||
        own.has(item.audience) ||
        item.byId === actor.person,
    );
  }
  if (actor.role === "parent") {
    if (!linkedStudents(records, actor.person).length) return [];
    return school.broadcasts.filter((item) =>
      recipientsOf(records, item).includes(actor.person),
    );
  }
  return [];
}

export function acknowledgeBroadcast<S extends EmergencySchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
): S {
  const row = school.broadcasts.find((item) => item.id === id);
  requireRule(row, "This alert isn't available.");
  requireRule(
    actor.role === "parent" &&
      broadcastsFor(school, records, actor).some((item) => item.id === id),
    "Only families who received this alert can acknowledge it.",
  );
  if (row.acks.includes(actor.person)) return school;
  return {
    ...school,
    broadcasts: school.broadcasts.map((item) =>
      item.id === id ? { ...item, acks: [...item.acks, actor.person] } : item,
    ),
  };
}

export function closeBroadcast<S extends EmergencySchool>(
  school: S,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
): S {
  const row = school.broadcasts.find((item) => item.id === id);
  requireRule(row, "This alert isn't available.");
  requireRule(
    actor.role === "school-admin" ||
      (actor.role === "teacher" && row.byId === actor.person),
    "Only the sender or the school office can close this alert.",
  );
  return {
    ...school,
    broadcasts: school.broadcasts.map((item) =>
      item.id === id ? { ...item, active: false } : item,
    ),
  };
}

/** What the actor may see: their children's contacts and their alerts. */
export function emergencyView(
  school: EmergencySchool,
  records: AcademicSchool,
  actor: AssignmentActor,
  children: string[],
): EmergencySchool {
  const ids = new Set(children);
  return {
    contacts: school.contacts.filter((item) => ids.has(item.student)),
    broadcasts: broadcastsFor(school, records, actor),
  };
}

/* ========================================================================
   Data export (the child's privacy export)
   ======================================================================== */

/** "•••••• 1001": contacts are third parties, so only the last digits. */
export const maskedPhone = (phone: string) =>
  "•••••• " + phone.replace(/\D/g, "").slice(-4);

/**
 * The child's emergency section of a data export: the contacts (phone
 * numbers masked) and the alerts that reached the child's family.
 */
export function emergencyExport(
  school: EmergencySchool,
  records: AcademicSchool,
  student: string,
) {
  const family = new Set(
    records.links
      .filter((link) => link.student === student)
      .map((link) => link.guardian),
  );
  return {
    contacts: contactsOf(school, student).map((item) => ({
      name: item.name,
      relation: item.relation,
      phone: maskedPhone(item.phone),
      priority: item.priority,
    })),
    alerts: school.broadcasts
      .filter((item) =>
        recipientsOf(records, item).some((id) => family.has(id)),
      )
      .map((item) => ({
        title: item.title,
        category: item.category,
        sentAt: item.sentAt,
        acknowledged: item.acks.some((id) => family.has(id)),
      })),
  };
}
