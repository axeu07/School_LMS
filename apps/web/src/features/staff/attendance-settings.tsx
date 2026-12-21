"use client";

import { useState, type FormEvent } from "react";
import { Clock, History, Scale } from "lucide-react";
import {
  Card,
  Empty,
  Modal,
  Note,
  Pill,
  type Tone,
} from "@/features/preschool/ui";
import {
  mealNames,
  rulesInWords,
  rulesProblem,
  type DayRules,
  type Hours,
  type MealRule,
  type TimeRule,
} from "@/services/care/day-rules";
import type {
  CheckInActions,
  CheckInView,
  Recalculation,
  WorkPerson,
} from "@/services/server-check-in";
import type { StaffStatus } from "@/services/server-staff";
import { CampusCard } from "./campus-card";
import { clock12 } from "./shift-dial";
import { dayLabel, Gate, monthLabel, statusTone, useAct } from "./staff-shared";
import { useCheckIn } from "./use-check-in";

/* Administration → Attendance Settings: everything about check-in in one
   place, as in HR Intel: where, when, and what late or early costs. */

type CardProps = {
  view: CheckInView;
  actions: CheckInActions;
  busy: boolean;
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
};

const hoursLabel = ({ start, end }: Hours) =>
  !start ? "Not set" : clock12(start) + (end ? " – " + clock12(end) : "");

/* ---------- Check-in and check-out times ---------- */

type Kind = "all" | WorkPerson["kind"];
const kinds: [Kind, string][] = [
  ["all", "Everyone"],
  ["teacher", "Teachers"],
  ["staff", "Support staff"],
];

/** Who the times being edited are for: the school, or some people. */
type HoursDraft = Hours & { members: string[] | "school"; title: string };

