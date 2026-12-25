import type { IconName } from "@/components/icons/icon";

/**
 * Our icon for each sidebar page and group, for every role
 * (design-system.md, "Icons"). Pages are keyed by slug: a slug means the
 * same kind of page in every role (attendance, calendar, fees and so on).
 */
const pages: Record<string, IconName> = {
  "": "home",
  // School admin
  "academic-years": "calendar",
  classes: "class",
  subjects: "book",
  allocations: "link",
  timetable: "clock",
  teachers: "teacher",
  students: "students",
  parents: "user",
  import: "upload",
  announcements: "megaphone",
  assignments: "pencil",
  attendance: "attend",
  "leave-management": "leave",
  results: "award",
  calendar: "calendar",
  messages: "chat",
  fees: "wallet",
  performance: "chart",
  marketing: "trend",
  leads: "spark",
  recruitment: "userplus",
  settings: "sliders",
  branding: "palette",
  privacy: "shield",
  audit: "history",
  // Teacher, student and parent
  "doubt-board": "info",
  courses: "book",
  "leave-requests": "leave",
  assessments: "ok",
  quizzes: "ok",
  "ai-tools": "spark",
  "ai-homework-helper": "spark",
  "ai-notes": "copy",
  "daily-quiz": "bolt",
  progress: "trend",
  children: "students",
  homework: "pencil",
  // Super admin
  schools: "class",
  subscriptions: "receipt",
  analytics: "chart",
  // Preschool care pages
  "daily-diary": "book",
  pickup: "userplus",
  health: "heart",
  transport: "bus",
  emergency: "alert",
  // Support staff
  "support-staff": "user",
  "staff-attendance": "attend",
  "attendance-settings": "attend",
  payroll: "rupee",
  tasks: "ok",
  "staff-tasks": "ok",
  "my-attendance": "attend",
  payslips: "receipt",
  // Vendors
  vendors: "class",
  "vendor-orders": "box",
  "vendor-messages": "chat",
  // CRM
  "crm-overview": "chart",
  "crm-leads": "spark",
  "crm-newsletter": "mail",
  "crm-settings": "sliders",
};

const groups: Record<string, IconName> = {
  Overview: "home",
  // School admin
  Academics: "book",
  People: "students",
  Staff: "user",
  Tasks: "ok",
  Vendors: "box",
  CRM: "spark",
  Operations: "attend",
  Finance: "wallet",
  Insights: "chart",
  Administration: "sliders",
  // Teacher
  Teaching: "teacher",
  Classwork: "pencil",
  Engagement: "chat",
  // Student
  Learning: "book",
  "Study support": "spark",
  Progress: "trend",
  // Parent
  "My family": "students",
  Communication: "chat",
  // Super admin
  Platform: "class",
  Configuration: "sliders",
  // Preschool
  "Care & safety": "heart",
  "Daily care": "heart",
};

export const pageIcon = (slug: string): IconName => pages[slug] ?? "info";
export const groupIcon = (label: string): IconName => groups[label] ?? "menu";
