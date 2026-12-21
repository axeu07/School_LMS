import { Injectable, NotFoundException } from "@nestjs/common";
import { AccessPolicyService } from "../../common/access/access-policy.service";
import { AuditService } from "../../common/audit.service";
import { lateNote } from "../../common/offline/made-at";
import type { SchoolDb } from "../../common/tenant/tenant-scope";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import {
  auditActor,
  type AuthContext,
  type RequestMeta,
} from "../auth/auth.types";
import {
  actorName,
  asDate,
  can,
  clientSchool,
  clockOf,
  day,
  deny,
  eraseNotifications,
  lockSchool,
  notifyGuardians,
  rule,
  studentName,
  unique,
} from "../pickup/care-support";
import {
  isTime,
  mobileNumber,
  retentionCutoff,
  shiftDate,
} from "../pickup/lms/pickup-rules";
import {
  coordinatesProblem,
  maxRouteMinutes,
  maxVehicleCapacity,
  trackerProviders,
  trackingLabels,
  trackingStatus,
  tripKinds,
  vehicleKey,
  vehicleKinds,
  type TripKind,
} from "./lms/transport-rules";

const href = "/demo/parent/transport";

export type VehicleInput = {
  number: string;
  label: string;
  kind: string;
  capacity: number;
  driver: string;
  driverPhone: string;
  attendant?: string;
  attendantPhone?: string;
  route?: string | null;
  trackerProvider?: string;
  trackerId?: string;
};
export type RouteInput = { name: string; minutes: number };
export type StopInput = {
  route: string;
  name: string;
  am: string;
  pm: string;
  position?: number;
  latitude?: number | null;
  longitude?: number | null;
};

/**
 * Phase 4B.6: school transport for client schools. Routes, stops,
 * vehicles, riders, trip events and parents' alert choices live here. Live
 * GPS is not connected (no tracker selected): vehicles report "Live
 * tracking not configured" and the demo's simulated map stays in the demo.
 * Recording a trip never checks a child in at the gate.
 */
