import { requireRule, type AcademicSchool } from "@/services/academic-model";
import type { AssignmentActor } from "@/services/assignment-model";
import {
  canSeeChild,
  childrenFor,
  isStaff,
  put,
  schoolOf,
  type PreschoolSchool,
  type PreschoolState,
} from "@/services/preschool-model";
import { vehicleKey } from "@/services/care/transport-rules";

export { vehicleKey };

/**
 * Phase 4B.6: vehicles, routes, riders and trip events, as the browser
 * demo runs them. Client schools use the server module
 * (apps/api/src/modules/transport); live positions there need a GPS tracker.
 */

export type RouteStop = {
  id: string;
  name: string;
  /** Map position, 0–100 × 0–70. */
  x: number;
  y: number;
  /** Morning pickup and afternoon drop times. */
  am: string;
  pm: string;
};
export type BusRoute = {
  id: string;
  name: string;
  /** Map waypoints from the first stop to school; stops are included. */
  path: { x: number; y: number; stop?: string }[];
  stops: RouteStop[];
  /** Trip length in minutes, one way. */
  minutes: number;
};
export type Vehicle = {
  id: string;
  number: string;
  label: string;
  kind: "Bus" | "Van";
  capacity: number;
  driver: string;
  driverPhone: string;
  attendant: string;
  attendantPhone: string;
  tracker: string;
  route: string;
  status: "Active" | "Maintenance";
};
export type Rider = { student: string; vehicle: string; stop: string };
export type TripEvent = {
  id: string;
  vehicle: string;
  student: string;
  date: string;
  time: string;
  kind: "Boarded" | "Reached school" | "Left school" | "Dropped at stop";
  stop: string;
};

/* ========================================================================
   Transport
   ======================================================================== */


export function findVehicle(school: PreschoolSchool, query: string) {
  const key = vehicleKey(query);
  if (!key) return undefined;
  return (
    school.vehicles.find((item) => vehicleKey(item.number) === key) ??
    school.vehicles.find((item) => vehicleKey(item.number).includes(key))
  );
}

export function riderOf(school: PreschoolSchool, student: string) {
  const rider = school.riders.find((item) => item.student === student);
  if (!rider) return undefined;
  const vehicle = school.vehicles.find((item) => item.id === rider.vehicle);
  const route = school.routes.find((item) => item.id === vehicle?.route);
  const stop = route?.stops.find((item) => item.id === rider.stop);
  return vehicle && route && stop ? { rider, vehicle, route, stop } : undefined;
}

/**
 * Vehicles the actor may track: the School Admin every vehicle; a teacher
 * and a parent only the vehicles their own children (the teacher's
 * sections, the parent's linked children) are assigned to.
 */
export function trackableVehicles(
  school: PreschoolSchool,
  records: AcademicSchool,
  actor: AssignmentActor,
) {
  if (actor.role === "school-admin") return school.vehicles;
  if (!isStaff(actor) && actor.role !== "parent") return [];
  const ids = new Set(
    childrenFor(records, actor).flatMap(
      (child) => riderOf(school, child.id)?.vehicle.id ?? [],
    ),
  );
  return school.vehicles.filter((item) => ids.has(item.id));
}

export function assignRider(
  state: PreschoolState,
  records: AcademicSchool,
  actor: AssignmentActor,
  student: string,
  vehicle: string,
  stop: string,
): PreschoolState {
  requireRule(
    actor.role === "school-admin" && canSeeChild(records, actor, student),
    "Only the school office can assign transport.",
  );
  const school = schoolOf(state, actor.school);
  const others = school.riders.filter((item) => item.student !== student);
  if (!vehicle) return put(state, actor.school, { riders: others });
  const bus = school.vehicles.find((item) => item.id === vehicle);
  requireRule(bus?.status === "Active", "Choose a vehicle in service.");
  const route = school.routes.find((item) => item.id === bus.route);
  requireRule(
    route?.stops.some((item) => item.id === stop),
    "Choose a stop on this vehicle's route.",
  );
  requireRule(
    others.filter((item) => item.vehicle === vehicle).length < bus.capacity,
    "This vehicle is full.",
  );
  return put(state, actor.school, {
    riders: [...others, { student, vehicle, stop }],
  });
}

export function setVehicleStatus(
  state: PreschoolState,
  actor: AssignmentActor,
  vehicle: string,
  status: Vehicle["status"],
): PreschoolState {
  requireRule(
    actor.role === "school-admin",
    "Only the school office can change a vehicle's status.",
  );
  const school = schoolOf(state, actor.school);
  requireRule(
    status === "Active" ||
      !school.riders.some((item) => item.vehicle === vehicle),
    "Move this vehicle's children to another vehicle first.",
  );
  return put(state, actor.school, {
    vehicles: school.vehicles.map((item) =>
      item.id === vehicle ? { ...item, status } : item,
    ),
  });
}

