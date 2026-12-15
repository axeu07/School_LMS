import type { DemoRole } from "@/types/demo";
import {
  taskPriorities,
  workStatuses,
  type StaffTask,
  type TaskPerson,
  type TasksView,
} from "@/services/server-tasks";

/**
 * Sample staff tasks for the browser demo (demo schools keep no task
 * records). Client schools read theirs from the server (server-tasks.ts).
 */
const pad = (value: number) => String(value).padStart(2, "0");
const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate())
  );
};

const admin: TaskPerson = { id: "demo-admin", name: "Anita Sharma" };
const teacher: TaskPerson = { id: "demo-teacher", name: "Neha Rawat" };
const ramesh: TaskPerson = { id: "demo-staff-1", name: "Ramesh Kumar" };
const sunita: TaskPerson = { id: "demo-staff-2", name: "Sunita Devi" };
const mohan: TaskPerson = { id: "demo-staff-3", name: "Mohan Singh" };
const prakash: TaskPerson = { id: "demo-staff-5", name: "Prakash Negi" };

function task(
  id: number,
  fields: Pick<StaffTask, "title" | "status" | "assignee" | "createdBy"> &
    Partial<StaffTask>,
): StaffTask {
  return {
    id: "demo-task-" + id,
    details: "",
    priority: "Normal",
    dueOn: "",
    overdue: false,
    approver: null,
    decisionNote: "",
    progressNote: "",
    createdAt: day(-id) + "T09:00:00.000Z",
    decidedAt: "",
    completedAt: fields.status === "Done" ? day(-1) + "T12:00:00.000Z" : "",
    mine: false,
    ownRequest: false,
    canDecide: false,
    canCancel: false,
    ...fields,
  };
}

const tasks = [
  task(1, {
    title: "Check the CCTV cameras at the main gate",
    details: "Two cameras showed no picture this morning.",
    priority: "High",
    dueOn: day(0),
    status: "To do",
    assignee: ramesh,
    createdBy: admin,
  }),
  task(2, {
    title: "Lock the science lab after school",
    status: "In progress",
    progressNote: "Waiting for the last class to finish.",
    assignee: ramesh,
    createdBy: teacher,
    dueOn: day(0),
  }),
  task(3, {
    title: "Escort the Class 2 bus at 2 pm",
    status: "Done",
    assignee: ramesh,
    createdBy: admin,
  }),
  task(4, {
    title: "Clean the art room after the paint activity",
    status: "Awaiting approval",
    assignee: sunita,
    createdBy: ramesh,
    approver: teacher,
    dueOn: day(1),
  }),
  task(5, {
    title: "Fix the broken swing in the playground",
    priority: "High",
    status: "To do",
    assignee: prakash,
    createdBy: ramesh,
    approver: admin,
    decisionNote: "Approved. Please finish before Friday.",
    dueOn: day(3),
  }),
  task(6, {
    title: "Fill the van with diesel before the trip",
    status: "In progress",
    assignee: mohan,
    createdBy: admin,
    dueOn: day(1),
  }),
];

export function sampleTasksView(role: DemoRole): TasksView {
  const staff = role === "staff";
  const me = staff ? ramesh.id : role === "teacher" ? teacher.id : admin.id;
  const office = role === "school-admin";
  const shaped = tasks.map((item) => ({
    ...item,
    mine: item.assignee.id === me,
    ownRequest: item.createdBy.id === me,
    canDecide:
      !staff &&
      item.status === "Awaiting approval" &&
      (office || item.approver?.id === me),
    canCancel:
      !["Done", "Declined", "Cancelled"].includes(item.status) &&
      (office || item.createdBy.id === me),
  }));
  return {
    scope: staff ? "staff" : "assigner",
    office,
    today: day(0),
    me,
    priorities: taskPriorities,
    workStatuses,
    mine: staff
      ? shaped.filter(
          (item) =>
            item.mine &&
            (workStatuses as readonly string[]).includes(item.status),
        )
      : [],
    created: shaped.filter((item) => item.ownRequest),
    approvals: staff ? [] : shaped.filter((item) => item.canDecide),
    all: office ? shaped : [],
    staff: [ramesh, sunita, mohan, prakash]
      .filter((person) => person.id !== (staff ? me : ""))
      .map((person) => ({
        ...person,
        designation:
          {
            "demo-staff-1": "Security guard",
            "demo-staff-2": "Caretaker",
            "demo-staff-3": "Driver",
          }[person.id] ?? "Gardener",
      })),
    approvers: staff
      ? [
          { ...admin, role: "School Admin" },
          { ...teacher, role: "Teacher" },
        ]
      : [],
  };
}
