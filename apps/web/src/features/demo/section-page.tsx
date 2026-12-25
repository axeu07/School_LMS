"use client";

import type { ReactNode } from "react";
import type { DemoRole } from "@/types/demo";
import {
  AlumniCommunityPage,
  AlumniDirectoryPage,
  AlumniImportPage,
} from "@/features/alumni/alumni-office";
import {
  AlumniEventsPage,
  AlumniNetworkPage,
  AlumniOpportunitiesPage,
  AlumniPrivacyPage,
  AlumniProfilePage,
  GuardianAlumniPage,
} from "@/features/alumni/alumni-portal";
import { ExitsPage } from "@/features/alumni/exits";
import { AttendanceSettingsPage } from "@/features/staff/attendance-settings";
import {
  MyAttendancePage,
  MyPayslipsPage,
  PayrollPage,
  StaffAttendancePage,
  SupportStaffPage,
} from "@/features/staff/staff-pages";
import { StaffTasksPage, TasksPage } from "@/features/staff/task-pages";
import { VendorChatPage } from "@/features/vendors/vendor-chat";
import { VendorOrdersPage } from "@/features/vendors/vendor-orders";
import { VendorsPage } from "@/features/vendors/vendor-pages";
import { DailyDiaryPage } from "@/features/preschool/daily-diary";
import { EmergencyPage } from "@/features/preschool/emergency";
import { HealthPage } from "@/features/preschool/health";
import { PickupPage } from "@/features/preschool/pickup";
import { TransportPage } from "@/features/preschool/transport";
import { AssignmentWorkspace } from "./assignment-workspace";
import { AttendanceWorkspace } from "./attendance-workspace";
import { useDemo } from "./demo-context";
import { EmptyState } from "./dashboard-widgets";
import { findNavItem } from "./navigation";
import {
  useClientPending,
  useIsClientSchool,
  useSectionAllowed,
  useSectionPermitted,
} from "./school-modules";
import { RolesPage } from "./pages/roles-page";
import { apiEnabled } from "@/services/api-client";
import { useApiSession } from "./api-session-ui";
import { PlatformAdminsPanel } from "./pages/platform-admins-api";
import { ServerAuditTrail } from "./pages/server-audit";
import { PageHeader } from "./page-header";
import {
  CrmLeadsPage,
  CrmNewsletterPage,
  CrmOverviewPage,
  CrmSettingsPage,
} from "@/features/crm/crm-pages";
import {
  AcademicPage,
  AdminAssignments,
  SchoolPerformance,
  SchoolSettings,
} from "./pages/admin-pages";
import { DoubtBoard } from "./pages/doubt-board";
import {
  AdminLeavePage,
  LearnerLeavePage,
  TeacherLeavePage,
} from "./leave/leave-pages";
import { ChildrenPage, LearnerProgress } from "./pages/family-pages";
import { PlatformAnalytics, SchoolsDirectory } from "./pages/platform-pages";
import {
  DailyQuiz,
  LearnerTests,
  TeacherAssessments,
} from "./pages/assessment-pages";
import { Courses } from "./pages/course-pages";
import { AdminFees, ParentFees } from "./pages/fee-pages";
import {
  AuditLog,
  BulkImport,
  ParentPrivacy,
  PlatformBranding,
  PrivacyAdmin,
  SchoolBrandingPage,
} from "./pages/onboarding-pages";
import { LeadsPreview, RecruitmentPreview } from "./pages/growth-pages";
import { ExamsAdmin } from "./pages/results-pages";
import { SchoolCalendarPage } from "./pages/calendar-pages";
import { AdminCommunication, MessagesInbox } from "./pages/messaging-pages";
import {
  AiNotesPreview,
  AiTeachingPreview,
  HomeworkHelperPreview,
  MarketingPreview,
  PlatformSettingsPreview,
  SubscriptionsPreview,
} from "./pages/preview-pages";
import {
  AnnouncementsFeed,
  ClassPerformance,
  TeacherClasses,
  TimetableView,
} from "./pages/teaching-pages";

function Assignments() {
  const { records, actor, role, data } = useDemo();
  if (role === "parent" && !data.child)
    return (
      <EmptyState>
        No children are linked to this parent in the selected school.
      </EmptyState>
    );
  return <AssignmentWorkspace school={records} actor={actor} />;
}

function Attendance() {
  const { records, actor, role, data } = useDemo();
  if (role === "parent" && !data.child)
    return (
      <EmptyState>
        No children are linked to this parent in the selected school.
      </EmptyState>
    );
  return <AttendanceWorkspace school={records} actor={actor} />;
}

