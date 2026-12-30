import {
  Award,
  BriefcaseBusiness,
  BookMarked,
  BookOpen,
  Building2,
  BusFront,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CalendarRange,
  ChartColumn,
  ChartPie,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  DoorOpen,
  FileUp,
  GraduationCap,
  History,
  ShieldCheck,
  Siren,
  HeartHandshake,
  HeartPulse,
  IndianRupee,
  LayoutDashboard,
  Library,
  Magnet,
  Globe,
  Mail,
  ListChecks,
  MapPin,
  Megaphone,
  MessageCircleQuestion,
  MessagesSquare,
  Network,
  NotebookPen,
  NotebookText,
  Package,
  Palette,
  School,
  Settings,
  Sparkles,
  Store,
  Target,
  TrendingUp,
  Users,
  UsersRound,
  UserCheck,
  UserCog,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { DemoRole } from "@/types/demo";
import { preschoolPageNames } from "@/features/preschool/config";

/**
 * "live" pages use the shared demo records and working actions.
 * "preview" pages show representative sample content for planned modules.
 */
export type NavStatus = "live" | "preview";
export type NavItem = {
  slug: string;
  title: string;
  description: string;
  icon: LucideIcon;
  status: NavStatus;
};
export type NavGroup = { label: string; items: NavItem[] };

const item = (
  slug: string,
  title: string,
  icon: LucideIcon,
  description: string,
  status: NavStatus = "live",
): NavItem => ({ slug, title, icon, description, status });

const dashboard = (description: string) => ({
  label: "Overview",
  items: [item("", "Dashboard", LayoutDashboard, description)],
});

/** The doubt board is its own sidebar entry, not part of a larger group. */
const doubtBoard = (description: string) => ({
  label: "Anonymous Doubt Board",
  items: [
    item(
      "doubt-board",
      "Anonymous Doubt Board",
      MessageCircleQuestion,
      description,
    ),
  ],
});

/** The K-12 menu. The care pages are added below. */
export const fullNavigation: Record<DemoRole, NavGroup[]> = {
  "super-admin": [
    dashboard("Platform health, schools and subscriptions at a glance."),
    {
      label: "Platform",
      items: [
        item(
          "schools",
          "Schools",
          Building2,
          "Every institution on the platform, with plan, status and size.",
        ),
        item(
          "subscriptions",
          "Subscriptions",
          CreditCard,
          "Plans, limits, feature access and billing for each school.",
          "preview",
        ),
        item(
          "analytics",
          "Platform Analytics",
          ChartColumn,
          "Growth, adoption and attendance across all schools.",
        ),
      ],
    },
    {
      label: "Configuration",
      items: [
        item(
          "branding",
          "White-Label Branding",
          Palette,
          "Logos, colours, school codes and sign-in pages for each school.",
        ),
        item(
          "settings",
          "Platform Settings",
          Settings,
          "Security, AI usage limits and platform-wide notices.",
          "preview",
        ),
      ],
    },
  ],
  "school-admin": [
    dashboard("Today's school operations and what needs your attention."),
    {
      label: "Academics",
      items: [
        item(
          "academic-years",
          "Academic Years",
          CalendarRange,
          "Define academic sessions and choose the active year.",
        ),
        item(
          "classes",
          "Classes & Sections",
          School,
          "Class levels, sections, capacity and coordinators.",
        ),
        item(
          "subjects",
          "Subjects",
          BookOpen,
          "The subjects your school teaches.",
        ),
        item(
          "allocations",
          "Teacher Allocations",
          Network,
          "Assign teachers to a subject and section.",
        ),
        item(
          "timetable",
          "Timetable",
          CalendarClock,
          "Build weekly class sessions without teacher or section clashes.",
        ),
      ],
    },
    {
      label: "People",
      items: [
        item(
          "teachers",
          "Teachers",
          GraduationCap,
          "Faculty directory, availability and status.",
        ),
        item(
          "students",
          "Students",
          Users,
          "Student records and enrollments by academic year.",
        ),
        item(
          "parents",
          "Parents & Guardians",
          HeartHandshake,
          "Guardian contacts and their links to students.",
        ),
        item(
          "import",
          "Bulk Import",
          FileUp,
          "Upload students, teachers and parents from an Excel or CSV template.",
        ),
        item(
          "exits",
          "Exits & Graduation",
          DoorOpen,
          "Graduate final-year classes, record exits and rejoining.",
        ),
      ],
    },
    {
      label: "Staff",
      items: [
        item(
          "support-staff",
          "Support Staff",
          UserCog,
          "Guards, wardens, caretakers and other non-teaching staff.",
        ),
        item(
          "staff-attendance",
          "Staff Attendance",
          ClipboardCheck,
          "Mark staff and teacher attendance, and see their check-ins and photos.",
        ),
        item(
          "payroll",
          "Payroll",
          IndianRupee,
          "Monthly payslips from salaries and attendance.",
        ),
        item(
          "staff-tasks",
          "Staff Tasks",
          ListChecks,
          "Assign tasks to support staff and approve their requests.",
        ),
      ],
    },
    {
      label: "Vendors",
      items: [
        item(
          "vendors",
          "Vendors",
          Store,
          "Companies the school buys books, uniforms and supplies from.",
        ),
        item(
          "vendor-orders",
          "Vendor Orders",
          Package,
          "Place orders with vendors and follow each one until it arrives.",
        ),
        item(
          "vendor-messages",
          "Vendor Messages",
          MessagesSquare,
          "Chat with your vendors.",
        ),
      ],
    },
    {
      label: "Alumni",
      items: [
        item(
          "alumni",
          "Alumni Directory",
          UsersRound,
          "Former students and staff, their self-reported profiles and statistics.",
        ),
        item(
          "alumni-community",
          "Alumni Events & Mentoring",
          HeartHandshake,
          "Announcements, events, reunions and requests for help.",
        ),
        item(
          "alumni-import",
          "Import Alumni",
          FileUp,
          "Add historical alumni from a checked CSV file.",
        ),
      ],
    },
    {
      label: "CRM",
      items: [
        item(
          "crm-overview",
          "CRM Overview",
          ChartPie,
          "Leads, newsletter subscribers and what needs doing, at a glance.",
        ),
        item(
          "crm-leads",
          "Leads",
          Magnet,
          "Enquiries from the website, phone and visits, with owners, stages and a timeline.",
        ),
        item(
          "crm-newsletter",
          "Newsletter",
          Mail,
          "Subscribers from the website and the emails scheduled for them.",
        ),
        item(
          "crm-settings",
          "Website Settings",
          Globe,
          "The website address, release stage, email wording and website keys.",
        ),
      ],
    },
    {
      label: "Operations",
      items: [
        item(
          "announcements",
          "Announcements",
          Megaphone,
          "Publish notices to the school, a role or a section.",
        ),
        item(
          "assignments",
          "Assignments",
          ClipboardList,
          "Every assignment across the school, with submission and grading progress.",
        ),
        item(
          "attendance",
          "Attendance",
          ClipboardCheck,
          "Attendance history and totals by section.",
        ),
        item(
          "leave-management",
          "Leave Management",
          CalendarOff,
          "Escalated student leave, teacher leave approvals, leave calendar and analytics.",
        ),
        item(
          "results",
          "Exams & Results",
          Award,
          "Set up exams, track marks entry and publish report cards.",
        ),
        item(
          "calendar",
          "School Calendar",
          CalendarDays,
          "Holidays, exams, PTMs and school events — schedule, publish, approve and manage PTM slots.",
        ),
        item(
          "messages",
          "Communication",
          MessagesSquare,
          "Teacher–parent messaging statistics, response times and administrative notices.",
        ),
      ],
    },
    {
      label: "Finance",
      items: [
        item(
          "fees",
          "Fees & Payments",
          IndianRupee,
          "Fee structure, invoices, payments, receipts, dues and the Razorpay gateway.",
        ),
      ],
    },
    {
      label: "Insights",
      items: [
        item(
          "performance",
          "Performance Analytics",
          TrendingUp,
          "Enrollment, attendance and grades by section.",
        ),
        item(
          "marketing",
          "Marketing Insights",
          ChartPie,
          "Social reach and enquiries for your school.",
          "preview",
        ),
        item(
          "leads",
          "Leads & Deals",
          Magnet,
          "Student leads from Instagram, Facebook, Meta Ads and more, plus upcoming deals and collaborations.",
          "preview",
        ),
        item(
          "recruitment",
          "Recruitment",
          BriefcaseBusiness,
          "Open roles, upcoming interviews, shortlisted and rejected candidates.",
          "preview",
        ),
      ],
    },
    {
      label: "Administration",
      items: [
        item(
          "settings",
          "School Settings",
          Settings,
          "School profile, plan usage, modules and demo data.",
        ),
        item(
          "attendance-settings",
          "Attendance Settings",
          MapPin,
          "Where and when staff and teachers check in, and what late or early costs.",
        ),
        item(
          "branding",
          "School Branding",
          Palette,
          "Logo, colours, school code and the sign-in page.",
        ),
        item(
          "roles",
          "Roles & Permissions",
          UserCog,
          "Built-in roles, custom roles and who holds them.",
        ),
        item(
          "privacy",
          "Data & Privacy",
          ShieldCheck,
          "Parental consent, data copies and deletion requests.",
        ),
        item(
          "audit",
          "Audit Log",
          History,
          "Who changed marks, fees, attendance and records, and when.",
        ),
      ],
    },
  ],
  teacher: [
    dashboard("Your teaching day and what needs your attention."),
    doubtBoard("Student doubts from your classes, ranked by upvotes."),
    {
      label: "Teaching",
      items: [
        item(
          "timetable",
          "Weekly Timetable",
          CalendarClock,
          "Your weekly sessions by day, room and section.",
        ),
        item(
          "classes",
          "Assigned Classes",
          UsersRound,
          "Your sections, subjects and student rosters.",
        ),
        item(
          "courses",
          "Courses & Lessons",
          Library,
          "Build chapters and topics, and add notes, PDFs and video links.",
        ),
        item(
          "calendar",
          "School Calendar",
          CalendarDays,
          "Exams, PTMs, holidays and events for your classes, plus your PTM schedule.",
        ),
      ],
    },
    {
      label: "Classwork",
      items: [
        item(
          "assignments",
          "Assignments",
          ClipboardList,
          "Create, publish, review and grade assignments.",
        ),
        item(
          "attendance",
          "Attendance",
          ClipboardCheck,
          "Mark and edit daily attendance for your sections.",
        ),
        item(
          "my-attendance",
          "My Attendance",
          UserCheck,
          "Check in and out on campus with a selfie, and see your month.",
        ),
        item(
          "leave-requests",
          "Leave Requests",
          CalendarOff,
          "Review student leave for your classes and apply for your own leave.",
        ),
        item(
          "assessments",
          "Assessments & Quizzes",
          ListChecks,
          "Question bank, timed online tests, results and exam marks entry.",
        ),
      ],
    },
    {
      label: "Engagement",
      items: [
        item(
          "ai-tools",
          "AI Teaching Tools",
          Sparkles,
          "Draft summaries, questions and quizzes from your material.",
          "preview",
        ),
        item(
          "performance",
          "Class Performance",
          TrendingUp,
          "Attendance, submission rates and grades for your classes.",
        ),
        item(
          "announcements",
          "Announcements",
          Megaphone,
          "Notices published for your classes.",
        ),
        item(
          "messages",
          "Parent Messages",
          MessagesSquare,
          "Conversations with parents of the students you teach.",
        ),
        item(
          "support-staff",
          "Support Staff",
          UserCog,
          "Who the school's guards, wardens and caretakers are.",
        ),
        item(
          "staff-tasks",
          "Staff Tasks",
          ListChecks,
          "Assign tasks to support staff and approve their requests.",
        ),
      ],
    },
  ],
  // Support staff: guards, wardens, caretakers… (not teachers).
  // Few pages, so each is its own flat sidebar entry (no collapsing groups).
  staff: [
    dashboard("Your day: check in, your tasks, attendance and pay."),
    {
      label: "Tasks",
      items: [
        item(
          "tasks",
          "Tasks",
          ListChecks,
          "Tasks given to you, and tasks you assign to other staff.",
        ),
      ],
    },
    {
      label: "My Attendance",
      items: [
        item(
          "my-attendance",
          "My Attendance",
          ClipboardCheck,
          "Check in and out, and see your attendance this month.",
        ),
      ],
    },
    {
      label: "My Payslips",
      items: [
        item(
          "payslips",
          "My Payslips",
          IndianRupee,
          "Your monthly pay, allowances and deductions.",
        ),
      ],
    },
  ],
  student: [
    dashboard("Your classes, deadlines and progress."),
    doubtBoard("Ask doubts anonymously and upvote your classmates' questions."),
    {
      label: "Learning",
      items: [
        item(
          "courses",
          "My Courses",
          Library,
          "Chapters, topics and study material by subject.",
        ),
        item(
          "timetable",
          "My Timetable",
          CalendarClock,
          "Your weekly class sessions.",
        ),
        item(
          "calendar",
          "School Calendar",
          CalendarDays,
          "Holidays, exams, deadlines and activities for your class.",
        ),
        item(
          "assignments",
          "Assignments",
          ClipboardList,
          "Your homework, submissions, grades and feedback.",
        ),
        item(
          "quizzes",
          "Quizzes & Assessments",
          ListChecks,
          "Take timed online tests, then review your answers once they close.",
        ),
        item(
          "attendance",
          "Attendance",
          ClipboardCheck,
          "Your attendance record.",
        ),
        item(
          "leave-requests",
          "Leave Requests",
          CalendarOff,
          "Apply for leave and track approval status.",
        ),
      ],
    },
    {
      label: "Study support",
      items: [
        item(
          "ai-homework-helper",
          "AI Homework Helper",
          Sparkles,
          "Get a hint first, then a step-by-step explanation.",
          "preview",
        ),
        item(
          "ai-notes",
          "AI Notes & Revision",
          NotebookPen,
          "Short revision notes generated from your chapters.",
          "preview",
        ),
        item(
          "daily-quiz",
          "Daily Revision Quiz",
          Zap,
          "Five questions from your question bank, weak topics first.",
        ),
      ],
    },
    {
      label: "Progress",
      items: [
        item(
          "progress",
          "My Progress",
          Target,
          "Report cards, test scores, weak topics, grades and attendance.",
        ),
        item(
          "announcements",
          "Announcements",
          Megaphone,
          "School and class notices.",
        ),
      ],
    },
  ],
  alumni: [
    dashboard("News, events and ways to stay in touch with your school."),
    {
      label: "Alumni",
      items: [
        item(
          "alumni-profile",
          "My Profile",
          UsersRound,
          "What you do now, and how you can help.",
        ),
        item(
          "alumni-events",
          "Events & News",
          CalendarDays,
          "Reunions, events and school announcements.",
        ),
        item(
          "alumni-opportunities",
          "Mentoring & Opportunities",
          BriefcaseBusiness,
          "Requests from the school you can help with.",
        ),
        item(
          "alumni-network",
          "Fellow Alumni",
          Network,
          "Alumni who chose to be listed.",
        ),
        item(
          "alumni-privacy",
          "Privacy & Sign-in",
          ShieldCheck,
          "Visibility, consent, your data and long-term sign-in.",
        ),
      ],
    },
  ],
  // Companies the school buys from. Few pages, so each is its own entry.
  vendor: [
    dashboard("Your orders from the school and your messages."),
    {
      label: "Orders",
      items: [
        item(
          "vendor-orders",
          "Orders",
          Package,
          "Orders from the school: accept them and report packing and delivery.",
        ),
      ],
    },
    {
      label: "Messages",
      items: [
        item(
          "vendor-messages",
          "Messages",
          MessagesSquare,
          "Chat with the school office.",
        ),
      ],
    },
  ],
  parent: [
    dashboard("Your child's attendance, homework and results."),
    {
      label: "My family",
      items: [
        item(
          "children",
          "My Children",
          UsersRound,
          "Every child linked to your account in this school.",
        ),
        item(
          "attendance",
          "Attendance",
          ClipboardCheck,
          "Your child's attendance record.",
        ),
        item(
          "leave-requests",
          "Child Leave Requests",
          CalendarOff,
          "Apply for leave for your child, track decisions and respond to absence alerts.",
        ),
        item(
          "homework",
          "Homework & Assignments",
          ClipboardList,
          "What is assigned, what was submitted, and the grades.",
        ),
        item(
          "performance",
          "Academic Performance",
          TrendingUp,
          "Report cards, weak topics, grades and teacher feedback.",
        ),
        item(
          "assessments",
          "Assessments",
          BookMarked,
          "Online tests, scores and the exam schedule.",
        ),
        item(
          "fees",
          "Fees",
          IndianRupee,
          "Fee details and dues, online payment and receipts.",
        ),
        item(
          "calendar",
          "School Calendar",
          CalendarDays,
          "Holidays, exams, school events and PTM booking for your child.",
        ),
        item(
          "privacy",
          "Consent & Privacy",
          ShieldCheck,
          "Your consent choices, and copies or deletion of your child's data.",
        ),
        item(
          "alumni-profile",
          "Alumni Profile",
          GraduationCap,
          "Manage a former student's alumni profile until they turn 18.",
        ),
      ],
    },
    {
      label: "Communication",
      items: [
        item(
          "announcements",
          "Announcements",
          Megaphone,
          "Notices for your child's school and class.",
        ),
        item(
          "messages",
          "Messages",
          MessagesSquare,
          "Message your child's class and subject teachers.",
        ),
      ],
    },
  ],
};

/* ---------- Preschool mode ---------- */

/** Day-care and safety pages added for the preschool, per role. */
const preschoolGroups: Partial<Record<DemoRole, NavGroup>> = {
  parent: {
    label: "Care & safety",
    items: [
      item(
        "daily-diary",
        "Daily Diary",
        NotebookText,
        "Meals, nap, mood, toilet and a note from the teacher, every day.",
      ),
      item(
        "pickup",
        "Pickup & Drop",
        DoorOpen,
        "People allowed to collect your child, pickup passes and the gate log.",
      ),
      item(
        "health",
        "Health & Medical",
        HeartPulse,
        "Allergies, medicines, vaccinations, doctor details and incident reports.",
      ),
      item(
        "transport",
        "Bus Tracking",
        BusFront,
        "Your child's bus on a live map, with pickup and drop alerts.",
      ),
      item(
        "emergency",
        "Emergency Contacts",
        Siren,
        "Who to call in an emergency, and urgent alerts from the school.",
      ),
    ],
  },
  teacher: {
    label: "Daily care",
    items: [
      item(
        "daily-diary",
        "Daily Diary",
        NotebookText,
        "Write and send each child's daily report to their parents.",
      ),
      item(
        "pickup",
        "Check-in & Pickup",
        DoorOpen,
        "Check children in and out, and verify pickups by OTP or QR pass.",
      ),
      item(
        "health",
        "Health & Incidents",
        HeartPulse,
        "Allergy alerts, medicines and incident reports for your classes.",
      ),
      item(
        "transport",
        "Vehicle Tracking",
        BusFront,
        "Track any school vehicle live by its vehicle number.",
      ),
      item(
        "emergency",
        "Emergency & Alerts",
        Siren,
        "Emergency contacts for your children and urgent broadcasts.",
      ),
    ],
  },
  "school-admin": {
    label: "Care & safety",
    items: [
      item(
        "daily-diary",
        "Daily Diaries",
        NotebookText,
        "Which classes have sent today's daily reports to parents.",
      ),
      item(
        "pickup",
        "Pickup & Gate Log",
        DoorOpen,
        "Check-in and check-out times, pickup passes and verifications.",
      ),
      item(
        "health",
        "Health Records",
        HeartPulse,
        "Allergies, vaccinations and incident reports across the school.",
      ),
      item(
        "transport",
        "Transport & Fleet",
        BusFront,
        "Routes, drivers and live tracking for every vehicle.",
      ),
      item(
        "emergency",
        "Emergency Broadcasts",
        Siren,
        "Send urgent alerts such as early closure or a rainy day.",
      ),
    ],
  },
};

/**
 * A role's menu: every page, including the care pages, which are modules
 * like any other. Which of them a school gets is decided by its modules (see
 * school-modules.ts), never by naming the school. In the preschool
 * experience the care pages sit right below the dashboard (they are what
 * families use most) and some pages get friendlier names.
 */
export function navigationFor(role: DemoRole, preschool = false): NavGroup[] {
  const groups = fullNavigation[role].map((group) => ({
    ...group,
    items: preschool
      ? group.items.map((entry) => ({
          ...entry,
          ...preschoolPageNames[role + "/" + entry.slug],
        }))
      : group.items,
  }));
  const care = preschoolGroups[role];
  if (!care) return groups;
  return preschool ? [groups[0], care, ...groups.slice(1)] : [...groups, care];
}

export function roleHref(role: DemoRole, slug = "") {
  return "/demo/" + role + (slug ? "/" + slug : "");
}

type NavEntry = NavItem & { group: string };

/** A role's pages (every page, so each one gets a static route). */
export function navItems(role: DemoRole, preschool = false): NavEntry[] {
  return navigationFor(role, preschool).flatMap((group) =>
    group.items.map((entry) => ({ ...entry, group: group.label })),
  );
}

export function findNavItem(role: DemoRole, slug: string, preschool = false) {
  return navItems(role, preschool).find((entry) => entry.slug === slug);
}
