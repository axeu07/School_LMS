"use client";

import { useEffect, useRef, useState } from "react";
import { schoolProfile, type SchoolProfile } from "@/services/api-client";
import { RotateCcw } from "lucide-react";
import type { AcademicTable } from "@/services/academic-model";
import { resetAcademicState } from "@/services/academic-store";
import { attendancePercentage } from "@/services/attendance-model";
import { resetDoubtState } from "@/services/doubt-store";
import { resetLearningState } from "@/services/learning-store";
import { resetFeeState } from "@/services/fee-store";
import { resetBrandingState } from "@/services/branding-store";
import { resetPrivacyState } from "@/services/privacy-store";
import { logAudit, resetAuditState } from "@/services/audit-store";
import { resetLeaveState } from "@/services/leave-store";
import { getClientSchool } from "@/services/local-store";
import { resetPreschoolState } from "@/services/preschool-store";
import { SectionTopics } from "./results-pages";
import {
  formatPercent,
  gradeAverage,
  sectionLabel,
  sectionSummary,
  studentSummary,
  subjectName,
} from "@/services/insights";
import { currentEnrollment } from "@/services/academic-model";
import { AcademicWorkspace } from "../academic-workspace";
import { useDemo } from "../demo-context";
import { EmptyState, Meter, StatCards, TrendChart } from "../dashboard-widgets";
import { navigationFor } from "../navigation";
import { sectionModules } from "../school-modules";
import { demoRoles } from "@/types/demo";
import { SectionCard } from "../page-header";

export function AcademicPage({ tables }: { tables: AcademicTable[] }) {
  const { actor, records, schoolId } = useDemo();
  return (
    <AcademicWorkspace
      actor={actor}
      school={records}
      tables={tables}
      linkPeople={getClientSchool() === schoolId}
    />
  );
}

export function AdminAssignments() {
  const { records } = useDemo();
  const [section, setSection] = useState("");
  const [status, setStatus] = useState("");
  const rows = records.assignments.map((assignment) => {
    const allocation = records.allocations.find(
      (item) => item.id === assignment.allocation,
    );
    const work = records.submissions.filter(
      (item) => item.assignment === assignment.id,
    );
    return {
      assignment,
      section: allocation?.section ?? "",
      subject: allocation ? subjectName(records, allocation.subject) : "—",
      teacher:
        records.teachers.find((item) => item.id === allocation?.teacher)
          ?.name ?? "—",
      status: assignment.published ? "Published" : "Draft",
      submitted: work.filter((item) => item.status === "Submitted").length,
      graded: work.filter((item) => item.status === "Graded").length,
      revision: work.filter((item) => item.status === "Revision required")
        .length,
    };
  });
  const visible = rows.filter(
    (row) =>
      (!section || row.section === section) &&
      (!status || row.status === status),
  );
  return (
    <>
      <StatCards
        compact
        stats={[
          {
            label: "Assignments",
            value: String(rows.length),
            note: "Across all sections",
            icon: "tasks",
          },
          {
            label: "Published",
            value: String(
              rows.filter((row) => row.status === "Published").length,
            ),
            note: "Visible to students",
            icon: "classes",
          },
          {
            label: "Awaiting review",
            value: String(rows.reduce((sum, row) => sum + row.submitted, 0)),
            note: "Submitted, not yet graded",
            icon: "calendar",
          },
          {
            label: "Graded",
            value: String(rows.reduce((sum, row) => sum + row.graded, 0)),
            note: "Submissions with marks",
            icon: "attendance",
          },
        ]}
      />
      <SectionCard
        title="All assignments"
        description="Teachers create and grade assignments. This view tracks their progress across the school."
        className="page-section"
      >
        <div className="filter-bar">
          <label>
            Section
            <select
              value={section}
              onChange={(event) => setSection(event.target.value)}
            >
              <option value="">All sections</option>
              {records.sections.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.grade} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All statuses</option>
              <option>Published</option>
              <option>Draft</option>
            </select>
          </label>
        </div>
        {visible.length ? (
          <div className="table-wrap">
            <table className="pro-table">
              <thead>
                <tr>
                  <th scope="col">Assignment</th>
                  <th scope="col">Class</th>
                  <th scope="col">Teacher</th>
                  <th scope="col">Due</th>
                  <th scope="col">Status</th>
                  <th scope="col">Submitted</th>
                  <th scope="col">Graded</th>
                  <th scope="col">Revision</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.assignment.id}>
                    <th scope="row">
                      {row.assignment.title}
                      <small>{row.subject}</small>
                    </th>
                    <td>{sectionLabel(records, row.section)}</td>
                    <td>{row.teacher}</td>
                    <td>{row.assignment.due}</td>
                    <td>
                      <span
                        className={
                          "pill " +
                          (row.status === "Published"
                            ? "pill-success"
                            : "pill-muted")
                        }
                      >
                        {row.status}
                      </span>
                    </td>
                    <td>{row.submitted}</td>
                    <td>{row.graded}</td>
                    <td>{row.revision}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState>No assignments match these filters.</EmptyState>
        )}
      </SectionCard>
    </>
  );
}

