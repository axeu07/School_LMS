import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AuditService } from "../../common/audit.service";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import { AcademicsService } from "../academics/academics.service";
import { AccountsService } from "../academics/accounts.service";
import { schoolClock } from "../attendance/leave.service";
import { VendorLive, type ChatMessage } from "./vendor-live";
import {
  closedStatuses,
  nextStatuses,
  openStatuses,
  orderNumber,
  orderStatuses,
  type OrderStatus,
} from "./vendor-rules";

/** Suggested supplies; the school may type any other. */
export const vendorCategories = [
  "Books",
  "Uniforms",
  "Stationery",
  "Furniture",
  "Sports equipment",
  "Lab equipment",
  "Computers & IT",
  "Toys & learning aids",
  "Food & canteen",
  "Cleaning supplies",
  "Printing",
  "Transport & repairs",
];

export type VendorInput = {
  id?: string;
  company: string;
  category: string;
  name: string;
  email: string;
  phone?: string;
  address?: string;
  gstin?: string;
  active: boolean;
};
export type OrderInput = {
  vendor: string;
  title: string;
  category?: string;
  forClass?: string;
  notes?: string;
  expectedOn?: string;
  items: {
    name: string;
    quantity: number;
    unit?: string;
    unitPrice?: number;
  }[];
};

type Account = "active" | "invited" | "confirming" | "not-invited";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const gstinPattern = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxTotal = 2_000_000_000;
const pageSize = 50;
const denied = "You don't have access to this.";

function rule(valid: unknown, message: string): asserts valid {
  if (!valid) throw new BadRequestException(message);
}
const iso = (value: Date | null | undefined) => value?.toISOString() ?? "";
const isoDate = (value: Date | null | undefined) => iso(value).slice(0, 10);
/** A real calendar date: 2026-02-31 is refused. */
const asDate = (value: string) => {
  const date = new Date(value + "T00:00:00Z");
  return datePattern.test(value) &&
    !Number.isNaN(date.getTime()) &&
    isoDate(date) === value
    ? date
    : null;
};

const orderRow = {
  id: true,
  number: true,
  vendorMembershipId: true,
  title: true,
  category: true,
  forClass: true,
  expectedOn: true,
  status: true,
  statusAt: true,
  total: true,
  unseenBySchool: true,
  unseenByVendor: true,
  createdAt: true,
  vendor: { select: { company: true } },
} as const;
type OrderRow = {
  id: string;
  number: number;
  vendorMembershipId: string;
  title: string;
  category: string;
  forClass: string;
  expectedOn: Date | null;
  status: string;
  statusAt: Date;
  total: number;
  unseenBySchool: boolean;
  unseenByVendor: boolean;
  createdAt: Date;
  vendor: { company: string };
};

const messageRow = {
  id: true,
  seq: true,
  vendorMembershipId: true,
  fromVendor: true,
  body: true,
  createdAt: true,
  readAt: true,
  sender: { select: { user: { select: { displayName: true } } } },
  order: { select: { id: true, number: true, title: true } },
} as const;
type MessageRow = {
  id: string;
  seq: number;
  vendorMembershipId: string;
  fromVendor: boolean;
  body: string;
  createdAt: Date;
  readAt: Date | null;
  sender: { user: { displayName: string } };
  order: { id: string; number: number; title: string } | null;
};
const asMessage = (row: MessageRow): ChatMessage => ({
  id: row.id,
  seq: row.seq,
  vendor: row.vendorMembershipId,
  fromVendor: row.fromVendor,
  sender: row.sender.user.displayName,
  body: row.body,
  order: row.order
    ? {
        id: row.order.id,
        number: orderNumber(row.order.number),
        title: row.order.title,
      }
    : null,
  createdAt: iso(row.createdAt),
  readAt: iso(row.readAt),
});

/**
 * Vendors (books, uniforms, stationery…): a built-in "vendor" role for the
 * companies a client school buys from (records on the server).
 *
 * - The office (vendors.manage) adds vendors; each gets an email invite like
 *   support staff (AcademicsService.person + AccountsService). Switching a
 *   vendor off ends its sign-in and keeps its records.
 * - The office places orders; both sides move the status by the rules in
 *   vendor-rules.ts, and every change is kept as a VendorOrderEvent.
 * - The office and each vendor share one conversation. Every School Admin
 *   answers for the school.
 * - A vendor is an outside party: it reads its own orders and conversation
 *   and nothing else of the school (see vendorRoute in auth/guards.ts).
 * - Each change is announced to the open pages of both sides (VendorLive).
 * - Support sessions read orders, never conversations, and change nothing.
 */
