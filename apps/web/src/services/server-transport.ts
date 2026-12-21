"use client";

import type {
  BusRoute,
  Rider,
  TripEvent,
  Vehicle,
} from "./care/transport-model";
import type { TrackingStatus } from "./care/transport-rules";
import { createServerStore } from "./care/server-store";
import { deviceClock } from "./offline-rules";

/**
 * Phase 4B.6: a client school's transport records live on the server
 * (GET /school/transport). Live GPS isn't connected: each vehicle reports
 * its tracking status ("Live tracking not configured" until a tracker is
 * fitted), and the demo's simulated map is never shown for a client school.
 */
export type ServerVehicle = Vehicle & {
  trackerProvider?: string;
  trackerId?: string;
  tracking: {
    status: TrackingStatus;
    label: string;
    position: null | {
      latitude: number;
      longitude: number;
      speedKmh: number | null;
      recordedAt: string;
    };
  };
};
export type ServerStop = BusRoute["stops"][number] & {
  position: number;
  latitude: number | null;
  longitude: number | null;
};
export type ServerTransportView = {
  today: string;
  time: string;
  vehicles: ServerVehicle[];
  routes: (Omit<BusRoute, "stops"> & { stops: ServerStop[] })[];
  riders: Rider[];
  trips: (TripEvent & { by: string })[];
  preferences?: { boardDrop: boolean; approach: false };
};

const store = createServerStore<ServerTransportView>("/school/transport");

export const useServerTransport = store.useView;

export const transportServer = {
  saveVehicle: (id: string | undefined, body: Record<string, unknown>) =>
    id
      ? store.run("/vehicles/" + id, "PUT", body)
      : store.run("/vehicles", "POST", body),
  setStatus: (id: string, status: "Active" | "Maintenance") =>
    store.run("/vehicles/" + id + "/status", "POST", { status }),
  removeVehicle: (id: string) => store.run("/vehicles/" + id, "DELETE"),
  saveRoute: (id: string | undefined, body: { name: string; minutes: number }) =>
    id ? store.run("/routes/" + id, "PUT", body) : store.run("/routes", "POST", body),
  removeRoute: (id: string) => store.run("/routes/" + id, "DELETE"),
  saveStop: (id: string | undefined, body: Record<string, unknown>) =>
    id ? store.run("/stops/" + id, "PUT", body) : store.run("/stops", "POST", body),
  removeStop: (id: string) => store.run("/stops/" + id, "DELETE"),
  assign: (student: string, vehicle: string | null, stop?: string) =>
    store.run("/riders", "POST", { student, vehicle, stop }),
  recordTrip: (student: string, kind: string) =>
    store.run("/trips", "POST", { student, kind }, undefined, (view) => {
      const vehicle =
        view.riders.find((item) => item.student === student)?.vehicle ?? "";
      const { today, time } = deviceClock(new Date());
      return {
        ...view,
        trips: [
          ...view.trips,
          {
            id: "offline-" + student + kind,
            student,
            vehicle,
            date: today,
            time,
            kind: kind as TripEvent["kind"],
            stop: "",
            by: "",
          },
        ],
      };
    }),
  preferences: (boardDrop: boolean) =>
    store.run("/preferences", "PUT", { boardDrop }),
};
