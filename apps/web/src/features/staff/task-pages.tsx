"use client";

import { useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Hourglass,
  ListChecks,
  Plus,
  Send,
} from "lucide-react";
import { useDemo } from "@/features/demo/demo-context";
import { useIsClientSchool } from "@/features/demo/school-modules";
import { useToast } from "@/features/demo/toast";
import {
  Card,
  Empty,
  Modal,
  Note,
  Pill,
  Stat,
  type Tone,
} from "@/features/preschool/ui";
import {
  tasksServer,
  useServerTasks,
  type StaffTask,
  type TaskInput,
  type TaskStatus,
  type TasksView,
} from "@/services/server-tasks";
import { sampleTasksView } from "./tasks-demo";

/* ---------- Shared ---------- */

const statusTone: Record<TaskStatus, Tone> = {
  "Awaiting approval": "warn",
  Declined: "danger",
  "To do": "info",
  "In progress": "accent",
  Done: "good",
  Cancelled: "muted",
};
const open = (task: StaffTask) =>
  task.status === "To do" || task.status === "In progress";
const dateLabel = (date: string) =>
  new Date(date.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

/** The server's task view for a client school, or the demo sample. */
export function useTasks() {
  const client = useIsClientSchool();
  const { role } = useDemo();
  const server = useServerTasks(client);
  return {
    client,
    view: client ? server.view : sampleTasksView(role),
    error: client ? server.error : undefined,
  };
}

function useAct(client: boolean) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (!client) {
      toast.show(
        "This is sample data. Sign in to a client school to save tasks.",
        "error",
      );
      return false;
    }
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
  return { toast, busy, act };
}

function Gate({
  view,
  error,
  children,
}: {
  view: TasksView | undefined;
  error?: string;
  children: (view: TasksView) => React.ReactNode;
}) {
  if (error) return <Empty>{error}</Empty>;
  if (!view)
    return (
      <div className="pk-loading" aria-busy="true">
        <span />
        <span />
        <span />
      </div>
    );
  return <>{children(view)}</>;
}

function SampleNote({ client }: { client: boolean }) {
  if (client) return null;
  return (
    <Note>
      Sample data. For a client school, tasks are saved on the LessonBox server.
    </Note>
  );
}

/** One line about a task: who, when and how urgent. */
function TaskMeta({
  task,
  show,
}: {
  task: StaffTask;
  show: "to" | "from" | "both";
}) {
  const parts = [
    show !== "from" ? "To " + task.assignee.name : "",
    show !== "to" ? "From " + task.createdBy.name : "",
    task.approver ? "Approver " + task.approver.name : "",
    task.dueOn ? "Due " + dateLabel(task.dueOn) : "",
  ].filter(Boolean);
  return <small>{parts.join(" · ")}</small>;
}

function TaskText({ task }: { task: StaffTask }) {
  return (
    <>
      {task.details && <small>{task.details}</small>}
      {task.progressNote && <small>Update: {task.progressNote}</small>}
      {task.decisionNote && <small>Approver: {task.decisionNote}</small>}
    </>
  );
}

function Badges({ task }: { task: StaffTask }) {
  return (
    <>
      {task.overdue && <Pill tone="danger">Overdue</Pill>}
      {task.priority === "High" && <Pill tone="warn">High</Pill>}
      <Pill tone={statusTone[task.status]}>{task.status}</Pill>
    </>
  );
}

/** Filters a task list: open ones, finished ones, or all. */
function useFilter(initial: "Open" | "Closed" | "All" = "Open") {
  const [filter, setFilter] = useState(initial);
  const apply = (tasks: StaffTask[]) =>
    filter === "All"
      ? tasks
      : tasks.filter((task) =>
          filter === "Open"
            ? open(task) || task.status === "Awaiting approval"
            : !open(task) && task.status !== "Awaiting approval",
        );
  const control = (
    <div className="pk-segment" role="group" aria-label="Show tasks">
      {(["Open", "Closed", "All"] as const).map((item) => (
        <button
          key={item}
          type="button"
          aria-pressed={filter === item}
          onClick={() => setFilter(item)}
        >
          {item === "Closed" ? "Done / closed" : item}
        </button>
      ))}
    </div>
  );
  return { apply, control };
}

/* ---------- Assign a task ---------- */

const blank = (view: TasksView): TaskInput => ({
  title: "",
  details: "",
  priority: "Normal",
  dueOn: "",
  assignee: "",
  approver: view.scope === "staff" ? "" : undefined,
});