@Injectable()
export class TransportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly audit: AuditService,
  ) {}

  private manages(auth: AuthContext) {
    return (
      (!!auth.support || auth.role === "school-admin") &&
      can(auth, "transport.manage")
    );
  }

  private requireManage(auth: AuthContext) {
    if (!this.manages(auth)) deny();
  }

  // ---------- Reading ----------

  /**
   * What this profile may see: the office the whole fleet (with tracker
   * details); a teacher or parent only the vehicles and routes their own
   * children (sections or linked children) ride, with the crew's contacts.
   */
  async view(auth: AuthContext) {
    if (!can(auth, "transport.read", "transport.manage", "transport.events.record"))
      deny();
    const school = await clientSchool(this.prisma, auth);
    const scoped = this.prisma.forRequest(auth);
    const clock = clockOf(school);
    const office = !!auth.support || auth.role === "school-admin";
    const scope = office ? undefined : await this.access.students(auth);
    const students = scope && !scope.all ? [...scope.ids] : undefined;
    const riders = await scoped.transportRider.findMany({
      where: students ? { studentMembershipId: { in: students } } : {},
    });
    const vehicleIds = office ? undefined : [...new Set(riders.map((r) => r.vehicleId))];
    const vehicles = await scoped.transportVehicle.findMany({
      where: vehicleIds ? { id: { in: vehicleIds } } : {},
      orderBy: { number: "asc" },
    });
    const routeIds = office
      ? undefined
      : [...new Set(vehicles.flatMap((v) => (v.routeId ? [v.routeId] : [])))];
    const [routes, trips, preference] = await Promise.all([
      scoped.transportRoute.findMany({
        where: routeIds ? { id: { in: routeIds } } : {},
        include: { stops: { orderBy: { position: "asc" } } },
        orderBy: { name: "asc" },
      }),
      scoped.transportTripEvent.findMany({
        where: {
          ...(students ? { studentMembershipId: { in: students } } : {}),
          date: { gte: asDate(shiftDate(clock.today, -14)) },
        },
        orderBy: [{ date: "desc" }, { at: "asc" }],
      }),
      auth.role === "parent" && auth.membershipId
        ? scoped.transportAlertPreference.findFirst({
            where: { parentMembershipId: auth.membershipId },
          })
        : Promise.resolve(null),
    ]);
    const now = Date.now();
    const showTracker = this.manages(auth);
    return {
      today: clock.today,
      time: clock.time,
      vehicles: vehicles.map((v) => {
        const status = trackingStatus(
          {
            trackerProvider: v.trackerProvider,
            trackerId: v.trackerId ?? "",
            lastRecordedAt: v.lastRecordedAt?.toISOString(),
          },
          now,
        );
        return {
          id: v.id,
          number: v.number,
          label: v.label,
          kind: v.kind as "Bus" | "Van",
          capacity: v.capacity,
          driver: v.driverName,
          driverPhone: v.driverPhone,
          attendant: v.attendantName,
          attendantPhone: v.attendantPhone,
          // Tracker identities are for the transport office only.
          tracker: showTracker && v.trackerId ? v.trackerProvider + " · " + v.trackerId : "",
          trackerProvider: showTracker ? v.trackerProvider : undefined,
          trackerId: showTracker ? (v.trackerId ?? "") : undefined,
          route: v.routeId ?? "",
          status: v.status as "Active" | "Maintenance",
          tracking: {
            status,
            label: trackingLabels[status],
            // Real positions only (none until a tracker is connected).
            position:
              status === "live" || status === "stale"
                ? {
                    latitude: Number(v.lastLatitude),
                    longitude: Number(v.lastLongitude),
                    speedKmh: v.lastSpeedKmh,
                    heading: v.lastHeading,
                    recordedAt: v.lastRecordedAt!.toISOString(),
                  }
                : null,
          },
        };
      }),
      routes: routes.map((route) => ({
        id: route.id,
        name: route.name,
        minutes: route.minutes,
        // No simulated map path on the server.
        path: [] as { x: number; y: number; stop?: string }[],
        stops: route.stops.map((stop) => ({
          id: stop.id,
          name: stop.name,
          position: stop.position,
          x: 0,
          y: 0,
          am: stop.am,
          pm: stop.pm,
          latitude: stop.latitude === null ? null : Number(stop.latitude),
          longitude: stop.longitude === null ? null : Number(stop.longitude),
        })),
      })),
      riders: riders.map((r) => ({
        student: r.studentMembershipId,
        vehicle: r.vehicleId,
        stop: r.stopId,
      })),
      trips: trips.map((t) => ({
        id: t.id,
        vehicle: t.vehicleId,
        student: t.studentMembershipId,
        date: day(t.date),
        time: t.time,
        kind: t.kind as TripKind,
        stop: t.stopName,
        by: t.recordedByName,
      })),
      preferences:
        auth.role === "parent"
          ? { boardDrop: preference?.boardDrop ?? true, approach: false }
          : undefined,
    };
  }

  // ---------- Fleet management (transport.manage) ----------

  async saveVehicle(
    auth: AuthContext,
    id: string | undefined,
    input: VehicleInput,
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    const number = input.number.trim().toUpperCase().replace(/\s+/g, " ");
    const key = vehicleKey(number);
    rule(/^[a-z0-9]{4,20}$/.test(key), "Enter the vehicle's registration number.");
    const label = input.label.trim();
    rule(label.length >= 2 && label.length <= 60, "Give the vehicle a short name, e.g. Bus 1.");
    rule((vehicleKinds as readonly string[]).includes(input.kind), "Choose bus or van.");
    rule(
      Number.isInteger(input.capacity) &&
        input.capacity >= 1 &&
        input.capacity <= maxVehicleCapacity,
      "Enter the number of seats (1–" + maxVehicleCapacity + ").",
    );
    const driver = input.driver.trim();
    const driverPhone = mobileNumber(input.driverPhone);
    rule(driver.length >= 2 && driver.length <= 160, "Enter the driver's name.");
    rule(driverPhone, "Enter the driver's 10-digit mobile number.");
    const attendant = (input.attendant ?? "").trim();
    const attendantPhone = input.attendantPhone?.trim()
      ? mobileNumber(input.attendantPhone)
      : "";
    rule(!input.attendantPhone?.trim() || attendantPhone, "Enter the attendant's 10-digit mobile number.");
    rule(attendant.length <= 160, "That name is too long.");
    const provider = input.trackerProvider ?? "none";
    rule((trackerProviders as readonly string[]).includes(provider), "Choose a tracker type.");
    const trackerId = provider === "none" ? null : (input.trackerId ?? "").trim();
    rule(
      provider === "none" || (trackerId && /^[A-Za-z0-9:._-]{3,80}$/.test(trackerId)),
      "Enter the tracker's ID (letters, digits, : . _ -).",
    );
    const scoped = this.prisma.forRequest(auth);
    const route = input.route || null;
    if (route) {
      const found = await scoped.transportRoute.findFirst({ where: { id: route }, select: { id: true } });
      rule(found, "Choose a route from this school.");
    }
    const saved = await unique(
      () =>
        scoped.$transaction(async (tx) => {
          const work = tx as unknown as SchoolDb;
          await lockSchool(work, school.id, "transport");
          const data = {
            number,
            numberKey: key,
            label,
            kind: input.kind,
            capacity: input.capacity,
            driverName: driver,
            driverPhone,
            attendantName: attendant,
            attendantPhone,
            routeId: route,
            trackerProvider: provider,
            trackerId,
          };
          if (!id)
            return work.transportVehicle.create({
              data: { schoolId: school.id, ...data },
              select: { id: true },
            });
          const before = await work.transportVehicle.findFirst({ where: { id } });
          if (!before) throw new NotFoundException("Not found.");
          const riders = await work.transportRider.findMany({
            where: { vehicleId: id },
            include: { stop: { select: { routeId: true } } },
          });
          rule(
            riders.length <= input.capacity,
            "This vehicle carries " + riders.length + " children. Move some first.",
          );
          rule(
            riders.every((r) => r.stop.routeId === route),
            "Move this vehicle's children to another vehicle before changing its route.",
          );
          const tracker =
            before.trackerProvider !== provider || before.trackerId !== trackerId;
          await work.transportVehicle.updateMany({
            where: { id },
            data: {
              ...data,
              // A new tracker starts without a position.
              ...(tracker
                ? {
                    lastLatitude: null,
                    lastLongitude: null,
                    lastSpeedKmh: null,
                    lastHeading: null,
                    lastAccuracyM: null,
                    lastRecordedAt: null,
                    lastReceivedAt: null,
                  }
                : {}),
            },
          });
          return { id };
        }),
      "That vehicle number or tracker is already registered.",
    );
    await this.audit.record({
      action: id ? "transport.vehicle_updated" : "transport.vehicle_added",
      ...auditActor(auth, meta),
      detail: { vehicle: saved.id, number },
    });
    return this.view(auth);
  }

  async setVehicleStatus(
    auth: AuthContext,
    id: string,
    status: "Active" | "Maintenance",
    meta: RequestMeta,
  ) {
    await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    const scoped = this.prisma.forRequest(auth);
    const vehicle = await scoped.transportVehicle.findFirst({ where: { id } });
    if (!vehicle) throw new NotFoundException("Not found.");
    if (status === "Maintenance")
      rule(
        !(await scoped.transportRider.count({ where: { vehicleId: id } })),
        "Move this vehicle's children to another vehicle first.",
      );
    await scoped.transportVehicle.updateMany({ where: { id }, data: { status } });
    await this.audit.record({
      action: "transport.vehicle_status",
      ...auditActor(auth, meta),
      detail: { vehicle: id, status },
    });
    return this.view(auth);
  }

  async removeVehicle(auth: AuthContext, id: string, meta: RequestMeta) {
    await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    const scoped = this.prisma.forRequest(auth);
    const vehicle = await scoped.transportVehicle.findFirst({ where: { id } });
    if (!vehicle) throw new NotFoundException("Not found.");
    rule(
      !(await scoped.transportRider.count({ where: { vehicleId: id } })),
      "Move this vehicle's children to another vehicle first.",
    );
    rule(
      !(await scoped.transportTripEvent.count({ where: { vehicleId: id } })),
      "This vehicle has trip records, which are kept. Mark it as in the workshop instead.",
    );
    await scoped.transportVehicle.deleteMany({ where: { id } });
    await this.audit.record({
      action: "transport.vehicle_removed",
      ...auditActor(auth, meta),
      detail: { vehicle: id, number: vehicle.number },
    });
    return this.view(auth);
  }

  async saveRoute(
    auth: AuthContext,
    id: string | undefined,
    input: RouteInput,
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    const name = input.name.trim();
    rule(name.length >= 2 && name.length <= 120, "Name the route.");
    rule(
      Number.isInteger(input.minutes) && input.minutes >= 1 && input.minutes <= maxRouteMinutes,
      "Enter the one-way trip time in minutes (1–" + maxRouteMinutes + ").",
    );
    const scoped = this.prisma.forRequest(auth);
    let routeId = id;
    if (id) {
      const done = await scoped.transportRoute.updateMany({
        where: { id },
        data: { name, minutes: input.minutes },
      });
      if (!done.count) throw new NotFoundException("Not found.");
    } else
      routeId = (
        await scoped.transportRoute.create({
          data: { schoolId: school.id, name, minutes: input.minutes },
          select: { id: true },
        })
      ).id;
    await this.audit.record({
      action: id ? "transport.route_updated" : "transport.route_added",
      ...auditActor(auth, meta),
      detail: { route: routeId!, name },
    });
    return this.view(auth);
  }

  async removeRoute(auth: AuthContext, id: string, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    const scoped = this.prisma.forRequest(auth);
    await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "transport");
      const route = await work.transportRoute.findFirst({ where: { id } });
      if (!route) throw new NotFoundException("Not found.");
      rule(
        !(await work.transportVehicle.count({ where: { routeId: id } })),
        "Move the vehicles on this route to another route first.",
      );
      rule(
        !(await work.transportRider.count({ where: { stop: { routeId: id } } })),
        "Children still use stops on this route.",
      );
      await work.transportStop.deleteMany({ where: { routeId: id } });
      await work.transportRoute.deleteMany({ where: { id } });
    });
    await this.audit.record({
      action: "transport.route_removed",
      ...auditActor(auth, meta),
      detail: { route: id },
    });
    return this.view(auth);
  }

  async saveStop(
    auth: AuthContext,
    id: string | undefined,
    input: StopInput,
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    const name = input.name.trim();
    rule(name.length >= 2 && name.length <= 120, "Name the stop.");
    rule(isTime(input.am) && isTime(input.pm), "Enter the pickup and drop times as HH:MM.");
    const problem = coordinatesProblem(input.latitude, input.longitude);
    rule(!problem, problem);
    const scoped = this.prisma.forRequest(auth);
    const route = await scoped.transportRoute.findFirst({
      where: { id: input.route },
      include: { stops: { select: { id: true } } },
    });
    rule(route, "Choose a route from this school.");
    const coordinates = {
      latitude:
        input.latitude === null || input.latitude === undefined
          ? null
          : new Prisma.Decimal(input.latitude.toFixed(6)),
      longitude:
        input.longitude === null || input.longitude === undefined
          ? null
          : new Prisma.Decimal(input.longitude.toFixed(6)),
    };
    let stopId = id;
    if (id) {
      const stop = await scoped.transportStop.findFirst({ where: { id } });
      if (!stop) throw new NotFoundException("Not found.");
      rule(stop.routeId === input.route, "A stop stays on its route.");
      await scoped.transportStop.updateMany({
        where: { id },
        data: {
          name,
          am: input.am,
          pm: input.pm,
          ...(input.position !== undefined ? { position: Math.max(0, Math.floor(input.position)) } : {}),
          ...coordinates,
        },
      });
    } else
      stopId = (
        await scoped.transportStop.create({
          data: {
            schoolId: school.id,
            routeId: input.route,
            name,
            am: input.am,
            pm: input.pm,
            position: input.position ?? route.stops.length,
            ...coordinates,
          },
          select: { id: true },
        })
      ).id;
    await this.audit.record({
      action: id ? "transport.stop_updated" : "transport.stop_added",
      ...auditActor(auth, meta),
      detail: { stop: stopId!, route: input.route, name },
    });
    return this.view(auth);
  }

  async removeStop(auth: AuthContext, id: string, meta: RequestMeta) {
    await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    const scoped = this.prisma.forRequest(auth);
    const stop = await scoped.transportStop.findFirst({ where: { id } });
    if (!stop) throw new NotFoundException("Not found.");
    rule(
      !(await scoped.transportRider.count({ where: { stopId: id } })),
      "Children still use this stop. Move them first.",
    );
    await scoped.transportStop.deleteMany({ where: { id } });
    await this.audit.record({
      action: "transport.stop_removed",
      ...auditActor(auth, meta),
      detail: { stop: id, route: stop.routeId },
    });
    return this.view(auth);
  }

  /** The vehicle and stop a child uses, or none (`vehicle` null). */
  async assignRider(
    auth: AuthContext,
    input: { student: string; vehicle: string | null; stop?: string },
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    await this.access.assertStudent(auth, input.student);
    const scoped = this.prisma.forRequest(auth);
    await scoped.$transaction(async (tx) => {
      const work = tx as unknown as SchoolDb;
      await lockSchool(work, school.id, "transport");
      if (!input.vehicle) {
        await work.transportRider.deleteMany({
          where: { studentMembershipId: input.student },
        });
        return;
      }
      const vehicle = await work.transportVehicle.findFirst({
        where: { id: input.vehicle },
      });
      rule(vehicle?.status === "Active", "Choose a vehicle in service.");
      const stop = input.stop
        ? await work.transportStop.findFirst({ where: { id: input.stop } })
        : null;
      rule(
        stop && vehicle.routeId && stop.routeId === vehicle.routeId,
        "Choose a stop on this vehicle's route.",
      );
      const others = await work.transportRider.count({
        where: {
          vehicleId: vehicle.id,
          studentMembershipId: { not: input.student },
        },
      });
      rule(others < vehicle.capacity, "This vehicle is full.");
      await work.transportRider.upsert({
        where: {
          schoolId_studentMembershipId: {
            schoolId: school.id,
            studentMembershipId: input.student,
          },
        },
        create: {
          schoolId: school.id,
          studentMembershipId: input.student,
          vehicleId: vehicle.id,
          stopId: stop.id,
        },
        update: { vehicleId: vehicle.id, stopId: stop.id },
      });
    });
    await this.audit.record({
      action: "transport.rider_assigned",
      ...auditActor(auth, meta),
      detail: {
        student: input.student,
        vehicle: input.vehicle ?? "none",
        ...(input.stop ? { stop: input.stop } : {}),
      },
    });
    return this.view(auth);
  }

  // ---------- Trips ----------

  /**
   * Staff record boarding and drop-off for a child they're responsible for
   * (the office: any child). Each kind once per child per day; parents who
   * want it hear about boarding and drop-off.
   */
  async recordTrip(
    auth: AuthContext,
    input: { student: string; kind: string },
    meta: RequestMeta,
  ) {
    const school = await clientSchool(this.prisma, auth);
    if (auth.role === "parent" || !can(auth, "transport.events.record", "transport.manage"))
      deny();
    await this.access.assertStudent(auth, input.student);
    rule((tripKinds as readonly string[]).includes(input.kind), "Choose what happened.");
    const kind = input.kind as TripKind;
    const scoped = this.prisma.forRequest(auth);
    const rider = await scoped.transportRider.findFirst({
      where: { studentMembershipId: input.student },
      include: { stop: { select: { name: true } }, vehicle: { select: { label: true, status: true } } },
    });
    rule(rider, "This child isn't assigned to school transport.");
    const clock = clockOf(school);
    const by = await actorName(scoped, auth);
    const stopName =
      kind === "Boarded" || kind === "Dropped at stop" ? rider.stop.name : "School";
    const trip = await unique(
      () =>
        scoped.transportTripEvent.create({
          data: {
            schoolId: school.id,
            vehicleId: rider.vehicleId,
            studentMembershipId: input.student,
            date: asDate(clock.today),
            time: clock.time,
            kind,
            stopName,
            recordedByMembershipId: auth.membershipId,
            recordedByName: by,
          },
          select: { id: true },
        }),
      "This is already recorded for today.",
    );
    if (kind === "Boarded" || kind === "Dropped at stop") {
      const off = await scoped.transportAlertPreference.findMany({
        where: { boardDrop: false },
        select: { parentMembershipId: true },
      });
      const muted = new Set(off.map((row) => row.parentMembershipId));
      const child = (await studentName(scoped, input.student)).split(" ")[0];
      await notifyGuardians(scoped, school.id, {
        kind: "transport",
        student: input.student,
        event: "trip:" + trip.id,
        title: kind === "Boarded" ? "On the bus" : "Dropped at stop",
        body:
          (kind === "Boarded"
            ? child + " boarded " + rider.vehicle.label + " at " + stopName + " (" + clock.time + ")."
            : child + " was dropped at " + stopName + " at " + clock.time + ".") +
          lateNote(school.timeZone),
        href,
        only: (parent) => !muted.has(parent),
      });
    }
    await this.audit.record({
      action: "transport.trip_recorded",
      ...auditActor(auth, meta),
      detail: { trip: trip.id, student: input.student, kind },
    });
    return this.view(auth);
  }

  /** A parent's own alert choice. Proximity alerts wait for real GPS. */
  async savePreferences(auth: AuthContext, boardDrop: boolean) {
    const school = await clientSchool(this.prisma, auth);
    if (auth.role !== "parent" || !auth.membershipId || !can(auth, "transport.read"))
      deny();
    await this.prisma.forRequest(auth).transportAlertPreference.upsert({
      where: {
        schoolId_parentMembershipId: {
          schoolId: school.id,
          parentMembershipId: auth.membershipId,
        },
      },
      create: {
        schoolId: school.id,
        parentMembershipId: auth.membershipId,
        boardDrop,
      },
      update: { boardDrop },
    });
    return this.view(auth);
  }

  /** Trip records after their academic year plus one year (report, or delete with `apply`). */
  /** Privacy export: a linked parent, or the office (transport.manage or consent.manage). */
  async exportFor(auth: AuthContext, student: string) {
    await clientSchool(this.prisma, auth);
    await this.access.assertStudent(auth, student);
    const office = !!auth.support || auth.role === "school-admin";
    const allowed =
      auth.role === "parent"
        ? can(auth, "transport.read")
        : office && can(auth, "transport.manage", "consent.manage");
    if (!allowed) deny();
    return transportExport(this.prisma.forRequest(auth), student);
  }

  async retention(auth: AuthContext, apply: boolean, meta: RequestMeta) {
    const school = await clientSchool(this.prisma, auth);
    this.requireManage(auth);
    const scoped = this.prisma.forRequest(auth);
    const years = await scoped.academicYear.findMany({
      select: { startsOn: true, endsOn: true },
    });
    const cutoff = retentionCutoff(
      years.map((y) => ({ startsOn: day(y.startsOn), endsOn: day(y.endsOn) })),
      clockOf(school).today,
    );
    const where = { date: { lte: asDate(cutoff) } };
    const trips = await scoped.transportTripEvent.count({ where });
    if (apply) {
      await scoped.transportTripEvent.deleteMany({ where });
      await this.audit.record({
        action: "transport.retention_applied",
        ...auditActor(auth, meta),
        detail: { tripsBefore: cutoff, trips },
      });
    }
    return { tripsKeptAfter: cutoff, trips, applied: apply };
  }
}