function HoursCard({ view, actions, busy, act }: CardProps) {
  const [kind, setKind] = useState<Kind>("all");
  const [find, setFind] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [draft, setDraft] = useState<HoursDraft | null>(null);
  const [error, setError] = useState("");
  const at = { date: view.date };
  const { rules } = view;
  const shown = view.people.filter(
    (item) =>
      (kind === "all" || item.kind === kind) &&
      (item.name + " " + item.job).toLowerCase().includes(find.toLowerCase()),
  );
  const all = shown.length > 0 && shown.every((p) => chosen.includes(p.id));
  const edit = (next: HoursDraft) => {
    setError("");
    setDraft(next);
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const hours = { start: draft.start, end: draft.end };
    try {
      if (draft.members === "school")
        await actions.saveRules({ ...rules, ...hours }, at);
      else await actions.saveHours(draft.members, hours, at);
      setDraft(null);
      setChosen([]);
    } catch (failure) {
      // Shown in the form: a toast would sit behind the dialog.
      setError((failure as Error).message);
    }
  };
  const followSchool = (members: string[]) =>
    void act(
      () => actions.saveHours(members, { start: "", end: "" }, at),
      "They now follow the school hours.",
    ).then((ok) => ok && setChosen([]));
  const picked = view.people.filter((item) => chosen.includes(item.id));
  return (
    <Card
      title="Check-in and check-out times"
      icon={Clock}
      subtitle="Everyone follows the school hours unless you give them their own. Tick several people to set their times together."
    >
      <div className="hours-school">
        <span>
          <strong>School hours</strong>
          <small>{hoursLabel(rules)}</small>
        </span>
        {view.canManage && (
          <button
            type="button"
            className="button button-outline"
            onClick={() =>
              edit({
                members: "school",
                title: "School hours",
                start: rules.start,
                end: rules.end,
              })
            }
          >
            Change
          </button>
        )}
      </div>
      <div className="hours-tools">
        <div className="pk-segment" role="group" aria-label="Show">
          {kinds.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              onClick={() => setKind(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          placeholder="Find a person"
          aria-label="Find a person"
          value={find}
          onChange={(event) => setFind(event.target.value)}
        />
      </div>
      {view.canManage && shown.length > 0 && (
        <div className="hours-bulk">
          <label>
            <input
              type="checkbox"
              checked={all}
              onChange={() =>
                setChosen(
                  all
                    ? chosen.filter((id) => !shown.some((p) => p.id === id))
                    : [...new Set([...chosen, ...shown.map((p) => p.id)])],
                )
              }
            />
            {chosen.length ? chosen.length + " chosen" : "Choose all"}
          </label>
          <span className="pk-spacer" />
          <button
            type="button"
            className="button button-outline"
            disabled={busy || !picked.some((item) => item.start)}
            onClick={() => followSchool(chosen)}
          >
            Use school hours
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={busy || !chosen.length}
            onClick={() =>
              edit({
                members: chosen,
                title:
                  chosen.length === 1
                    ? picked[0].name
                    : "Times for " + chosen.length + " people",
                start: picked[0].start || rules.start,
                end: picked[0].end || rules.end,
              })
            }
          >
            Set times
          </button>
        </div>
      )}
      {shown.length ? (
        <ul className="hours-people">
          {shown.map((person) => (
            <li key={person.id}>
              <label>
                {view.canManage && (
                  <input
                    type="checkbox"
                    aria-label={"Choose " + person.name}
                    checked={chosen.includes(person.id)}
                    onChange={() =>
                      setChosen(
                        chosen.includes(person.id)
                          ? chosen.filter((id) => id !== person.id)
                          : [...chosen, person.id],
                      )
                    }
                  />
                )}
                <span>
                  <strong>{person.name}</strong>
                  <small>{person.job}</small>
                </span>
              </label>
              <span className="hours-of" data-own={!!person.start || undefined}>
                {person.start ? hoursLabel(person) : "School hours"}
              </span>
              {view.canManage && (
                <button
                  type="button"
                  className="text-button"
                  aria-label={"Set times for " + person.name}
                  onClick={() =>
                    edit({
                      members: [person.id],
                      title: person.name,
                      start: person.start || rules.start,
                      end: person.end || rules.end,
                    })
                  }
                >
                  Edit
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>
          {view.people.length
            ? "Nobody matches."
            : "Add teachers or support staff first (People, Staff)."}
        </Empty>
      )}
      <Modal
        open={!!draft}
        title={draft?.title ?? ""}
        onClose={() => setDraft(null)}
      >
        {draft && (
          <form className="pk-form" onSubmit={(event) => void save(event)}>
            <div className="field-row">
              {(
                [
                  ["start", "Check-in time"],
                  ["end", "Check-out time"],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="time"
                    required
                    value={draft[key]}
                    onChange={(event) =>
                      setDraft({ ...draft, [key]: event.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            <p className="pk-muted">
              Used from the next check-in. For earlier days, see Recalculate a
              month below.
            </p>
            {error && (
              <p className="check-in-place" data-tone="danger" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="button button-primary">
              Save times
            </button>
          </form>
        )}
      </Modal>
    </Card>
  );
}

/* ---------- Late, early, half days, overtime, meals ---------- */

function Switch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="rule-switch">
      <span>
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
}) {
  return (
    <label className="rule-number">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        required
        value={Number.isNaN(value) ? "" : value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}

/** Coming late, or leaving early. */
function TimeRuleFields({
  title,
  verb,
  rule,
  onChange,
}: {
  title: string;
  verb: "late" | "early";
  rule: TimeRule;
  onChange: (rule: TimeRule) => void;
}) {
  const set = (next: Partial<TimeRule>) => onChange({ ...rule, ...next });
  return (
    <div className="rule-group" role="group" aria-label={title}>
      <Switch label={title} checked={rule.on} onChange={(on) => set({ on })} />
      {rule.on && (
        <>
          <NumberField
            label="Grace (minutes)"
            value={rule.grace}
            onChange={(grace) => set({ grace })}
          />
          <div
            className="pk-segment"
            role="group"
            aria-label={title + ": what happens"}
          >
            {(
              [
                ["half", "Half day"],
                ["cut", "Cut money"],
              ] as const
            ).map(([action, label]) => (
              <button
                key={action}
                type="button"
                aria-pressed={rule.action === action}
                onClick={() => set({ action })}
              >
                {label}
              </button>
            ))}
          </div>
          {rule.action === "cut" && (
            <div className="field-row">
              <NumberField
                label="Cut (₹)"
                value={rule.amount}
                onChange={(amount) => set({ amount })}
              />
              <NumberField
                label="For every (minutes)"
                value={rule.every}
                onChange={(every) => set({ every })}
              />
            </div>
          )}
          <NumberField
            label={"Absent if more than … minutes " + verb + " (0 = never)"}
            value={rule.absentAfter}
            onChange={(absentAfter) => set({ absentAfter })}
          />
        </>
      )}
    </div>
  );
}

function MealFields({
  meal,
  onChange,
}: {
  meal: MealRule;
  onChange: (meal: MealRule) => void;
}) {
  const set = (next: Partial<MealRule>) => onChange({ ...meal, ...next });
  return (
    <>
      <Switch
        label={mealNames[meal.key]}
        checked={meal.on}
        onChange={(on) => set({ on })}
      />
      {meal.on && (
        <div className="rule-meal">
          <NumberField
            label="Amount (₹)"
            value={meal.amount}
            onChange={(amount) => set({ amount })}
          />
          <label className="rule-number">
            <span>Meal time</span>
            <input
              type="time"
              required
              value={meal.at}
              onChange={(event) => set({ at: event.target.value })}
            />
          </label>
          <Switch
            label="Every day they come in"
            hint="Off: only when they are in at the meal time"
            checked={meal.everyDay}
            onChange={(everyDay) => set({ everyDay })}
          />
          <Switch
            label="Also on a half day"
            checked={meal.half}
            onChange={(half) => set({ half })}
          />
        </div>
      )}
    </>
  );
}

function RulesCard({ view, actions, busy, act }: CardProps) {
  const [draft, setDraft] = useState<DayRules | null>(null);
  // The school hours are set above and may change while this is open.
  const { start, end } = view.rules;
  const rules = draft ? { ...draft, start, end } : view.rules;
  const set = (next: Partial<DayRules>) => setDraft({ ...rules, ...next });
  const problem = draft ? rulesProblem(rules) : "";
  const save = (event: FormEvent) => {
    event.preventDefault();
    void act(
      () => actions.saveRules(rules, { date: view.date }),
      "Rules saved. They apply from the next check-in.",
    ).then((ok) => ok && setDraft(null));
  };
  return (
    <Card
      title="Late, early and other rules"
      icon={Scale}
      subtitle="Each person is judged by their own times. A day you mark by hand is never changed by these rules. Support staff's cuts go into their payslips; teachers have no payroll here, so theirs are only recorded."
    >
      <form className="rules-form" onSubmit={save}>
        <fieldset disabled={!view.canManage}>
          <Switch
            label="Use attendance rules"
            hint="Off: check-ins are only marked Present or Late, and nothing is cut"
            checked={rules.on}
            onChange={(on) => set({ on })}
          />
          {rules.on && (
            <>
              <div className="rules-grid">
                <TimeRuleFields
                  title="Coming late"
                  verb="late"
                  rule={rules.late}
                  onChange={(late) => set({ late })}
                />
                <TimeRuleFields
                  title="Leaving early"
                  verb="early"
                  rule={rules.early}
                  onChange={(early) => set({ early })}
                />
                <div className="rule-group">
                  <Switch
                    label="Half-day point"
                    hint="In after the middle of the day, or out before it, is Absent"
                    checked={rules.halfPoint}
                    onChange={(halfPoint) => set({ halfPoint })}
                  />
                  {rules.halfPoint && (
                    <label className="rule-number">
                      <span>Absent if in after (empty = the middle)</span>
                      <input
                        type="time"
                        value={rules.halfInAt}
                        onChange={(event) =>
                          set({ halfInAt: event.target.value })
                        }
                      />
                    </label>
                  )}
                </div>
                <div className="rule-group">
                  <Switch
                    label="Limit a day's cuts"
                    hint="Late and early cuts never pass half a day's pay"
                    checked={rules.capHalfDay}
                    onChange={(capHalfDay) => set({ capHalfDay })}
                  />
                  <Switch
                    label="Approved leave is paid"
                    checked={rules.leavePaid}
                    onChange={(leavePaid) => set({ leavePaid })}
                  />
                  <NumberField
                    label="Absences in a month that cost one more day's pay (0 = off)"
                    value={rules.absencesPerDayOff}
                    onChange={(absencesPerDayOff) => set({ absencesPerDayOff })}
                  />
                </div>
                <div className="rule-group">
                  <Switch
                    label="Overtime in days"
                    hint="Time past their check-out time"
                    checked={rules.overtime.on}
                    onChange={(on) =>
                      set({ overtime: { ...rules.overtime, on } })
                    }
                  />
                  {rules.overtime.on && (
                    <div className="field-row">
                      <NumberField
                        label="Hours for +½ day"
                        step={0.5}
                        value={rules.overtime.halfAfter}
                        onChange={(halfAfter) =>
                          set({ overtime: { ...rules.overtime, halfAfter } })
                        }
                      />
                      <NumberField
                        label="Hours for +1 day"
                        step={0.5}
                        value={rules.overtime.fullAfter}
                        onChange={(fullAfter) =>
                          set({ overtime: { ...rules.overtime, fullAfter } })
                        }
                      />
                    </div>
                  )}
                </div>
                <div className="rule-group">
                  <p className="rule-title">
                    <strong>Meal money</strong>
                  </p>
                  {rules.meals.map((meal) => (
                    <MealFields
                      key={meal.key}
                      meal={meal}
                      onChange={(next) =>
                        set({
                          meals: rules.meals.map((item) =>
                            item.key === next.key ? next : item,
                          ),
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            </>
          )}
        </fieldset>
        {problem ? (
          <p className="check-in-place" data-tone="danger" role="alert">
            {problem}
          </p>
        ) : (
          <RulesInWords rules={rules} />
        )}
        {draft && (
          <div className="pk-row rules-save">
            <span className="pk-spacer" />
            <button
              type="button"
              className="button button-outline"
              onClick={() => setDraft(null)}
            >
              Undo changes
            </button>
            <button
              type="submit"
              className="button button-primary"
              disabled={busy || !!problem}
            >
              Save rules
            </button>
          </div>
        )}
      </form>
    </Card>
  );
}

/** The rules as sentences; also shown to the people they apply to. */
export function RulesInWords({
  rules,
  own,
}: {
  rules: DayRules;
  /** The reader's own times. */
  own?: Hours;
}) {
  return (
    <div className="rules-words">
      <strong>In plain words</strong>
      <ul>
        {rulesInWords(rules, own).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Recalculate a month ---------- */

function RecalculateCard({ view, actions }: CardProps) {
  const [month, setMonth] = useState(view.today.slice(0, 7));
  const [result, setResult] = useState<Recalculation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (apply: boolean) => {
    setBusy(true);
    setError("");
    try {
      setResult(await actions.recalculate(month, apply));
      if (apply) void actions.show({ date: view.date });
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  };
  const rupees = (value: number) => "₹" + value.toLocaleString("en-IN");
  const tone = (status: string): Tone => statusTone[status as StaffStatus];
  return (
    <Card
      title="Recalculate a month"
      icon={History}
      subtitle="Changed the rules or times? See what they would do to days already recorded, then apply it. Days marked by hand and paid months stay as they are."
    >
      <div className="pk-row check-in-start">
        <input
          type="month"
          aria-label="Month to recalculate"
          value={month}
          max={view.today.slice(0, 7)}
          onChange={(event) => {
            if (!event.target.value) return;
            setMonth(event.target.value);
            setResult(null);
          }}
        />
        <button
          type="button"
          className="button button-outline"
          disabled={busy}
          onClick={() => void run(false)}
        >
          {busy ? "Checking…" : "Check the changes"}
        </button>
        {result && !result.applied && result.changes.length > 0 && (
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => void run(true)}
          >
            Apply to {result.changes.length}{" "}
            {result.changes.length === 1 ? "day" : "days"}
          </button>
        )}
      </div>
      {error && (
        <p className="check-in-place" data-tone="danger" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div role="status">
          <p className="recalculated">
            {result.applied
              ? "Applied to " +
                result.changes.length +
                (result.changes.length === 1 ? " day" : " days") +
                " in " +
                monthLabel(month) +
                ". Create payslips again to update pay."
              : result.changes.length
                ? "Nothing has changed yet. These days would change:"
                : "Nothing would change in " + monthLabel(month) + "."}
            {result.kept > 0 &&
              " " + result.kept + " marked by hand or paid, left alone."}
          </p>
          <ul className="pk-list">
            {result.changes.map((change) => (
              <li key={change.member + change.date}>
                <span>
                  <strong>
                    {change.name} · {dayLabel(change.date)}
                  </strong>
                  <small>{change.reason || "Within the rules"}</small>
                </span>
                <div className="recalculated-to">
                  <Pill tone={tone(change.from)}>{change.from}</Pill>
                  {change.from !== change.to && (
                    <>
                      <span aria-label="becomes">→</span>
                      <Pill tone={tone(change.to)}>{change.to}</Pill>
                    </>
                  )}
                  {change.cutBefore !== change.cutAfter && (
                    <small>
                      Cut {rupees(change.cutBefore)} → {rupees(change.cutAfter)}
                    </small>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

export function AttendanceSettingsPage() {
  const { client, view, error, actions } = useCheckIn();
  const { toast, busy, act } = useAct(true);
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const props = { view, actions, busy, act };
        return (
          <div className="pk-stack">
            {toast.element}
            {!client && (
              <Note>
                Demo: these settings stay on this device. For a client school
                they are saved on the LessonBox server and apply to everyone.
              </Note>
            )}
            <CampusCard view={view} actions={actions} act={act} />
            <HoursCard {...props} />
            <RulesCard {...props} />
            <RecalculateCard {...props} />
          </div>
        );
      }}
    </Gate>
  );
}