function AssignModal({
  view,
  open: shown,
  onClose,
  busy,
  act,
}: {
  view: TasksView;
  open: boolean;
  onClose: () => void;
  busy: boolean;
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  const [input, setInput] = useState<TaskInput>(() => blank(view));
  const staff = view.scope === "staff";
  const set = (fields: Partial<TaskInput>) =>
    setInput((current) => ({ ...current, ...fields }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void act(
      () =>
        tasksServer.create({
          ...input,
          dueOn: input.dueOn || undefined,
        }),
      staff
        ? "Sent for approval. It reaches them once approved."
        : "Task assigned.",
    ).then((ok) => {
      if (ok) {
        setInput(blank(view));
        onClose();
      }
    });
  };
  return (
    <Modal open={shown} title="Assign a task" onClose={onClose} wide>
      <form className="pk-form" onSubmit={submit}>
        {staff && (
          <Note>
            You can assign tasks to other support staff only. The approver you
            choose (a School Admin or teacher) must approve it first.
          </Note>
        )}
        <label>
          Task
          <input
            required
            minLength={3}
            maxLength={120}
            placeholder="e.g. Clean the art room after lunch"
            value={input.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        </label>
        <label>
          Details (optional)
          <textarea
            rows={3}
            maxLength={1000}
            value={input.details ?? ""}
            onChange={(e) => set({ details: e.target.value })}
          />
        </label>
        <div className="field-row">
          <label>
            Assign to
            <select
              required
              value={input.assignee}
              onChange={(e) => set({ assignee: e.target.value })}
            >
              <option value="">Choose a staff member</option>
              {view.staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name} · {person.designation}
                </option>
              ))}
            </select>
          </label>
          {staff && (
            <label>
              Approver
              <select
                required
                value={input.approver ?? ""}
                onChange={(e) => set({ approver: e.target.value })}
              >
                <option value="">Choose who approves</option>
                {view.approvers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name} · {person.role}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="field-row">
          <label>
            Priority
            <select
              value={input.priority}
              onChange={(e) =>
                set({ priority: e.target.value as TaskInput["priority"] })
              }
            >
              {view.priorities.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            Due on (optional)
            <input
              type="date"
              min={view.today}
              value={input.dueOn ?? ""}
              onChange={(e) => set({ dueOn: e.target.value })}
            />
          </label>
        </div>
        <div className="pk-row">
          <span className="pk-spacer" />
          <button
            type="button"
            className="button button-outline"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="button button-primary"
            disabled={busy}
          >
            <Send size={16} aria-hidden="true" />
            {staff ? "Send for approval" : "Assign task"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AssignButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="button button-primary" onClick={onClick}>
      <Plus size={16} aria-hidden="true" /> Assign a task
    </button>
  );
}

function CancelButton({
  task,
  busy,
  act,
}: {
  task: StaffTask;
  busy: boolean;
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  if (!task.canCancel) return null;
  return (
    <button
      type="button"
      className="button button-outline"
      disabled={busy}
      onClick={() => {
        if (window.confirm('Cancel "' + task.title + '"?'))
          void act(() => tasksServer.cancel(task.id), "Task cancelled.");
      }}
    >
      Cancel task
    </button>
  );
}

/* ---------- Staff: tasks given to me ---------- */

/** One of my tasks, with buttons to move it along. */
function MyTaskRow({
  task,
  busy,
  act,
}: {
  task: StaffTask;
  busy: boolean;
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  return (
    <li>
      <span>
        <strong>{task.title}</strong>
        <TaskMeta task={task} show="from" />
        <TaskText task={task} />
      </span>
      <Badges task={task} />
      <div
        className="pk-segment"
        role="group"
        aria-label={"Status of " + task.title}
      >
        {(["To do", "In progress", "Done"] as const).map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={task.status === status}
            disabled={busy}
            onClick={() =>
              task.status !== status &&
              void act(
                () => tasksServer.progress(task.id, status),
                status === "Done"
                  ? "Marked done. Well done!"
                  : "Status updated.",
              )
            }
          >
            {status}
          </button>
        ))}
      </div>
    </li>
  );
}

function MyTasks() {
  const { client, view, error } = useTasks();
  const { toast, busy, act } = useAct(client);
  const filter = useFilter();
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const list = filter.apply(view.mine);
        return (
          <div className="pk-stack">
            {toast.element}
            <SampleNote client={client} />
            <div className="pk-stats">
              <Stat
                icon={ClipboardList}
                label="To do"
                value={view.mine.filter((t) => t.status === "To do").length}
              />
              <Stat
                icon={Hourglass}
                label="In progress"
                value={
                  view.mine.filter((t) => t.status === "In progress").length
                }
              />
              <Stat
                icon={CheckCircle2}
                label="Done"
                value={view.mine.filter((t) => t.status === "Done").length}
                tone="good"
              />
            </div>
            <Card
              title="My tasks"
              icon={ListChecks}
              subtitle="Tasks given to you. Update the status as you work on them."
              actions={filter.control}
            >
              {list.length ? (
                <ul className="pk-list task-list">
                  {list.map((task) => (
                    <MyTaskRow
                      key={task.id}
                      task={task}
                      busy={busy}
                      act={act}
                    />
                  ))}
                </ul>
              ) : (
                <Empty>No tasks here right now.</Empty>
              )}
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}

/* ---------- Staff: tasks I assigned ---------- */

function AssignedTasks() {
  const { client, view, error } = useTasks();
  const { toast, busy, act } = useAct(client);
  const [assigning, setAssigning] = useState(false);
  const filter = useFilter("All");
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const list = filter.apply(view.created);
        const count = (status: TaskStatus) =>
          view.created.filter((t) => t.status === status).length;
        return (
          <div className="pk-stack">
            {toast.element}
            <SampleNote client={client} />
            <div className="pk-stats">
              <Stat
                icon={Hourglass}
                label="Awaiting approval"
                value={count("Awaiting approval")}
                tone={count("Awaiting approval") ? "warn" : undefined}
              />
              <Stat
                icon={ClipboardList}
                label="Being worked on"
                value={count("To do") + count("In progress")}
              />
              <Stat
                icon={CheckCircle2}
                label="Done"
                value={count("Done")}
                tone="good"
              />
            </div>
            <Card
              title="Tasks I assigned"
              icon={Send}
              subtitle="Tasks you gave to other staff. Each waits for your approver before it reaches them."
              actions={
                <div className="pk-row">
                  {filter.control}
                  <AssignButton onClick={() => setAssigning(true)} />
                </div>
              }
            >
              {list.length ? (
                <ul className="pk-list task-list">
                  {list.map((task) => (
                    <li key={task.id}>
                      <span>
                        <strong>{task.title}</strong>
                        <TaskMeta task={task} show="to" />
                        <TaskText task={task} />
                      </span>
                      <Badges task={task} />
                      <CancelButton task={task} busy={busy} act={act} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>
                  You haven&apos;t assigned any tasks yet. Use &quot;Assign a
                  task&quot; to give one to another staff member.
                </Empty>
              )}
            </Card>
            <AssignModal
              view={view}
              open={assigning}
              onClose={() => setAssigning(false)}
              busy={busy}
              act={act}
            />
          </div>
        );
      }}
    </Gate>
  );
}

/* ---------- Staff: the Tasks page ---------- */

/** One page, two tabs: tasks given to me, and tasks I gave to other staff. */
export function TasksPage() {
  const [tab, setTab] = useState<"mine" | "assigned">("mine");
  return (
    <div className="pk-stack">
      <div className="pk-toolbar">
        <div className="pk-segment" role="group" aria-label="Tasks">
          <button
            type="button"
            aria-pressed={tab === "mine"}
            onClick={() => setTab("mine")}
          >
            My Tasks
          </button>
          <button
            type="button"
            aria-pressed={tab === "assigned"}
            onClick={() => setTab("assigned")}
          >
            Assigned Tasks
          </button>
        </div>
      </div>
      {tab === "mine" ? <MyTasks /> : <AssignedTasks />}
    </div>
  );
}

/* ---------- School Admin / Teacher: Staff Tasks ---------- */

function Decide({
  task,
  onClose,
  busy,
  act,
}: {
  task: StaffTask | null;
  onClose: () => void;
  busy: boolean;
  act: (work: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState("");
  const decide = (approve: boolean) =>
    task &&
    void act(
      () => tasksServer.decide(task.id, approve, note || undefined),
      approve
        ? "Approved. The task is now with " + task.assignee.name + "."
        : "Declined.",
    ).then((ok) => {
      if (ok) {
        setNote("");
        onClose();
      }
    });
  return (
    <Modal open={!!task} title="Approve this task?" onClose={onClose}>
      {task && (
        <div className="pk-form">
          <p>
            <strong>{task.title}</strong>
            <br />
            <TaskMeta task={task} show="both" />
          </p>
          {task.details && <p className="pk-muted">{task.details}</p>}
          <label>
            Note (optional)
            <input
              maxLength={300}
              placeholder="e.g. Please finish before Friday"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="pk-row">
            <span className="pk-spacer" />
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={() => decide(false)}
            >
              Decline
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={busy}
              onClick={() => decide(true)}
            >
              Approve
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function StaffTasksPage() {
  const { client, view, error } = useTasks();
  const { toast, busy, act } = useAct(client);
  const [assigning, setAssigning] = useState(false);
  const [deciding, setDeciding] = useState<StaffTask | null>(null);
  const filter = useFilter();
  return (
    <Gate view={view} error={error}>
      {(view) => {
        const tasks = view.office ? view.all : view.created;
        const list = filter.apply(tasks);
        return (
          <div className="pk-stack">
            {toast.element}
            <SampleNote client={client} />
            <div className="pk-stats">
              <Stat
                icon={Hourglass}
                label="Waiting for your approval"
                value={view.approvals.length}
                tone={view.approvals.length ? "warn" : undefined}
              />
              <Stat
                icon={ClipboardList}
                label="Open tasks"
                value={tasks.filter(open).length}
                hint={tasks.filter((t) => t.overdue).length + " overdue"}
              />
              <Stat
                icon={CheckCircle2}
                label="Done"
                value={tasks.filter((t) => t.status === "Done").length}
                tone="good"
              />
            </div>
            <Card
              title="Waiting for approval"
              icon={Hourglass}
              subtitle="Tasks a staff member wants to give to another. They reach the assignee only once approved."
            >
              {view.approvals.length ? (
                <ul className="pk-list task-list">
                  {view.approvals.map((task) => (
                    <li key={task.id}>
                      <span>
                        <strong>{task.title}</strong>
                        <TaskMeta task={task} show="both" />
                        <TaskText task={task} />
                      </span>
                      <Badges task={task} />
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => setDeciding(task)}
                      >
                        Review
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Nothing waiting for your approval.</Empty>
              )}
            </Card>
            <Card
              title={view.office ? "All staff tasks" : "Tasks I assigned"}
              icon={ListChecks}
              subtitle="Give tasks to guards, caretakers, drivers and other support staff, and follow their progress."
              actions={
                <div className="pk-row">
                  {filter.control}
                  <AssignButton onClick={() => setAssigning(true)} />
                </div>
              }
            >
              {list.length ? (
                <ul className="pk-list task-list">
                  {list.map((task) => (
                    <li key={task.id}>
                      <span>
                        <strong>{task.title}</strong>
                        <TaskMeta task={task} show="both" />
                        <TaskText task={task} />
                      </span>
                      <Badges task={task} />
                      {task.canDecide && (
                        <button
                          type="button"
                          className="button button-outline"
                          onClick={() => setDeciding(task)}
                        >
                          Review
                        </button>
                      )}
                      <CancelButton task={task} busy={busy} act={act} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>No tasks here.</Empty>
              )}
            </Card>
            <AssignModal
              view={view}
              open={assigning}
              onClose={() => setAssigning(false)}
              busy={busy}
              act={act}
            />
            <Decide
              task={deciding}
              onClose={() => setDeciding(null)}
              busy={busy}
              act={act}
            />
          </div>
        );
      }}
    </Gate>
  );
}

/* ---------- Staff dashboard ---------- */

/** The staff dashboard's "My tasks" card: open tasks first. */
export function MyTasksCard() {
  const { view, error } = useTasks();
  const tasks = (view?.mine ?? []).filter(open).slice(0, 5);
  return (
    <Card title="My tasks" icon={ClipboardList}>
      {error ? (
        <Empty>{error}</Empty>
      ) : tasks.length ? (
        <ul className="pk-list task-list">
          {tasks.map((task) => (
            <li key={task.id}>
              <span>
                <strong>{task.title}</strong>
                <TaskMeta task={task} show="from" />
              </span>
              <Badges task={task} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty>
          No tasks to do right now. Tasks from teachers and the school office
          appear here.
        </Empty>
      )}
    </Card>
  );
}

/** How many of my tasks are still to do or in progress. */
export function useOpenTaskCount() {
  const { view } = useTasks();
  return view ? view.mine.filter(open).length : 0;
}
