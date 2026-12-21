"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { DemoRole } from "@/types/demo";
import { ChatAssistant } from "./chat-assistant";
import { DemoProvider, useDemo } from "./demo-context";
import { DashboardHeader, Sidebar } from "./dashboard-navigation";
import { EmptyState } from "./dashboard-widgets";
import { sidebarPreferenceKey, usePreference } from "./preferences";
import { syncReminders } from "@/services/calendar-model";
import { updateCommunicationState } from "@/services/communication-store";
import { setAuditActor } from "@/services/audit-store";
import { useSchoolBranding } from "@/services/branding-store";
import { presetOf } from "@/services/branding-model";
import { isPlayfulWorkspace } from "@/services/student-stage";
import { brandStyle } from "../brand/school-brand";
import { SessionGuard } from "./session-guard";
import { OfflineStatus } from "./offline-status";
import {
  ClientSchoolGate,
  SupportBanner,
  SyncErrorNotice,
  useApiSession,
} from "./api-session-ui";
import { UrgentBanner } from "@/features/preschool/emergency";
import { useModuleOn } from "./school-modules";
import { VendorLiveLink } from "@/features/vendors/vendor-alerts";

/** Persistent layout: stays mounted while nested role routes change. */
export function RoleShell({
  role,
  children,
}: {
  role: DemoRole;
  children: ReactNode;
}) {
  return (
    <ClientSchoolGate role={role}>
      <DemoProvider
        role={role}
        fallback={
          <main className="route-message">
            <EmptyState>This demo workspace is unavailable.</EmptyState>
          </main>
        }
      >
        <Shell role={role}>{children}</Shell>
      </DemoProvider>
    </ClientSchoolGate>
  );
}

function Shell({ role, children }: { role: DemoRole; children: ReactNode }) {
  const {
    schoolId,
    scopeKey,
    records,
    data,
    stage,
    preschool,
    browserRecords,
  } = useDemo();
  // Urgent alerts come from the Emergency module (4B.5): the browser demo's
  // records for demo schools, the server's for client schools.
  // An Alumni profile has no current-member alerts (Phase 4C).
  // A vendor is an outside company: it gets none of the school's shared
  // records (alerts, calendar reminders, the assistant).
  const outsider = role === "vendor";
  const emergency =
    useModuleOn(role, "emergency") && role !== "alumni" && !outsider;
  const branding = useSchoolBranding(schoolId);
  // A school with a ready-made look (branding.preset, set by the platform
  // team) wears it: "oak-ivy" is the Oak & Ivy website theme. The browser
  // demo's preschool wears it too. Every other school workspace follows the
  // school's own brand colour. The platform console always uses the
  // LessonBox theme.
  const theme =
    role !== "super-admin" &&
    (presetOf(branding) === "oak-ivy" || (preschool && browserRecords))
      ? "oak-ivy"
      : "brand";
  const designSystem = !isPlayfulWorkspace(stage);
  const apiSession = useApiSession(role);
  const personName = data.person.name;
  // Every saved change is attributed to whoever is using this workspace.
  useEffect(() => {
    setAuditActor({ role, name: personName });
  }, [role, personName]);
  // Upcoming exam/PTM reminders are generated when the demo opens (or the
  // school changes) — there is no background scheduler in the browser demo.
  useEffect(() => {
    if (role === "super-admin" || outsider) return;
    updateCommunicationState((state) =>
      syncReminders(state, records, schoolId, new Date()),
    );
  }, [role, outsider, schoolId, records]);
  const [collapsedPreference, setCollapsed] = usePreference(
    sidebarPreferenceKey,
    "false",
  );
  const collapsed = collapsedPreference === "true";
  const menu = useRef<HTMLDialogElement>(null);
  return (
    <div
      className="app-shell"
      data-role={role}
      data-stage={stage}
      data-school={schoolId}
      // Every workspace uses the ACADMAXIS design system (admin-ui.css,
      // docs/ui-redesign/design-system.md) except students up to Class 8,
      // who keep the playful theme in role-themes.css.
      data-ui={designSystem ? "ax" : undefined}
      data-theme={
        theme === "oak-ivy" ? theme : designSystem ? undefined : theme
      }
      data-collapsed={collapsed ? "true" : undefined}
      // School colours (from the logo) everywhere except the platform, the
      // playful workspace (its own theme colours) and a ready-made look
      // (oak-ivy.css sets its own colours).
      style={
        role === "super-admin" || !designSystem || theme === "oak-ivy"
          ? undefined
          : brandStyle(branding)
      }
    >
      <SessionGuard role={role} school={schoolId} />
      <VendorLiveLink role={role} />
      <a className="skip-link" href="#main-content">
        Skip to page content
      </a>
      <aside className="app-sidebar">
        <Sidebar
          role={role}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed(String(!collapsed))}
        />
      </aside>
      <div className="dashboard-stage">
        <DashboardHeader onOpenMenu={() => menu.current?.showModal()} />
        {apiSession?.api?.support && <SupportBanner session={apiSession} />}
        <OfflineStatus role={role} />
        <SyncErrorNotice />
        {emergency && <UrgentBanner />}
        <main
          id="main-content"
          className="dashboard-main"
          tabIndex={-1}
          key={scopeKey}
        >
          {children}
        </main>
      </div>
      <dialog
        ref={menu}
        className="mobile-dialog"
        aria-label="Navigation"
        onClick={(event) => {
          if (event.target === event.currentTarget) menu.current?.close();
        }}
      >
        <button
          className="icon-button dialog-close"
          type="button"
          aria-label="Close navigation"
          onClick={() => menu.current?.close()}
        >
          <X size={20} aria-hidden="true" />
        </button>
        <Sidebar role={role} onNavigate={() => menu.current?.close()} />
      </dialog>
      {/* The assistant answers K-12 questions (homework, doubts, leads). */}
      {!preschool && !outsider && <ChatAssistant key={scopeKey} />}
    </div>
  );
}
