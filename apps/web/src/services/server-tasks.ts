"use client";

import { createServerStore } from "./care/server-store";

/**
 * Tasks for support staff in a client school, from the server
 * (apps/api/src/modules/staff/tasks.service.ts). School Admins and teachers
 * assign tasks; a staff member may assign one to other staff, and it waits
 * for the approver they chose. Every command returns the caller's view.
 */
export const taskPriorities = ["Low", "Normal", "High"] as const;
export type TaskPriority = (typeof taskPriorities)[number];
export const workStatuses = ["To do", "In progress", "Done"] as const;
export type WorkStatus = (typeof workStatuses)[number];
export type TaskStatus =
  WorkStatus | "Awaiting approval" | "Declined" | "Cancelled";

export type TaskPerson = { id: string; name: string };

export type StaffTask = {
  id: string;
  title: string;
  details: string;
  priority: TaskPriority;
  dueOn: string;
  overdue: boolean;
  status: TaskStatus;
  assignee: TaskPerson;
  createdBy: TaskPerson;
  approver: TaskPerson | null;
  decisionNote: string;
  progressNote: string;
  createdAt: string;
  decidedAt: string;
  completedAt: string;
  mine: boolean;
  ownRequest: boolean;
  canDecide: boolean;
  canCancel: boolean;
};

export type TasksView = {
  scope: "staff" | "assigner";
  /** A School Admin: sees every task and can decide any request. */
  office: boolean;
  today: string;
  me: string;
  priorities: readonly TaskPriority[];
  workStatuses: readonly WorkStatus[];
  /** Approved tasks given to this staff member. */
  mine: StaffTask[];
  /** Tasks this person assigned. */
  created: StaffTask[];
  /** Staff requests waiting for this person to approve. */
  approvals: StaffTask[];
  /** Every task (School Admins only). */
  all: StaffTask[];
  /** Who a task can go to: active support staff (never teachers or admins). */
  staff: { id: string; name: string; designation: string }[];
  /** Who can approve a staff member's task: School Admins and teachers. */
  approvers: { id: string; name: string; role: string }[];
};

export type TaskInput = {
  title: string;
  details?: string;
  priority?: TaskPriority;
  dueOn?: string;
  assignee: string;
  approver?: string;
};

const store = createServerStore<TasksView>("/school/tasks");

export const useServerTasks = store.useView;

export const tasksServer = {
  create: (input: TaskInput) => store.run("", "POST", input),
  progress: (id: string, status: WorkStatus, note?: string) =>
    store.run(
      "/" + id + "/status",
      "POST",
      { status, note },
      undefined,
      (view) => ({
        ...view,
        mine: view.mine.map((task) =>
          task.id === id
            ? { ...task, status, progressNote: note ?? task.progressNote }
            : task,
        ),
      }),
    ),
  decide: (id: string, approve: boolean, note?: string) =>
    store.run("/" + id + "/decision", "POST", { approve, note }),
  cancel: (id: string) => store.run("/" + id + "/cancel", "POST"),
};
