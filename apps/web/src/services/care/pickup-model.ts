import { requireRule, validDate, type AcademicSchool } from "@/services/academic-model";
import type { AssignmentActor } from "@/services/assignment-model";
import {
  addDays,
  canSeeChild,
  newId,
  normalisePhone,
  personName,
  put,
  requireFamilyOf,
  requireFamilyOrOffice,
  requireStaffFor,
  schoolOf,
  validTime,
  type PreschoolSchool,
  type PreschoolState,
} from "@/services/preschool-model";

/**
 * Phase 4B.4: pickup people, one-day pickup passes and the gate log, as
 * the browser demo runs them. Client schools use the server module
 * (apps/api/src/modules/pickup), which applies the same rules with hashed,
 * single-use secrets.
 */

export type PickupPerson = {
  id: string;
  student: string;
  name: string;
  relation: string;
  phone: string;
  /** A small photo as a data URL, or "" to show initials. */
  photo: string;
  status: "Approved" | "Pending approval";
  addedBy: "parent" | "school";
};

/** A one-day pass for someone else collecting the child. */
export type PickupPass = {
  id: string;
  student: string;
  date: string;
  name: string;
  relation: string;
  phone: string;
  time: string;
  note: string;
  otp: string;
  /** Encoded in the QR pass and typed in when scanning is not possible. */
  code: string;
  /**
   * Locked (too many wrong codes) and Expired happen on the server only; the
   * browser demo uses Active, Used and Cancelled.
   */
  status: "Active" | "Used" | "Cancelled" | "Locked" | "Expired";
  createdAt: string;
  usedAt?: string;
  verifiedBy?: string;
};

export type GateMethod =
  "Parent" | "Authorised person" | "OTP" | "QR pass" | "School bus";
export type GateEvent = {
  id: string;
  student: string;
  date: string;
  kind: "in" | "out";
  time: string;
  /** Who dropped off or collected the child. */
  person: string;
  method: GateMethod;
  /** Staff member who recorded it. */
  by: string;
};

/* ========================================================================
   Pickup people, passes and the gate log
   ======================================================================== */

export const maxPhotoLength = 280_000;
const photoPattern = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function addPickupPerson(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: Pick<
    PickupPerson,
    "student" | "name" | "relation" | "phone" | "photo"
  >,
  id = newId("pickup"),
): PreschoolState {
  requireFamilyOrOffice(records, actor, input.student);
  const name = input.name.trim();
  const relation = input.relation.trim();
  const phone = normalisePhone(input.phone);
  requireRule(name.length >= 2, "Enter the person's full name.");
  requireRule(relation.length >= 2, "Enter how they are related to the child.");
  requireRule(phone, "Enter a 10-digit mobile number.");
  requireRule(
    !input.photo ||
      (photoPattern.test(input.photo) && input.photo.length <= maxPhotoLength),
    "Upload a PNG, JPG or WebP photo under 200 KB.",
  );
  const school = schoolOf(state, actor.school);
  requireRule(
    !school.pickupPeople.some(
      (item) => item.student === input.student && item.phone === phone,
    ),
    "This person is already on the pickup list.",
  );
  const row: PickupPerson = {
    id,
    student: input.student,
    name,
    relation,
    phone,
    photo: input.photo,
    // The office checks ID before a new person is approved.
    status: actor.role === "school-admin" ? "Approved" : "Pending approval",
    addedBy: actor.role === "school-admin" ? "school" : "parent",
  };
  return put(state, actor.school, {
    pickupPeople: [...school.pickupPeople, row],
  });
}

export function approvePickupPerson(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
): PreschoolState {
  const school = schoolOf(state, actor.school);
  const row = school.pickupPeople.find((item) => item.id === id);
  requireRule(row, "This person isn't on the list.");
  requireRule(
    actor.role === "school-admin" && canSeeChild(records, actor, row.student),
    "Only the school office can approve pickup people.",
  );
  return put(state, actor.school, {
    pickupPeople: school.pickupPeople.map((item) =>
      item.id === id ? { ...item, status: "Approved" } : item,
    ),
  });
}

export function removePickupPerson(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
): PreschoolState {
  const school = schoolOf(state, actor.school);
  const row = school.pickupPeople.find((item) => item.id === id);
  requireRule(row, "This person isn't on the list.");
  requireFamilyOrOffice(records, actor, row.student);
  return put(state, actor.school, {
    pickupPeople: school.pickupPeople.filter((item) => item.id !== id),
  });
}

const passAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomCode(random: () => number) {
  let code = "";
  for (let index = 0; index < 6; index++)
    code += passAlphabet[Math.floor(random() * passAlphabet.length)];
  return "PK-" + code;
}

export function createPass(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  input: Pick<
    PickupPass,
    "student" | "date" | "name" | "relation" | "phone" | "time" | "note"
  >,
  today: string,
  now: string,
  random: () => number = Math.random,
  id = newId("pass"),
): PreschoolState {
  requireFamilyOf(records, actor, input.student);
  requireRule(
    validDate(input.date) &&
      input.date >= today &&
      input.date <= addDays(today, 7),
    "Choose a date from today up to a week ahead.",
  );
  const name = input.name.trim();
  const phone = normalisePhone(input.phone);
  requireRule(name.length >= 2, "Enter the person's full name.");
  requireRule(input.relation.trim().length >= 2, "Enter their relation.");
  requireRule(phone, "Enter a 10-digit mobile number.");
  requireRule(validTime(input.time), "Choose a pickup time.");
  const school = schoolOf(state, actor.school);
  requireRule(
    !school.passes.some(
      (item) =>
        item.student === input.student &&
        item.date === input.date &&
        item.status === "Active",
    ),
    "There is already a pickup pass for this day. Cancel it first.",
  );
  const pass: PickupPass = {
    id,
    student: input.student,
    date: input.date,
    name,
    relation: input.relation.trim(),
    phone,
    time: input.time,
    note: input.note.trim().slice(0, 200),
    otp: String(Math.floor(random() * 900_000) + 100_000),
    code: randomCode(random),
    status: "Active",
    createdAt: now,
  };
  return put(state, actor.school, { passes: [...school.passes, pass] });
}