@Injectable()
export class VendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly academics: AcademicsService,
    private readonly accounts: AccountsService,
    private readonly live: VendorLive,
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

  /** Which side of the desk this profile is on. */
  private side(auth: AuthContext) {
    if (auth.role === "vendor") {
      if (auth.permissions.has("vendors.self") && auth.membershipId)
        return { vendor: auth.membershipId };
    } else if (auth.permissions.has("vendors.manage")) return { vendor: null };
    throw new ForbiddenException(denied);
  }

  /** The side, for a change. Support sessions only look. */
  private writer(auth: AuthContext) {
    if (auth.support || !auth.membershipId)
      throw new ForbiddenException(
        "Support sessions can't change vendor records.",
      );
    return { ...this.side(auth), me: auth.membershipId };
  }

  /** The vendor whose conversation is asked for; a vendor has only its own. */
  private thread(auth: AuthContext, vendor: string) {
    const side = this.side(auth);
    if (auth.support)
      throw new ForbiddenException(
        "Support sessions can't read vendor conversations.",
      );
    if (!uuid.test(vendor) || (side.vendor && side.vendor !== vendor))
      throw new NotFoundException("Unknown vendor.");
    return side;
  }

  private order(row: OrderRow, side: "school" | "vendor", today: string) {
    const status = row.status as OrderStatus;
    const expectedOn = isoDate(row.expectedOn);
    return {
      id: row.id,
      number: orderNumber(row.number),
      vendor: row.vendorMembershipId,
      company: row.vendor.company,
      title: row.title,
      category: row.category,
      forClass: row.forClass,
      expectedOn,
      late:
        !!expectedOn &&
        expectedOn < today &&
        status !== "Delivered" &&
        !closedStatuses.includes(status),
      status,
      statusAt: iso(row.statusAt),
      closed: closedStatuses.includes(status),
      total: row.total,
      /** The other side changed it since this side last opened it. */
      unseen: side === "school" ? row.unseenBySchool : row.unseenByVendor,
      createdAt: iso(row.createdAt),
    };
  }

  // ---------- Reading ----------

  /** The vendors (office) or the own details (vendor), and the orders. */
  async view(auth: AuthContext) {
    const { vendor } = this.side(auth);
    const school = await this.school(auth);
    const { date: today } = schoolClock(school.timeZone);
    const scoped = this.prisma.forRequest(auth);
    const own = vendor ? { vendorMembershipId: vendor } : {};
    const newest = { createdAt: "desc" as const };
    const [profiles, openOrders, closedOrders, openCounts] = await Promise.all([
      scoped.vendorProfile.findMany({
        where: vendor ? { membershipId: vendor } : {},
        include: {
          member: {
            select: {
              user: {
                select: {
                  displayName: true,
                  email: true,
                  phone: true,
                  passwordHash: true,
                },
              },
              roles: {
                where: { role: { code: "vendor" } },
                select: {
                  isActive: true,
                  invitedAt: true,
                  confirmationRequestedAt: true,
                },
              },
            },
          },
        },
      }),
      scoped.vendorOrder.findMany({
        where: { ...own, status: { in: openStatuses } },
        orderBy: newest,
        take: 300,
        select: orderRow,
      }),
      scoped.vendorOrder.findMany({
        where: { ...own, status: { in: closedStatuses } },
        orderBy: newest,
        take: 100,
        select: orderRow,
      }),
      scoped.vendorOrder.groupBy({
        by: ["vendorMembershipId"],
        where: { ...own, status: { in: openStatuses } },
        _count: { _all: true },
      }),
    ]);
    const openOf = new Map(
      openCounts.map((row) => [row.vendorMembershipId, row._count._all]),
    );
    const side = vendor ? ("vendor" as const) : ("school" as const);
    const vendors = profiles
      .map((profile) => {
        const { user, roles } = profile.member;
        const role = roles[0];
        const account: Account = role?.confirmationRequestedAt
          ? "confirming"
          : user.passwordHash
            ? "active"
            : role?.invitedAt
              ? "invited"
              : "not-invited";
        return {
          id: profile.membershipId,
          company: profile.company,
          category: profile.category,
          name: user.displayName,
          email: user.email ?? "",
          phone: user.phone ?? "",
          address: profile.address,
          gstin: profile.gstin,
          active: role?.isActive ?? false,
          account,
          openOrders: openOf.get(profile.membershipId) ?? 0,
          unread: vendor ? profile.unreadByVendor : profile.unreadBySchool,
          // A support session sees that a conversation exists, not its text.
          lastMessage: auth.support ? "" : profile.lastMessageText,
          lastMessageMine: profile.lastMessageFromVendor === !!vendor,
          lastMessageAt: iso(profile.lastMessageAt),
        };
      })
      .sort((a, b) => a.company.localeCompare(b.company));
    return {
      side,
      canManage: !vendor && !auth.support,
      canMessage: !auth.support,
      today,
      categories: vendorCategories,
      statuses: orderStatuses,
      vendors: vendor ? [] : vendors,
      me: vendor ? (vendors[0] ?? null) : null,
      orders: [...openOrders, ...closedOrders].map((row) =>
        this.order(row, side, today),
      ),
    };
  }

  /**
   * What waits for this side: unread messages and orders the other side
   * changed. Read on every page of both workspaces, so it stays two small
   * indexed reads.
   */
  async alerts(auth: AuthContext) {
    const { vendor } = this.side(auth);
    const scoped = this.prisma.forRequest(auth);
    const [threads, orders] = await Promise.all([
      auth.support
        ? []
        : scoped.vendorProfile.findMany({
            where: vendor
              ? { membershipId: vendor, unreadByVendor: { gt: 0 } }
              : { unreadBySchool: { gt: 0 } },
            orderBy: { lastMessageAt: "desc" },
            take: 50,
          }),
      scoped.vendorOrder.findMany({
        where: vendor
          ? { vendorMembershipId: vendor, unseenByVendor: true }
          : { unseenBySchool: true },
        orderBy: { statusAt: "desc" },
        take: 50,
        select: {
          id: true,
          number: true,
          title: true,
          status: true,
          statusAt: true,
          vendor: { select: { company: true } },
        },
      }),
    ]);
    return {
      messages: threads.map((row) => ({
        vendor: row.membershipId,
        company: row.company,
        unread: vendor ? row.unreadByVendor : row.unreadBySchool,
        text: row.lastMessageText,
        at: iso(row.lastMessageAt),
      })),
      orders: orders.map((row) => ({
        id: row.id,
        number: orderNumber(row.number),
        title: row.title,
        company: row.vendor.company,
        status: row.status as OrderStatus,
        at: iso(row.statusAt),
      })),
    };
  }

  /** One order with its items and history. */
  async detail(auth: AuthContext, id: string) {
    const { vendor } = this.side(auth);
    const school = await this.school(auth);
    rule(uuid.test(id), "Unknown order.");
    const { date: today } = schoolClock(school.timeZone);
    const row = await this.prisma.forRequest(auth).vendorOrder.findFirst({
      where: { id, ...(vendor ? { vendorMembershipId: vendor } : {}) },
      select: {
        ...orderRow,
        notes: true,
        createdBy: { select: { user: { select: { displayName: true } } } },
        items: {
          orderBy: { position: "asc" },
          select: {
            id: true,
            name: true,
            quantity: true,
            unit: true,
            unitPrice: true,
          },
        },
        events: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            status: true,
            note: true,
            byVendor: true,
            createdAt: true,
            author: { select: { user: { select: { displayName: true } } } },
          },
        },
      },
    });
    if (!row) throw new NotFoundException("Unknown order.");
    const side = vendor ? "vendor" : "school";
    return {
      ...this.order(row, side, today),
      notes: row.notes,
      createdBy: row.createdBy.user.displayName,
      items: row.items,
      events: row.events.map((event) => ({
        id: event.id,
        status: event.status as OrderStatus,
        note: event.note,
        byVendor: event.byVendor,
        by: event.author.user.displayName,
        at: iso(event.createdAt),
      })),
      /** The statuses this side may move it to now. */
      next: auth.support ? [] : nextStatuses(row.status as OrderStatus, side),
    };
  }

  // ---------- Vendors ----------

  /** Adds a vendor, or edits one when `id` is given. */
  async save(auth: AuthContext, input: VendorInput, meta: RequestMeta) {
    const { vendor } = this.writer(auth);
    if (vendor) throw new ForbiddenException(denied);
    const school = await this.school(auth);
    const company = input.company.trim();
    const category = input.category.trim();
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    const phone = (input.phone ?? "").replace(/[^\d+]/g, "");
    const gstin = (input.gstin ?? "").trim().toUpperCase();
    rule(company.length >= 2, "Enter the company's name.");
    rule(category.length >= 2, "Choose or type what they supply, e.g. Books.");
    rule(name.length >= 2, "Enter the contact person's name.");
    rule(
      emailPattern.test(email),
      "Enter the contact's email. They sign in with it.",
    );
    rule(
      !phone || /^\+?\d{10,15}$/.test(phone),
      "Enter a valid mobile number.",
    );
    rule(!gstin || gstinPattern.test(gstin), "Enter a valid 15-character GSTIN.");
    if (input.id) rule(uuid.test(input.id), "Unknown vendor.");

    const saved = await this.prisma
      .forRequest(auth)
      .$transaction(async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${school.id}, 0))`;
        if (
          input.id &&
          !(await scoped.vendorProfile.findFirst({
            where: { membershipId: input.id },
            select: { id: true },
          }))
        )
          throw new NotFoundException("Unknown vendor.");
        const person = await this.academics.person(
          scoped,
          school.id,
          "vendor",
          input.id ?? randomUUID(),
          { name, email, phone: phone || undefined, isActive: input.active },
          new Map(),
        );
        // The email may belong to someone already in the school. One sign-in
        // is one company, so adding never overwrites another vendor.
        if (!input.id)
          rule(
            !(await scoped.vendorProfile.findFirst({
              where: { membershipId: person.id },
              select: { id: true },
            })),
            "A vendor with this email is already on your list.",
          );
        const fields = {
          company,
          category,
          address: (input.address ?? "").trim(),
          gstin,
        };
        await scoped.vendorProfile.upsert({
          where: {
            schoolId_membershipId: {
              schoolId: school.id,
              membershipId: person.id,
            },
          },
          create: { schoolId: school.id, membershipId: person.id, ...fields },
          update: fields,
        });
        return person;
      });
    if (saved.opened)
      await this.accounts.welcome(
        auth,
        [{ membershipId: saved.id, kind: "staff" }],
        meta,
      );
    await this.audit.record({
      action: input.id ? "vendor.updated" : "vendor.added",
      ...auditActor(auth, meta),
      detail: { vendor: saved.id, company, active: input.active },
    });
    if (!input.active) this.live.close(school.id, saved.id);
    this.live.send(school.id, saved.id, { type: "vendor" });
    return this.view(auth);
  }

  // ---------- Orders ----------

  /** The office places an order with one vendor. */
  async place(auth: AuthContext, input: OrderInput, meta: RequestMeta) {
    const { vendor: own, me } = this.writer(auth);
    if (own) throw new ForbiddenException(denied);
    const school = await this.school(auth);
    const { date: today } = schoolClock(school.timeZone);
    const title = input.title.trim();
    rule(title.length >= 3, "Say what the order is for, e.g. Books for Class 1.");
    rule(uuid.test(input.vendor), "Choose a vendor.");
    const expectedOn = input.expectedOn ? asDate(input.expectedOn) : null;
    if (input.expectedOn) {
      rule(expectedOn, "Choose a valid delivery date.");
      rule(
        input.expectedOn >= today,
        "The expected delivery date can't be in the past.",
      );
    }
    rule(input.items.length > 0, "Add at least one item.");
    const items = input.items.map((item, position) => {
      const name = item.name.trim();
      const unitPrice = item.unitPrice ?? 0;
      rule(name.length >= 2, "Every item needs a name.");
      rule(
        item.quantity >= 1 && item.quantity <= 1_000_000,
        "Enter a quantity of 1 or more for " + name + ".",
      );
      rule(
        unitPrice >= 0 && unitPrice <= 10_000_000,
        "Enter prices in whole rupees.",
      );
      return {
        schoolId: school.id,
        position,
        name,
        quantity: item.quantity,
        unit: (item.unit ?? "").trim(),
        unitPrice,
      };
    });
    const total = items.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice,
      0,
    );
    rule(total <= maxTotal, "This order's total is too large.");

    const order = await this.prisma
      .forRequest(auth)
      .$transaction(async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await scoped.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${school.id}, 0))`;
        await this.activeVendor(scoped, input.vendor);
        const last = await scoped.vendorOrder.findFirst({
          orderBy: { number: "desc" },
          select: { number: true },
        });
        const created = await scoped.vendorOrder.create({
          data: {
            schoolId: school.id,
            number: (last?.number ?? 0) + 1,
            vendorMembershipId: input.vendor,
            title,
            category: (input.category ?? "").trim(),
            forClass: (input.forClass ?? "").trim(),
            notes: (input.notes ?? "").trim(),
            expectedOn,
            total,
            createdByMembershipId: me,
          },
          select: { id: true, number: true },
        });
        await scoped.vendorOrderItem.createMany({
          data: items.map((item) => ({ ...item, orderId: created.id })),
        });
        await scoped.vendorOrderEvent.create({
          data: {
            schoolId: school.id,
            orderId: created.id,
            status: "Placed",
            byVendor: false,
            authorMembershipId: me,
          },
        });
        return created;
      });
    await this.audit.record({
      action: "vendor.order.placed",
      ...auditActor(auth, meta),
      detail: {
        order: order.id,
        number: orderNumber(order.number),
        vendor: input.vendor,
      },
    });
    this.live.send(school.id, input.vendor, { type: "order", order: order.id });
    return this.view(auth);
  }

  private async activeVendor(scoped: SchoolDb, vendor: string) {
    const role = await scoped.membershipRole.findFirst({
      where: { membershipId: vendor, role: { code: "vendor" } },
      select: { isActive: true },
    });
    if (!role) throw new NotFoundException("Unknown vendor.");
    rule(role.isActive, "This vendor is switched off. Switch them on first.");
  }

  /** Either side moves an order on (vendor-rules.ts). */
  async move(
    auth: AuthContext,
    id: string,
    input: { status: OrderStatus; note?: string },
    meta: RequestMeta,
  ) {
    const { vendor, me } = this.writer(auth);
    const school = await this.school(auth);
    rule(uuid.test(id), "Unknown order.");
    const side = vendor ? "vendor" : "school";
    const order = await this.prisma
      .forRequest(auth)
      .$transaction(async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        const current = await scoped.vendorOrder.findFirst({
          where: { id, ...(vendor ? { vendorMembershipId: vendor } : {}) },
          select: { status: true, vendorMembershipId: true },
        });
        if (!current) throw new NotFoundException("Unknown order.");
        const from = current.status as OrderStatus;
        rule(
          nextStatuses(from, side).includes(input.status),
          "An order that is " +
            from.toLowerCase() +
            " can't be marked " +
            input.status.toLowerCase() +
            (vendor ? "." : " by the school."),
        );
        // Only if it still has the status this was decided on, so the two
        // sides can't overwrite each other.
        const moved = await scoped.vendorOrder.updateMany({
          where: { id, status: from },
          data: {
            status: input.status,
            statusAt: new Date(),
            ...(vendor
              ? { unseenBySchool: true, unseenByVendor: false }
              : { unseenByVendor: true, unseenBySchool: false }),
          },
        });
        if (!moved.count)
          throw new ConflictException(
            "This order was just updated by someone else. Check it and try again.",
          );
        await scoped.vendorOrderEvent.create({
          data: {
            schoolId: school.id,
            orderId: id,
            status: input.status,
            note: (input.note ?? "").trim(),
            byVendor: !!vendor,
            authorMembershipId: me,
          },
        });
        return current;
      });
    await this.audit.record({
      action: "vendor.order.status",
      ...auditActor(auth, meta),
      detail: { order: id, from: order.status, to: input.status },
    });
    this.live.send(school.id, order.vendorMembershipId, {
      type: "order",
      order: id,
    });
    return this.detail(auth, id);
  }

  /** This side opened the order: it no longer shows as changed. */
  async seen(auth: AuthContext, id: string) {
    const { vendor } = this.writer(auth);
    rule(uuid.test(id), "Unknown order.");
    await this.prisma.forRequest(auth).vendorOrder.updateMany({
      where: vendor
        ? { id, vendorMembershipId: vendor, unseenByVendor: true }
        : { id, unseenBySchool: true },
      data: vendor ? { unseenByVendor: false } : { unseenBySchool: false },
    });
  }

  // ---------- Conversation ----------

  /** A page of messages, oldest first; `before` is the first one shown. */
  async messages(auth: AuthContext, vendor: string, before?: number) {
    this.thread(auth, vendor);
    const rows = await this.prisma.forRequest(auth).vendorMessage.findMany({
      where: {
        vendorMembershipId: vendor,
        ...(before ? { seq: { lt: before } } : {}),
      },
      orderBy: { seq: "desc" },
      take: pageSize + 1,
      select: messageRow,
    });
    return {
      more: rows.length > pageSize,
      messages: rows.slice(0, pageSize).reverse().map(asMessage),
    };
  }

  async send(
    auth: AuthContext,
    vendor: string,
    input: { body: string; order?: string },
    meta: RequestMeta,
  ) {
    const { me } = this.writer(auth);
    const fromVendor = !!this.thread(auth, vendor).vendor;
    const school = await this.school(auth);
    const body = input.body.trim();
    rule(body, "Write a message first.");
    if (input.order) rule(uuid.test(input.order), "Unknown order.");
    const message = await this.prisma
      .forRequest(auth)
      .$transaction(async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        await this.activeVendor(scoped, vendor);
        if (input.order)
          rule(
            await scoped.vendorOrder.findFirst({
              where: { id: input.order, vendorMembershipId: vendor },
              select: { id: true },
            }),
            "This order belongs to another vendor.",
          );
        // Taking the conversation's row first keeps messages and the unread
        // count in step when both sides write at once.
        await scoped.vendorProfile.updateMany({
          where: { membershipId: vendor },
          data: {
            lastMessageAt: new Date(),
            lastMessageText: [...body.replace(/\s+/g, " ")]
              .slice(0, 140)
              .join(""),
            lastMessageFromVendor: fromVendor,
            ...(fromVendor
              ? { unreadBySchool: { increment: 1 } }
              : { unreadByVendor: { increment: 1 } }),
          },
        });
        return scoped.vendorMessage.create({
          data: {
            schoolId: school.id,
            vendorMembershipId: vendor,
            fromVendor,
            senderMembershipId: me,
            body,
            orderId: input.order ?? null,
          },
          select: messageRow,
        });
      });
    // Who wrote to whom, never the text.
    await this.audit.record({
      action: "vendor.message.sent",
      ...auditActor(auth, meta),
      detail: { vendor, message: message.id },
    });
    const shown = asMessage(message);
    this.live.send(school.id, vendor, { type: "message", message: shown });
    return shown;
  }

  /** This side opened the conversation: the other side's messages are read. */
  async read(auth: AuthContext, vendor: string) {
    this.writer(auth);
    const byVendor = !!this.thread(auth, vendor).vendor;
    const now = new Date();
    const changed = await this.prisma
      .forRequest(auth)
      .$transaction(async (tx) => {
        const scoped = tx as unknown as SchoolDb;
        const { count } = await scoped.vendorProfile.updateMany({
          where: {
            membershipId: vendor,
            ...(byVendor
              ? { unreadByVendor: { gt: 0 } }
              : { unreadBySchool: { gt: 0 } }),
          },
          data: byVendor ? { unreadByVendor: 0 } : { unreadBySchool: 0 },
        });
        if (count)
          await scoped.vendorMessage.updateMany({
            where: {
              vendorMembershipId: vendor,
              fromVendor: !byVendor,
              readAt: null,
            },
            data: { readAt: now },
          });
        return count;
      });
    if (changed)
      this.live.send(auth.schoolId!, vendor, {
        type: "read",
        byVendor,
        at: iso(now),
      });
  }

  /** The live updates this profile may hear. */
  async listen(auth: AuthContext) {
    const { vendor } = this.side(auth);
    if (auth.support)
      throw new ForbiddenException("Support sessions have no live updates.");
    await this.school(auth);
    return this.live.listen({
      schoolId: auth.schoolId!,
      userId: auth.userId,
      vendor,
    });
  }
}
