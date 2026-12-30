/**
 * Permission codes and the default permissions for each school role. Role
 * codes match the web app's role ids so the frontend can route by them.
 * Record-level rules (a parent sees only their own children, a teacher only
 * their classes) are applied in each feature's service, not here.
 */
export const permissionCatalog = {
  "school.settings.manage": "Change school settings and branding",
  "people.read": "View students, teachers and parents",
  "people.manage": "Add, edit and deactivate people",
  "import.run": "Bulk import people from spreadsheets",
  "classes.read": "View classes, sections and timetables",
  "classes.manage": "Manage classes, sections and timetables",
  "attendance.read": "View attendance",
  "attendance.mark": "Mark attendance",
  "assignments.read": "View assignments",
  "assignments.manage": "Create and grade assignments",
  "assignments.submit": "Submit assignments",
  "courses.manage": "Create and edit course content",
  "assessments.read": "View online tests",
  "assessments.manage": "Create and grade online tests",
  "assessments.attempt": "Take online tests",
  "results.read": "View results",
  "results.publish": "Publish results",
  "fees.read": "View fees and receipts",
  "fees.manage": "Manage fee structures, invoices and discounts",
  "fees.pay": "Pay fees online",
  "messages.send": "Send messages",
  "announcements.manage": "Post announcements",
  "calendar.manage": "Manage the school calendar",
  "leave.request": "Request leave",
  "leave.approve": "Approve or reject leave",
  "consent.manage": "Manage consent forms and privacy requests",
  "consent.respond": "Give or withdraw consent",
  "audit.read": "View the audit log",
  "roles.manage": "Create custom roles and assign roles to people",
  "insights.read": "View insights, leads and recruitment",
  "doubts.post": "Post doubts anonymously",
  "doubts.answer": "Answer doubts",
  // 4B.2 daily diary
  "diary.read": "View daily diaries",
  "diary.write": "Write and send daily diaries",
  // 4B.3 health and 4B.5 emergency (agreed with the user, 4 Dec 2026)
  "health.read": "View health records and incident reports",
  "health.manage": "Edit children's health profiles",
  "incidents.report": "Report incidents and add corrections",
  "emergency.read": "View emergency contacts and alerts",
  "emergency.broadcast": "Send and close urgent alerts",
  "emergency.contacts": "Edit children's emergency contacts",
  // 4B.4 pickup and 4B.6 transport
  "pickup.read": "View pickup lists, passes and the gate log",
  "pickup.manage":
    "Approve pickup people, issue and unlock passes, correct the gate log",
  "pickup.verify": "Check children in and out at the gate",
  "transport.read": "View transport routes, vehicles and trips",
  "transport.manage":
    "Manage vehicles, routes, stops and transport assignments",
  // Phase 4C alumni and community (approved 2026-12-05)
  "alumni.read": "View the alumni directory, profiles and statistics",
  "alumni.manage":
    "Record exits and graduations, manage alumni, events and opportunities",
  "alumni.export": "Export the alumni directory",
  "alumni.self": "Keep your own alumni profile",
  "transport.events.record":
    "Record boarding and drop-off on school transport",
  // Support staff (guards, wardens, caretakers…)
  "staff.read": "View the support staff list",
  "staff.manage": "Add and edit support staff and mark their attendance",
  "payroll.manage": "Set staff salaries and run monthly payroll",
  "staff.self": "See your own staff attendance and payslips, and check in",
  // Vendors (books, uniforms, stationery…)
  "vendors.manage": "Add vendors, place and track orders, and message vendors",
  "vendors.self": "See and update your own orders, and message the school",
  // CRM: the school website's enquiries, leads and newsletter
  "crm.read": "View website enquiries, leads and newsletter subscribers",
  "crm.manage": "Add, assign and follow up leads; manage subscribers",
  "crm.settings": "Change website settings and create or revoke site keys",
} as const;

export type PermissionCode = keyof typeof permissionCatalog;
export const allPermissions = Object.keys(
  permissionCatalog,
) as PermissionCode[];

export const schoolRoles = [
  "school-admin",
  "teacher",
  // Support staff: guards, wardens, caretakers… (not teachers).
  "staff",
  "student",
  "parent",
  // Companies the school buys from (an outside party: sees only its own orders).
  "vendor",
  // Phase 4C: former students and staff. Opened only by a confirmed exit.
  "alumni",
] as const;
export type SchoolRole = (typeof schoolRoles)[number];
export type AppRole = "super-admin" | SchoolRole;

export const roleNames: Record<SchoolRole, string> = {
  "school-admin": "School Admin",
  teacher: "Teacher",
  staff: "Staff",
  student: "Student",
  parent: "Parent",
  vendor: "Vendor",
  alumni: "Alumni",
};

/** Permissions for acting as a learner or family member on their own records. */
export const learnerSide: PermissionCode[] = [
  "assignments.submit",
  "assessments.attempt",
  "fees.pay",
  "doubts.post",
  "consent.respond",
  "alumni.self",
  "staff.self",
  "vendors.self",
];

export const rolePermissions: Record<SchoolRole, PermissionCode[]> = {
  "school-admin": allPermissions.filter((code) => !learnerSide.includes(code)),
  teacher: [
    "people.read",
    "classes.read",
    "attendance.read",
    "attendance.mark",
    "assignments.read",
    "assignments.manage",
    "courses.manage",
    "assessments.read",
    "assessments.manage",
    "results.read",
    "results.publish",
    "messages.send",
    "leave.request",
    // Class teachers review their students' leave (leave-model.ts); the
    // LMS rules limit it to their own classes.
    "leave.approve",
    "doubts.answer",
    // 4B.2 daily diary
    "diary.read",
    "diary.write",
    // 4B.3 health and 4B.5 emergency: own sections only (record rules)
    "health.read",
    "incidents.report",
    "emergency.read",
    "emergency.broadcast",
    // 4B.4 pickup and 4B.6 transport: the gate for their own classes, and
    // boarding records for their own children (no fleet management).
    "pickup.read",
    "pickup.verify",
    "transport.read",
    "transport.events.record",
    // The staff list (names and jobs), e.g. to assign them tasks.
    "staff.read",
  ],
  // Their own attendance (and check-in) and payslips.
  staff: ["staff.self"],
  student: [
    "classes.read",
    "attendance.read",
    "assignments.read",
    "assignments.submit",
    "assessments.read",
    "assessments.attempt",
    "results.read",
    "messages.send",
    "doubts.post",
  ],
  parent: [
    "attendance.read",
    "assignments.read",
    "assessments.read",
    "results.read",
    "fees.read",
    "fees.pay",
    "messages.send",
    "leave.request",
    "consent.respond",
    // 4B.2 daily diary: their children's sent diaries, read receipts and replies
    "diary.read",
    // 4B.3 health and 4B.5 emergency: linked children only (record rules)
    "health.read",
    "health.manage",
    "emergency.read",
    "emergency.contacts",
    // 4B.4 pickup and 4B.6 transport (their linked children only)
    "pickup.read",
    "transport.read",
  ],
  // Their own orders and their chat with the school office.
  vendor: ["vendors.self"],
  alumni: ["alumni.self"],
};

/** Both platform roles open the platform console. */
export function isPlatformAdmin(role: string | null | undefined) {
  return role === "SUPER_ADMIN" || role === "PLATFORM_OWNER";
}

/** When someone holds several roles, the dashboard opens on the first. */
export function primaryRole(roles: string[]): SchoolRole | undefined {
  return schoolRoles.find((role) => roles.includes(role));
}