/**
 * A child's erasure (academics.service eraseStudent, same transaction): the
 * transport assignment is deleted; trip records are kept anonymised (the
 * home stop's name removed); the child's transport notifications are blanked.
 */
/** A child's transport records for a data export (no tracker details). */
export async function transportExport(scoped: SchoolDb, student: string) {
  const where = { studentMembershipId: student };
  const [rider, trips] = await Promise.all([
    scoped.transportRider.findFirst({
      where,
      select: {
        vehicle: { select: { label: true, number: true } },
        stop: { select: { name: true, am: true, pm: true } },
      },
    }),
    scoped.transportTripEvent.findMany({
      where,
      select: { date: true, time: true, kind: true, stopName: true },
      orderBy: [{ date: "desc" }, { time: "desc" }],
    }),
  ]);
  return {
    transport: rider && {
      vehicle: rider.vehicle.label + " (" + rider.vehicle.number + ")",
      stop: rider.stop.name,
      pickup: rider.stop.am,
      drop: rider.stop.pm,
    },
    tripEvents: trips.map((trip) => ({ ...trip, date: day(trip.date) })),
  };
}

export async function eraseTransportRecords(scoped: SchoolDb, student: string) {
  await scoped.transportRider.deleteMany({ where: { studentMembershipId: student } });
  await scoped.transportTripEvent.updateMany({
    where: { studentMembershipId: student },
    data: { stopName: "[Erased]" },
  });
  await eraseNotifications(scoped, "transport", student);
}

