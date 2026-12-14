import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuditService } from "../../common/audit.service";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { schoolClock } from "../attendance/leave.service";

export const taskPriorities = ["Low", "Normal", "High"] as const;
export type TaskPriority = (typeof taskPriorities)[number];
/** The statuses the assignee moves a task between. */
export const workStatuses = ["To do", "In progress", "Done"] as const;
export type WorkStatus = (typeof workStatuses)[number];
export type TaskStatus =
  | WorkStatus
  | "Awaiting approval"
  | "Declined"
  | "Cancelled";

export type TaskInput = {
  title: string;
  details?: string;
  priority?: TaskPriority;
  dueOn?: string;
  assignee: string;
  approver?: string;
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const approverBases = ["school-admin", "teacher"];
const closed: TaskStatus[] = ["Done", "Declined", "Cancelled"];

function rule(valid: unknown, message: string): asserts valid {
  if (!valid) throw new BadRequestException(message);
}
const isoDate = (value: Date | null | undefined) =>
  value ? value.toISOString().slice(0, 10) : "";

/**
 * Tasks for support staff.
 *
 * - School Admins and teachers (staff.read) assign a task to any active
 *   staff member; it is "To do" straight away.
 * - A staff member (staff.self) may assign a task to another staff member
 *   only (never a teacher or admin). They choose an approver, a School Admin
 *   or teacher; the task is "Awaiting approval" and the assignee sees it only
 *   once approved. The approver (or any School Admin) approves or declines.
 * - The assignee moves it between To do, In progress and Done.
 * - Whoever created it (or a School Admin) can cancel it while it is open.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async school(auth: AuthContext) {
    const school = await this.prisma.db.school.findUniqueOrThrow({
      where: { id: auth.schoolId! },
      select: { id: true, isDemo: true, timeZone: true },
    });
    if (school.isDemo)
      throw new ConflictException(
        "Demo schools keep their records in the browser demo.",
      );
    return school;
  }

  /** What this profile may do with tasks. */
  private who(auth: AuthContext) {
    const has = (code: string) => auth.permissions.has(code);
    const staff = auth.role === "staff" && has("staff.self");
    const assigner =
      !staff && approverBases.includes(auth.role) && has("staff.read");
    const office = assigner && has("staff.manage");
    if ((!staff && !assigner) || !auth.membershipId)
      throw new ForbiddenException("You don't have access to this.");
    return { staff, assigner, office, me: auth.membershipId };
  }

  private writable(auth: AuthContext) {
    if (auth.support)
      throw new ForbiddenException("Support sessions can't change tasks.");
    return this.who(auth);
  }

  /** Active staff members, for choosing who does a task. */
  private async staffList(auth: AuthContext) {
    const rows = await this.prisma.forRequest(auth).membershipRole.findMany({
      where: { isActive: true, role: { code: "staff" } },
      select: {
        membership: {
          select: {
            id: true,
            user: { select: { displayName: true } },
            staffProfile: { select: { designation: true } },
          },
        },
      },
    });
    return rows
      .map(({ membership }) => ({
        id: membership.id,
        name: membership.user.displayName,
        designation: membership.staffProfile?.designation ?? "Staff",
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Active School Admins and teachers, who can approve a staff request. */
  private async approverList(auth: AuthContext) {
    const rows = await this.prisma.forRequest(auth).membershipRole.findMany({
      where: {
        isActive: true,
        role: { isActive: true, baseRole: { in: approverBases } },
      },
      select: {
        role: { select: { name: true } },
        membership: {
          select: { id: true, user: { select: { displayName: true } } },
        },
      },
    });
    const seen = new Map<string, { id: string; name: string; role: string }>();
    for (const { role, membership } of rows)
      if (!seen.has(membership.id))
        seen.set(membership.id, {
          id: membership.id,
          name: membership.user.displayName,
          role: role.name,
        });
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async view(auth: AuthContext) {
    const school = await this.school(auth);
    const { staff, office, me } = this.who(auth);
    const { date: today } = schoolClock(school.timeZone);
    const scoped = this.prisma.forRequest(auth);
    const newest = [{ createdAt: "desc" as const }];

    const [mine, created, approvals, all, staffMembers, approvers] =
      await Promise.all([
        staff
          ? scoped.staffTask.findMany({
              where: {
                assigneeMembershipId: me,
                status: { in: [...workStatuses] },
              },
              orderBy: newest,
              take: 200,
            })
          : [],
        scoped.staffTask.findMany({
          where: { createdByMembershipId: me },
          orderBy: newest,
          take: 200,
        }),
        staff
          ? []
          : scoped.staffTask.findMany({
              where: {
                status: "Awaiting approval",
                ...(office ? {} : { approverMembershipId: me }),
              },
              orderBy: [{ createdAt: "asc" }],
              take: 200,
            }),
        office
          ? scoped.staffTask.findMany({ orderBy: newest, take: 300 })
          : [],
        this.staffList(auth),
        staff ? this.approverList(auth) : [],
      ]);

    // Names for everyone the tasks mention, in one query.
    const names = new Map<string, string>();
    for (const person of [...staffMembers, ...approvers])
      names.set(person.id, person.name);
    const rows = [...mine, ...created, ...approvals, ...all];
    const missing = new Set<string>();
    for (const row of rows)
      for (const id of [
        row.assigneeMembershipId,
        row.createdByMembershipId,
        row.approverMembershipId,
      ])
        if (id && !names.has(id)) missing.add(id);
    if (missing.size) {
      const people = await scoped.schoolMembership.findMany({
        where: { id: { in: [...missing] } },
        select: { id: true, user: { select: { displayName: true } } },
      });
      for (const person of people)
        names.set(person.id, person.user.displayName);
    }
    const person = (id: string | null) =>
      id ? { id, name: names.get(id) ?? "Former member" } : null;
    const task = (row: (typeof rows)[number]) => {
      const status = row.status as TaskStatus;
      const dueOn = isoDate(row.dueOn);
      return {
        id: row.id,
        title: row.title,
        details: row.details,
        priority: row.priority as TaskPriority,
        dueOn,
        overdue: !!dueOn && dueOn < today && !closed.includes(status),
        status,
        assignee: person(row.assigneeMembershipId)!,
        createdBy: person(row.createdByMembershipId)!,
        approver: person(row.approverMembershipId),
        decisionNote: row.decisionNote,
        progressNote: row.progressNote,
        createdAt: row.createdAt.toISOString(),
        decidedAt: row.decidedAt?.toISOString() ?? "",
        completedAt: row.completedAt?.toISOString() ?? "",
        mine: row.assigneeMembershipId === me,
        ownRequest: row.createdByMembershipId === me,
        canDecide:
          status === "Awaiting approval" &&
          !staff &&
          (office || row.approverMembershipId === me),
        canCancel:
          !closed.includes(status) &&
          (row.createdByMembershipId === me || office),
      };
    };

    return {
      scope: staff ? ("staff" as const) : ("assigner" as const),
      office,
      today,
      me,
      priorities: taskPriorities,
      workStatuses,
      mine: mine.map(task),
      created: created.map(task),
      approvals: approvals.map(task),
      all: all.map(task),
      // A staff member assigns only to other staff.
      staff: staff
        ? staffMembers.filter((item) => item.id !== me)
        : staffMembers,
      approvers,
    };
  }

  async create(auth: AuthContext, input: TaskInput, meta: RequestMeta) {
    const { staff, me } = this.writable(auth);
    const school = await this.school(auth);
    const { date: today } = schoolClock(school.timeZone);
    const title = input.title.trim();
    rule(title.length >= 3, "Give the task a short title.");
    const priority = input.priority ?? "Normal";
    rule(taskPriorities.includes(priority), "Choose Low, Normal or High.");
    if (input.dueOn) {
      rule(datePattern.test(input.dueOn), "Choose a due date.");
      rule(input.dueOn >= today, "The due date can't be in the past.");
    }
    rule(uuid.test(input.assignee), "Choose who does this task.");
    const staffMembers = await this.staffList(auth);
    rule(
      staffMembers.some((item) => item.id === input.assignee),
      "Tasks can be assigned to active support staff only.",
    );
    let approver: string | null = null;
    if (staff) {
      rule(input.assignee !== me, "Choose another member of staff.");
      rule(
        input.approver && uuid.test(input.approver),
        "Choose a School Admin or teacher to approve this task.",
      );
      const approvers = await this.approverList(auth);
      rule(
        approvers.some((item) => item.id === input.approver),
        "The approver must be a School Admin or teacher.",
      );
      approver = input.approver;
    }
    const created = await this.prisma.forRequest(auth).staffTask.create({
      data: {
        schoolId: school.id,
        title: title.slice(0, 120),
        details: (input.details ?? "").trim().slice(0, 1000),
        priority,
        dueOn: input.dueOn ? new Date(input.dueOn + "T00:00:00Z") : null,
        status: staff ? "Awaiting approval" : "To do",
        assigneeMembershipId: input.assignee,
        createdByMembershipId: me,
        approverMembershipId: approver,
      },
      select: { id: true },
    });
    await this.audit.record({
      action: staff ? "task.requested" : "task.assigned",
      ...auditActor(auth, meta),
      detail: { task: created.id, assignee: input.assignee, approver },
    });
    return this.view(auth);
  }

  private async find(auth: AuthContext, id: string) {
    if (!uuid.test(id)) throw new NotFoundException("Task not found.");
    const task = await this.prisma.forRequest(auth).staffTask.findFirst({
      where: { id },
    });
    if (!task) throw new NotFoundException("Task not found.");
    return task;
  }

  /** The assignee moves their task between To do, In progress and Done. */
  async progress(
    auth: AuthContext,
    id: string,
    input: { status: WorkStatus; note?: string },
    meta: RequestMeta,
  ) {
    const { me } = this.writable(auth);
    const task = await this.find(auth, id);
    if (task.assigneeMembershipId !== me)
      throw new ForbiddenException("Only the person doing it can update it.");
    rule(
      (workStatuses as readonly string[]).includes(task.status),
      "This task is not open.",
    );
    rule(workStatuses.includes(input.status), "Choose a status.");
    await this.prisma.forRequest(auth).staffTask.update({
      where: { id },
      data: {
        status: input.status,
        progressNote: (input.note ?? task.progressNote).trim().slice(0, 300),
        completedAt:
          input.status === "Done" ? (task.completedAt ?? new Date()) : null,
      },
    });
    await this.audit.record({
      action: "task.updated",
      ...auditActor(auth, meta),
      detail: { task: id, status: input.status },
    });
    return this.view(auth);
  }

  /** The approver (or a School Admin) approves or declines a staff request. */
  async decide(
    auth: AuthContext,
    id: string,
    input: { approve: boolean; note?: string },
    meta: RequestMeta,
  ) {
    const { staff, office, me } = this.writable(auth);
    if (staff) throw new ForbiddenException("Staff can't approve tasks.");
    const task = await this.find(auth, id);
    if (!office && task.approverMembershipId !== me)
      throw new ForbiddenException("This task waits for someone else.");
    rule(task.status === "Awaiting approval", "This task is already decided.");
    await this.prisma.forRequest(auth).staffTask.update({
      where: { id },
      data: {
        status: input.approve ? "To do" : "Declined",
        decidedAt: new Date(),
        decisionNote: (input.note ?? "").trim().slice(0, 300),
      },
    });
    await this.audit.record({
      action: input.approve ? "task.approved" : "task.declined",
      ...auditActor(auth, meta),
      detail: { task: id },
    });
    return this.view(auth);
  }

  /** Whoever created it, or a School Admin, cancels an open task. */
  async cancel(auth: AuthContext, id: string, meta: RequestMeta) {
    const { office, me } = this.writable(auth);
    const task = await this.find(auth, id);
    if (!office && task.createdByMembershipId !== me)
      throw new ForbiddenException("Only whoever assigned it can cancel it.");
    rule(
      !closed.includes(task.status as TaskStatus),
      "This task is already closed.",
    );
    await this.prisma.forRequest(auth).staffTask.update({
      where: { id },
      data: { status: "Cancelled" },
    });
    await this.audit.record({
      action: "task.cancelled",
      ...auditActor(auth, meta),
      detail: { task: id },
    });
    return this.view(auth);
  }
}
