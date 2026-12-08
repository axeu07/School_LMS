"use client";

import { useState } from "react";
import { DoorOpen, GraduationCap, Undo2 } from "lucide-react";
import {
  alumniServer,
  useLifecycle,
  type Capacity,
  type GraduationPreview,
} from "@/services/server-alumni";
import { FormSteps } from "@/features/demo/form-steps";
import { useIsClientSchool } from "@/features/demo/school-modules";
import { useToast } from "@/features/demo/toast";
import { Card, Empty, Modal, Note, Pill } from "@/features/preschool/ui";

const reasons: Record<Capacity, string[]> = {
  student: ["Withdrawn"],
  staff: ["Resigned", "Retired", "Exited"],
};

/**
 * Phase 4C: explicit Graduate class and Record exit actions. Only these
 * create alumni profiles; ordinary status changes never do. Works whether or
 * not the alumni module is on: graduation and exits are school records.
 */
export function ExitsPage() {
  const client = useIsClientSchool();
  const toast = useToast();
  const server = useLifecycle(client);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<GraduationPreview | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [graduatedOn, setGraduatedOn] = useState("");
  const [exit, setExit] = useState({
    member: "",
    capacity: "staff" as Capacity,
    reason: "Resigned",
    effectiveOn: "",
    note: "",
    dateOfBirth: "",
  });
  const act = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await work();
      toast.show(success);
      return true;
    } catch (failure) {
      toast.show((failure as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!client)
    return (
      <Note>
        Graduation and exits are recorded on the LessonBox server for client
        schools. Demo schools keep their sample roster unchanged.
      </Note>
    );
  if (server.error) return <Empty>{server.error}</Empty>;
  const view = server.view;
  if (!view)
    return (
      <div className="pk-loading" aria-busy="true">
        <span />
        <span />
        <span />
      </div>
    );
  const person = view.people.find((p) => p.id === exit.member);

  return (
    <div className="pk-stack">
      {toast.element}
      <Card
        title="Graduate a final-year class"
        icon={GraduationCap}
        subtitle="Mark a class as final-year first. Graduating is all or nothing, and running it again skips students already graduated."
      >
        {view.classes.length ? (
          <ul className="pk-list">
            {view.classes.map((item) => (
              <li key={item.id}>
                <span>
                  <strong>{item.name}</strong>
                  <small>
                    {item.sections
                      .map(
                        (section) =>
                          section.name +
                          " (" +
                          section.year +
                          ", " +
                          section.enrolled +
                          " enrolled)",
                      )
                      .join(" · ") || "No sections"}
                  </small>
                </span>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={item.graduating}
                    disabled={busy}
                    onChange={(e) =>
                      void act(
                        () =>
                          alumniServer.setGraduating(item.id, e.target.checked),
                        e.target.checked
                          ? "Marked as a final-year class."
                          : "No longer a final-year class.",
                      )
                    }
                  />
                  Final year
                </label>
                {item.graduating &&
                  item.sections.map((section) => (
                    <button
                      key={section.id}
                      type="button"
                      className="button button-outline"
                      disabled={
                        busy ||
                        section.yearStatus === "Draft" ||
                        section.enrolled === 0
                      }
                      onClick={() =>
                        void act(async () => {
                          const next = await alumniServer.graduationPreview(
                            section.id,
                          );
                          setPreview(next);
                          setChosen(
                            next.students
                              .filter((s) => !s.graduated)
                              .map((s) => s.id),
                          );
                          setGraduatedOn(view.today);
                        }, "Check the students, then confirm.")
                      }
                    >
                      Graduate {section.name}
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No classes yet.</Empty>
        )}
      </Card>

      <Card
        title="Record an exit"
        icon={DoorOpen}
        subtitle="A withdrawn student or a member of staff who resigned, retired or left. Only that capacity ends; other roles they hold stay, and their sessions for it end at once."
      >
        <form
          className="pk-form"
          onSubmit={(event) => {
            event.preventDefault();
            void act(
              () =>
                alumniServer.recordExit({
                  ...exit,
                  note: exit.note || undefined,
                  dateOfBirth: exit.dateOfBirth || undefined,
                }),
              "Exit recorded. Their alumni profile was created where the module is on.",
            ).then(
              (ok) =>
                ok &&
                setExit({ ...exit, member: "", note: "", dateOfBirth: "" }),
            );
          }}
        >
          <FormSteps
            steps={[
              {
                title: "Person and reason",
                content: (
                  <div className="field-row">
                    <label>
                      Person
                      <select
                        required
                        value={exit.member}
                        onChange={(e) => {
                          const next = view.people.find(
                            (p) => p.id === e.target.value,
                          );
                          const capacity = next?.capacities.includes(
                            exit.capacity,
                          )
                            ? exit.capacity
                            : (next?.capacities[0] ?? "staff");
                          setExit({
                            ...exit,
                            member: e.target.value,
                            capacity,
                            reason: reasons[capacity][0],
                          });
                        }}
                      >
                        <option value="">Choose</option>
                        {view.people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.roles.join(", ")})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      As
                      <select
                        value={exit.capacity}
                        onChange={(e) => {
                          const capacity = e.target.value as Capacity;
                          setExit({
                            ...exit,
                            capacity,
                            reason: reasons[capacity][0],
                          });
                        }}
                      >
                        {(person?.capacities ?? ["staff", "student"]).map(
                          (c) => (
                            <option key={c} value={c}>
                              {c === "staff" ? "Staff" : "Student"}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      Reason
                      <select
                        value={exit.reason}
                        onChange={(e) =>
                          setExit({ ...exit, reason: e.target.value })
                        }
                      >
                        {reasons[exit.capacity].map((r) => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Effective
                      <input
                        type="date"
                        required
                        max={view.today}
                        value={exit.effectiveOn}
                        onChange={(e) =>
                          setExit({ ...exit, effectiveOn: e.target.value })
                        }
                      />
                    </label>
                  </div>
                ),
              },
              {
                title: "Details",
                content: (
                  <>
                    {exit.capacity === "student" && (
                      <label>
                        Date of birth, if checked against an ID (leave blank and
                        the alumni profile stays guardian-managed)
                        <input
                          type="date"
                          max={view.today}
                          value={exit.dateOfBirth}
                          onChange={(e) =>
                            setExit({ ...exit, dateOfBirth: e.target.value })
                          }
                        />
                      </label>
                    )}
                    <label>
                      Note (school only)
                      <input
                        maxLength={500}
                        value={exit.note}
                        onChange={(e) =>
                          setExit({ ...exit, note: e.target.value })
                        }
                      />
                    </label>
                  </>
                ),
              },
            ]}
            actions={
              <button type="submit" className="button" disabled={busy}>
                Record exit
              </button>
            }
          />
        </form>
      </Card>

      <Card title="Exits and graduations" icon={Undo2}>
        {view.exits.length ? (
          <div className="table-scroll">
            <table className="pk-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>As</th>
                  <th>Reason</th>
                  <th>Effective</th>
                  <th>Last position</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {view.exits.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>{item.capacity === "staff" ? "Staff" : "Student"}</td>
                    <td>
                      {item.reason}
                      {item.source === "import" ? " (imported)" : ""}
                    </td>
                    <td>{item.effectiveOn}</td>
                    <td>{item.lastPosition || "—"}</td>
                    <td>
                      {item.rejoined ? (
                        <Pill tone="info">
                          Rejoined {item.rejoined.slice(0, 10)}
                        </Pill>
                      ) : (
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy}
                          onClick={() =>
                            void act(
                              () => alumniServer.rejoin(item.id),
                              "Rejoined. Their earlier profile was reopened; no duplicate was made.",
                            )
                          }
                        >
                          Rejoin
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No exits recorded yet.</Empty>
        )}
      </Card>

      <Modal
        open={!!preview}
        title={
          preview ? "Graduate " + preview.name + " (" + preview.year + ")" : ""
        }
        onClose={() => setPreview(null)}
        wide
      >
        {preview && (
          <form
            className="pk-form"
            onSubmit={(event) => {
              event.preventDefault();
              void act(async () => {
                const result = await alumniServer.graduate({
                  section: preview.section,
                  effectiveOn: graduatedOn,
                  students: chosen,
                });
                toast.show(
                  result.graduated +
                    " graduated" +
                    (result.alreadyGraduated
                      ? ", " + result.alreadyGraduated + " already were"
                      : "") +
                    ".",
                );
              }, "Graduated.").then((ok) => ok && setPreview(null));
            }}
          >
            {!preview.yearOpen && (
              <Note>
                This academic year isn&apos;t open, so the class can&apos;t
                graduate.
              </Note>
            )}
            <ul className="pk-list">
              {preview.students.map((student) => (
                <li key={student.id}>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      disabled={student.graduated}
                      checked={student.graduated || chosen.includes(student.id)}
                      onChange={(e) =>
                        setChosen(
                          e.target.checked
                            ? [...chosen, student.id]
                            : chosen.filter((id) => id !== student.id),
                        )
                      }
                    />
                    {student.name}
                  </label>
                  {student.graduated && (
                    <Pill tone="good">Already graduated</Pill>
                  )}
                </li>
              ))}
            </ul>
            <label>
              Graduated on
              <input
                type="date"
                required
                max={view.today}
                value={graduatedOn}
                onChange={(e) => setGraduatedOn(e.target.value)}
              />
            </label>
            <Note>
              Unticked students stay enrolled. Their enrolment becomes
              Graduated, their student sign-in ends, and parents keep access to
              fees and records.
            </Note>
            <button
              type="submit"
              className="button"
              disabled={busy || !preview.yearOpen || !chosen.length}
            >
              Graduate {chosen.length} student{chosen.length === 1 ? "" : "s"}
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
}