export function cancelPass(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  id: string,
): PreschoolState {
  const school = schoolOf(state, actor.school);
  const pass = school.passes.find((item) => item.id === id);
  requireRule(
    pass?.status === "Active",
    "Only an active pass can be cancelled.",
  );
  requireFamilyOrOffice(records, actor, pass.student);
  return put(state, actor.school, {
    passes: school.passes.map((item) =>
      item.id === id ? { ...item, status: "Cancelled" } : item,
    ),
  });
}

export type DayStatus = {
  in?: GateEvent;
  out?: GateEvent;
  state: "Not arrived" | "In school" | "Picked up";
};

export function dayStatus(
  school: PreschoolSchool,
  student: string,
  date: string,
): DayStatus {
  const events = school.gate
    .filter((item) => item.student === student && item.date === date)
    .sort((a, b) => a.time.localeCompare(b.time));
  const checkIn = events.find((item) => item.kind === "in");
  const checkOut = events.findLast((item) => item.kind === "out");
  return {
    in: checkIn,
    out: checkOut,
    state: checkOut ? "Picked up" : checkIn ? "In school" : "Not arrived",
  };
}

export function checkIn(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
  person: string,
  method: GateMethod,
  today: string,
  time: string,
  id = newId("gate"),
): PreschoolState {
  requireStaffFor(records, actor, student);
  const school = schoolOf(state, actor.school);
  requireRule(
    dayStatus(school, student, today).state === "Not arrived",
    "This child is already checked in today.",
  );
  requireRule(person.trim().length >= 2, "Say who dropped the child off.");
  return put(state, actor.school, {
    gate: [
      ...school.gate,
      {
        id,
        student,
        date: today,
        kind: "in",
        time,
        person: person.trim(),
        method,
        by: personName(records, actor),
      },
    ],
  });
}

/** The people allowed to collect a child: approved list plus guardians. */
export function allowedCollectors(
  school: PreschoolSchool,
  records: AcademicSchool,
  student: string,
) {
  const guardians = records.links
    .filter((link) => link.student === student)
    .flatMap((link) => {
      const row = records.guardians.find((item) => item.id === link.guardian);
      return row
        ? [
            {
              id: row.id,
              name: row.name,
              relation: link.relationship,
              photo: "",
              phone: "",
              status: "Approved" as const,
            },
          ]
        : [];
    });
  return [
    ...guardians,
    ...school.pickupPeople.filter((item) => item.student === student),
  ];
}

export function checkOut(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
  collector: string,
  today: string,
  time: string,
  id = newId("gate"),
): PreschoolState {
  requireStaffFor(records, actor, student);
  const school = schoolOf(state, actor.school);
  requireRule(
    dayStatus(school, student, today).state === "In school",
    "Only a child who is in school can be checked out.",
  );
  const person = allowedCollectors(school, records, student).find(
    (item) => item.id === collector,
  );
  requireRule(person, "Choose someone on the child's pickup list.");
  requireRule(
    person.status === "Approved",
    "This person is still waiting for approval. Use a pickup pass instead.",
  );
  const guardian = records.guardians.some((item) => item.id === collector);
  return put(state, actor.school, {
    gate: [
      ...school.gate,
      {
        id,
        student,
        date: today,
        kind: "out",
        time,
        person: person.name + " (" + person.relation + ")",
        method: guardian ? "Parent" : "Authorised person",
        by: personName(records, actor),
      },
    ],
  });
}

/**
 * Checks a child out against today's pass. `secret` is the 6-digit OTP the
 * collector received, or the pass code read from its QR.
 */
export function verifyPass(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
  secret: string,
  today: string,
  now: string,
  time: string,
  id = newId("gate"),
): PreschoolState {
  requireStaffFor(records, actor, student);
  const school = schoolOf(state, actor.school);
  const value = secret.trim().toUpperCase();
  requireRule(value, "Enter the OTP or scan the QR pass.");
  const passes = school.passes.filter((item) => item.student === student);
  const pass = passes.find((item) => item.otp === value || item.code === value);
  requireRule(pass, "This code doesn't match a pickup pass for this child.");
  requireRule(pass.status !== "Used", "This pass has already been used.");
  requireRule(pass.status !== "Cancelled", "The parent cancelled this pass.");
  requireRule(pass.date === today, "This pass is for another day.");
  requireRule(
    dayStatus(school, student, today).state === "In school",
    "Only a child who is in school can be checked out.",
  );
  const method: GateMethod = value === pass.code ? "QR pass" : "OTP";
  return put(state, actor.school, {
    passes: school.passes.map((item) =>
      item.id === pass.id
        ? {
            ...item,
            status: "Used",
            usedAt: now,
            verifiedBy: personName(records, actor),
          }
        : item,
    ),
    gate: [
      ...school.gate,
      {
        id,
        student,
        date: today,
        kind: "out",
        time,
        person: pass.name + " (" + pass.relation + ")",
        method,
        by: personName(records, actor),
      },
    ],
  });
}
