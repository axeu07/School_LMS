import type { IconName } from "@/components/icons/icon";

/** Our icon for each school-admin page (design-system.md, "Icons"). */
const pages: Record<string, IconName> = {
  "": "home",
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
  "daily-diary": "book",
  pickup: "userplus",
  health: "heart",
  transport: "bus",
  emergency: "alert",
};

const groups: Record<string, IconName> = {
  Overview: "home",
  Academics: "book",
  People: "students",
  Operations: "attend",
  Finance: "wallet",
  Insights: "chart",
  Administration: "sliders",
  "Care & safety": "heart",
};

export const adminPageIcon = (slug: string): IconName => pages[slug] ?? "info";
export const adminGroupIcon = (label: string): IconName =>
  groups[label] ?? "menu";