/** Super Admins (API sign-in only) above the settings preview. */
/**
 * With an API sign-in, the server audit trail. Demo schools also show the
 * workspace log kept in this browser; client schools never write one.
 */
function AuditPage() {
  const { role } = useDemo();
  const signedIn = useApiSession(role);
  const client = useIsClientSchool();
  return (
    <>
      {apiEnabled && signedIn && <ServerAuditTrail />}
      {!client && <AuditLog />}
    </>
  );
}

function PlatformSettingsWithAdminsPreview() {
  const signedIn = useApiSession("super-admin");
  return (
    <>
      {apiEnabled && signedIn && <PlatformAdminsPanel />}
      <PlatformSettingsPreview />
    </>
  );
}

function renderSection(role: DemoRole, slug: string): ReactNode {
  switch (role + "/" + slug) {
    case "super-admin/schools":
      return <SchoolsDirectory />;
    case "super-admin/subscriptions":
      return <SubscriptionsPreview />;
    case "super-admin/analytics":
      return <PlatformAnalytics />;
    case "super-admin/branding":
      return <PlatformBranding />;
    case "super-admin/settings":
      return <PlatformSettingsWithAdminsPreview />;

    case "school-admin/academic-years":
      return <AcademicPage tables={["years"]} />;
    case "school-admin/classes":
      return <AcademicPage tables={["sections"]} />;
    case "school-admin/subjects":
      return <AcademicPage tables={["subjects"]} />;
    case "school-admin/allocations":
      return <AcademicPage tables={["allocations"]} />;
    case "school-admin/timetable":
      return <AcademicPage tables={["sessions"]} />;
    case "school-admin/teachers":
      return <AcademicPage tables={["teachers"]} />;
    case "school-admin/students":
      return <AcademicPage tables={["students", "enrollments"]} />;
    case "school-admin/parents":
      return <AcademicPage tables={["guardians", "links"]} />;
    case "school-admin/announcements":
      return <AcademicPage tables={["announcements"]} />;
    case "school-admin/assignments":
      return <AdminAssignments />;
    case "school-admin/attendance":
    case "teacher/attendance":
    case "student/attendance":
    case "parent/attendance":
      return <Attendance />;
    case "school-admin/fees":
      return <AdminFees />;
    case "school-admin/import":
      return <BulkImport />;
    case "school-admin/branding":
      return <SchoolBrandingPage />;
    case "school-admin/privacy":
      return <PrivacyAdmin />;
    case "school-admin/roles":
      return <RolesPage />;
    case "school-admin/audit":
      return <AuditPage />;
    case "parent/privacy":
      return <ParentPrivacy />;
    case "parent/fees":
      return <ParentFees />;
    case "school-admin/leave-management":
      return <AdminLeavePage />;
    case "teacher/leave-requests":
      return <TeacherLeavePage />;
    case "student/leave-requests":
    case "parent/leave-requests":
      return <LearnerLeavePage />;
    case "school-admin/results":
      return <ExamsAdmin />;
    case "school-admin/performance":
      return <SchoolPerformance />;
    case "school-admin/marketing":
      return <MarketingPreview />;
    case "school-admin/leads":
      return <LeadsPreview />;
    case "school-admin/recruitment":
      return <RecruitmentPreview />;
    case "school-admin/settings":
      return <SchoolSettings />;

    case "teacher/timetable":
    case "student/timetable":
      return <TimetableView />;
    case "teacher/classes":
      return <TeacherClasses />;
    case "teacher/courses":
    case "student/courses":
      return <Courses />;
    case "teacher/assignments":
    case "student/assignments":
    case "parent/homework":
      return <Assignments />;
    case "teacher/assessments":
      return <TeacherAssessments />;
    case "student/quizzes":
    case "parent/assessments":
      return <LearnerTests />;
    case "teacher/doubt-board":
    case "student/doubt-board":
      return <DoubtBoard />;
    case "teacher/ai-tools":
      return <AiTeachingPreview />;
    case "teacher/performance":
      return <ClassPerformance />;
    case "teacher/announcements":
    case "student/announcements":
    case "parent/announcements":
      return <AnnouncementsFeed />;

    case "student/ai-homework-helper":
      return <HomeworkHelperPreview />;
    case "student/ai-notes":
      return <AiNotesPreview />;
    case "student/daily-quiz":
      return <DailyQuiz />;
    case "student/progress":
    case "parent/performance":
      return <LearnerProgress />;

    case "parent/children":
      return <ChildrenPage />;
    case "school-admin/calendar":
    case "teacher/calendar":
    case "student/calendar":
    case "parent/calendar":
      return <SchoolCalendarPage />;
    case "parent/messages":
    case "teacher/messages":
      return <MessagesInbox />;

    // Preschool care and safety pages
    case "parent/daily-diary":
    case "teacher/daily-diary":
    case "school-admin/daily-diary":
      return <DailyDiaryPage />;
    case "parent/pickup":
    case "teacher/pickup":
    case "school-admin/pickup":
      return <PickupPage />;
    case "parent/health":
    case "teacher/health":
    case "school-admin/health":
      return <HealthPage />;
    case "parent/emergency":
    case "teacher/emergency":
    case "school-admin/emergency":
      return <EmergencyPage />;
    case "parent/transport":
    case "teacher/transport":
    case "school-admin/transport":
      return <TransportPage />;
    case "school-admin/messages":
      return <AdminCommunication />;

    // Phase 4C alumni and community
    case "school-admin/exits":
      return <ExitsPage />;
    case "school-admin/alumni":
      return <AlumniDirectoryPage />;
    case "school-admin/alumni-community":
      return <AlumniCommunityPage />;
    case "school-admin/alumni-import":
      return <AlumniImportPage />;
    case "parent/alumni-profile":
      return <GuardianAlumniPage />;
    case "alumni/alumni-profile":
      return <AlumniProfilePage />;
    case "alumni/alumni-events":
      return <AlumniEventsPage />;
    case "alumni/alumni-opportunities":
      return <AlumniOpportunitiesPage />;
    case "alumni/alumni-network":
      return <AlumniNetworkPage />;
    case "alumni/alumni-privacy":
      return <AlumniPrivacyPage />;

    // Support staff
    case "school-admin/support-staff":
    case "teacher/support-staff":
      return <SupportStaffPage />;
    case "school-admin/staff-attendance":
      return <StaffAttendancePage />;
    case "school-admin/attendance-settings":
      return <AttendanceSettingsPage />;
    case "school-admin/payroll":
      return <PayrollPage />;
    case "school-admin/staff-tasks":
    case "teacher/staff-tasks":
      return <StaffTasksPage />;
    case "staff/tasks":
      return <TasksPage />;
    case "staff/my-attendance":
    case "teacher/my-attendance":
      return <MyAttendancePage />;
    case "staff/payslips":
      return <MyPayslipsPage />;

    // CRM
    case "school-admin/crm-overview":
      return <CrmOverviewPage />;
    case "school-admin/crm-leads":
      return <CrmLeadsPage />;
    case "school-admin/crm-newsletter":
      return <CrmNewsletterPage />;
    case "school-admin/crm-settings":
      return <CrmSettingsPage />;

    // Vendors
    case "school-admin/vendors":
      return <VendorsPage />;
    case "school-admin/vendor-orders":
    case "vendor/vendor-orders":
      return <VendorOrdersPage />;
    case "school-admin/vendor-messages":
    case "vendor/vendor-messages":
      return <VendorChatPage />;
  }
  return <EmptyState>This page is unavailable.</EmptyState>;
}