export function SchoolPerformance() {
  const { records, data, scopeKey } = useDemo();
  const activeYear = records.years.find((item) => item.status === "Active");
  const sections = records.sections.filter(
    (item) => item.status === "Active" && item.year === activeYear?.id,
  );
  const summaries = sections.map((item) => sectionSummary(records, item.id));
  const enrolled = records.students.filter((item) =>
    currentEnrollment(records, item.id),
  );
  const published = new Set(
    records.assignments.filter((item) => item.published).map((item) => item.id),
  );
  const attention = enrolled
    .map((student) => ({
      student,
      summary: studentSummary(records, student.id),
    }))
    .filter(
      ({ summary }) =>
        (summary.attendance !== undefined && summary.attendance < 90) ||
        (summary.average !== undefined && summary.average < 60),
    );
  return (
    <>
      <StatCards
        stats={[
          {
            label: "Enrolled students",
            value: String(enrolled.length),
            note: activeYear ? activeYear.name : "No active year",
            icon: "students",
          },
          {
            label: "Attendance",
            value: formatPercent(attendancePercentage(records.attendance)),
            note: "All recorded sessions",
            icon: "attendance",
          },
          {
            label: "Average grade",
            value: formatPercent(gradeAverage(records, published)),
            note: "Graded assignments",
            icon: "tasks",
          },
          {
            label: "Active sections",
            value: String(sections.length),
            note: "In the active year",
            icon: "classes",
          },
        ]}
      />
      <SectionCard
        title="Sections at a glance"
        description="Live figures from enrollments, attendance and graded work."
        className="page-section"
      >
        {summaries.length ? (
          <div className="table-wrap">
            <table className="pro-table">
              <thead>
                <tr>
                  <th scope="col">Section</th>
                  <th scope="col">Enrollment</th>
                  <th scope="col">Attendance</th>
                  <th scope="col">Submission rate</th>
                  <th scope="col">Average grade</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((summary) => (
                  <tr key={summary.section!.id}>
                    <th scope="row">
                      {summary.section!.grade} · {summary.section!.name}
                      <small>
                        {summary.subjects.join(" · ") || "No subjects"}
                      </small>
                    </th>
                    <td>
                      <span className="meter-cell">
                        {summary.roster.length}/{summary.capacity}
                        <Meter
                          value={
                            (100 * summary.roster.length) /
                            (summary.capacity || 1)
                          }
                          label={
                            summary.roster.length +
                            " of " +
                            summary.capacity +
                            " seats filled"
                          }
                        />
                      </span>
                    </td>
                    <td>{formatPercent(summary.attendance)}</td>
                    <td>{formatPercent(summary.submissionRate)}</td>
                    <td>{formatPercent(summary.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState>
            No active sections in the active academic year.
          </EmptyState>
        )}
      </SectionCard>
      <div className="dashboard-grid">
        <TrendChart key={scopeKey} chart={data.chart} sample />
        <SectionCard
          title="Students needing attention"
          description="Attendance below 90% or an average grade below 60%."
        >
          {attention.length ? (
            <ul className="stack-list">
              {attention.map(({ student, summary }) => (
                <li key={student.id}>
                  <strong>{student.name}</strong>
                  <span>
                    {summary.section ?? "No section"} · Attendance{" "}
                    {formatPercent(summary.attendance)} · Average{" "}
                    {formatPercent(summary.average)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>No students currently need attention.</EmptyState>
          )}
        </SectionCard>
      </div>
      <SectionTopics />
    </>
  );
}

const planLimits: Record<string, number> = { Starter: 750, Professional: 2000 };

/**
 * A client school's settings: its real details from the server. There is
 * no plan usage (no plans are enforced) and no demo data to reset; the
 * modules are the ones LessonBox switched on for the school.
 */
function ClientSchoolSettings() {
  const { records } = useDemo();
  const [profile, setProfile] = useState<SchoolProfile>();
  const [error, setError] = useState("");
  useEffect(() => {
    schoolProfile()
      .then(setProfile)
      .catch(() => setError("The school's details couldn't load."));
  }, []);
  if (error) return <EmptyState>{error}</EmptyState>;
  if (!profile) return <p role="status">Loading…</p>;
  const signIn =
    (typeof window === "undefined" ? "" : window.location.origin) +
    "/login/" +
    profile.slug;
  return (
    <>
      <div className="dashboard-grid">
        <SectionCard
          title="School profile"
          description="Your name, logo and colours are changed on the Branding page. Contact LessonBox to change your school code or address."
        >
          <dl className="detail-list">
            <div>
              <dt>School</dt>
              <dd>{profile.name}</dd>
            </div>
            <div>
              <dt>School code</dt>
              <dd>{profile.code}</dd>
            </div>
            <div>
              <dt>Sign-in page</dt>
              <dd>{signIn}</dd>
            </div>
            <div>
              <dt>City</dt>
              <dd>{profile.location || "—"}</dd>
            </div>
            <div>
              <dt>Account status</dt>
              <dd>
                <span
                  className={
                    "pill " +
                    (profile.status === "ACTIVE"
                      ? "pill-success"
                      : "pill-warning")
                  }
                >
                  {profile.status === "ACTIVE" ? "Active" : "Trial"}
                </span>
              </dd>
            </div>
            <div>
              <dt>Active academic year</dt>
              <dd>
                {records.years.find((item) => item.status === "Active")?.name ??
                  "None"}
              </dd>
            </div>
          </dl>
        </SectionCard>
        <SectionCard
          title="How people sign in"
          description="No one gets a shared or default password."
        >
          <ul className="usage-list">
            <li>Teachers and staff: an email invite to choose a password.</li>
            <li>
              Parents and guardians: their mobile number and a texted code.
            </li>
            <li>
              Students: their student number and an activation code from the
              school, then a password they choose.
            </li>
          </ul>
        </SectionCard>
      </div>
      <SectionCard
        title="Modules"
        description="Switched on for your school by LessonBox. Contact LessonBox to change them."
        className="page-section"
      >
        <ul className="module-grid">
          {profile.modules.map((item) => (
            <li key={item.key}>
              {item.label}
              <span className="pill pill-success">
                {item.foundation ? "Always on" : "On"}
              </span>
            </li>
          ))}
        </ul>
      </SectionCard>
    </>
  );
}

export function SchoolSettings() {
  const { schoolId } = useDemo();
  if (getClientSchool() === schoolId) return <ClientSchoolSettings />;
  return <DemoSchoolSettings />;
}

function DemoSchoolSettings() {
  const { school, records, schoolId, preschool, view } = useDemo();
  const dialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState("");
  const enrolled = records.students.filter((item) =>
    currentEnrollment(records, item.id),
  ).length;
  const limit = planLimits[school.plan] ?? 2000;
  return (
    <>
      <div className="dashboard-grid">
        <SectionCard
          title="School profile"
          description="Profile and branding editing arrive with white-label setup."
        >
          <div className="profile-summary">
            <span className="school-badge">{school.initials}</span>
            <div>
              <strong>{school.name}</strong>
              <span>{school.location}</span>
            </div>
          </div>
          <dl className="detail-list">
            <div>
              <dt>Plan</dt>
              <dd>{school.plan}</dd>
            </div>
            <div>
              <dt>Account status</dt>
              <dd>
                <span
                  className={
                    "pill " +
                    (school.status === "Active"
                      ? "pill-success"
                      : "pill-warning")
                  }
                >
                  {school.status}
                </span>
              </dd>
            </div>
            <div>
              <dt>Active academic year</dt>
              <dd>
                {records.years.find((item) => item.status === "Active")?.name ??
                  "None"}
              </dd>
            </div>
          </dl>
        </SectionCard>
        <SectionCard
          title="Plan usage"
          description="Student seats use live enrollments. Other limits are sample figures."
        >
          <ul className="usage-list">
            <li>
              <span>
                Students{" "}
                <strong>
                  {enrolled} / {limit}
                </strong>
              </span>
              <Meter
                value={(100 * enrolled) / limit}
                label={enrolled + " of " + limit + " student seats used"}
              />
            </li>
            <li>
              <span>
                Storage <strong>12 / 200 GB</strong>{" "}
                <span className="pill pill-preview">Sample</span>
              </span>
              <Meter value={6} label="6% of storage used" />
            </li>
            <li>
              <span>
                AI requests this month <strong>1,240 / 5,000</strong>{" "}
                <span className="pill pill-preview">Sample</span>
              </span>
              <Meter value={25} label="25% of AI requests used" />
            </li>
          </ul>
        </SectionCard>
      </div>
      <SectionCard
        title="Modules"
        description="Live modules use the shared demo records. Preview modules show sample content."
        className="page-section"
      >
        <div className="ax-modules">
          {demoRoles
            .filter((role) => role !== "super-admin")
            .map((role) => {
              const seen = new Set<string>();
              // Only the modules switched on for this school's product.
              const list = navigationFor(role, preschool)
                .flatMap((group) => group.items)
                .filter(
                  (entry) =>
                    entry.slug &&
                    view.moduleOn(sectionModules[entry.slug] ?? "") &&
                    !seen.has(entry.title) &&
                    seen.add(entry.title),
                );
              const live = list.filter((entry) => entry.status === "live");
              return (
                <section key={role} className="ax-module-col">
                  <header>
                    <b>
                      {role === "school-admin"
                        ? "School admin"
                        : role[0].toUpperCase() + role.slice(1)}
                    </b>
                    <span className="ax-chip ax-ok">{live.length} live</span>
                    {list.length > live.length && (
                      <span className="ax-chip ax-idle">
                        {list.length - live.length} preview
                      </span>
                    )}
                  </header>
                  <ul>
                    {list.map((entry) => (
                      <li key={entry.title} data-status={entry.status}>
                        <i aria-hidden="true" />
                        {entry.title}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
        </div>
      </SectionCard>
      <SectionCard
        title="Demo data"
        description="Restore the original records for all three demo schools, including academics, assignments, attendance, leave requests, absence alerts, doubts, courses, tests, exam results and fees."
        className="page-section"
        actions={
          <button
            type="button"
            className="button button-outline"
            onClick={() => dialog.current?.showModal()}
          >
            <RotateCcw size={16} aria-hidden="true" />
            Reset Demo Data
          </button>
        }
      >
        <p role="status" className="form-notice">
          {notice}
        </p>
      </SectionCard>
      <dialog
        ref={dialog}
        className="search-dialog academic-dialog"
        aria-labelledby="reset-title"
      >
        <h2 id="reset-title">Reset Demo Data?</h2>
        <p>Restore the original academic records for every demo school.</p>
        <div className="academic-toolbar">
          <button
            type="button"
            className="button button-outline"
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              resetAcademicState();
              resetDoubtState();
              resetLearningState();
              resetFeeState();
              resetLeaveState();
              resetPreschoolState();
              resetBrandingState();
              resetPrivacyState();
              resetAuditState();
              logAudit(
                schoolId,
                "Records",
                "Reset demo data",
                "All demo schools restored to their original records",
              );
              setNotice("Demo data reset.");
              dialog.current?.close();
            }}
          >
            Confirm reset
          </button>
        </div>
      </dialog>
    </>
  );
}