export function SectionPage({ slug }: { slug: string }) {
  const { role, preschool } = useDemo();
  const allowed = useSectionAllowed(role);
  const permitted = useSectionPermitted(role);
  const pending = useClientPending(role);
  // Which pages a school has follows its modules (checked below), never its
  // name; the preschool experience only renames some pages.
  const entry = findNavItem(role, slug, preschool);
  if (!entry) return <EmptyState>This page is unavailable.</EmptyState>;
  if (!permitted(slug))
    return (
      <EmptyState>
        Your role doesn&apos;t include {entry.title}. Ask your School Admin if
        you need it.
      </EmptyState>
    );
  if (!allowed(slug))
    return (
      <EmptyState>
        {entry.title} isn&apos;t switched on for your school. Contact LessonBox
        if you need it.
      </EmptyState>
    );
  if (pending(slug))
    return (
      <>
        <PageHeader
          title={entry.title}
          description={entry.description}
          group={entry.group}
        />
        <EmptyState>
          {entry.title} is being connected to your school&apos;s records on the
          LessonBox server and will open here soon.
        </EmptyState>
      </>
    );
  return (
    <>
      <PageHeader
        title={entry.title}
        description={entry.description}
        group={entry.group}
        preview={entry.status === "preview"}
      />
      <div className="page-body">{renderSection(role, slug)}</div>
    </>
  );
}
