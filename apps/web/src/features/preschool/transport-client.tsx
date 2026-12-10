"use client";

import { useState } from "react";
import {
  BellRing,
  BusFront,
  Phone,
  Radio,
  Route as RouteIcon,
} from "lucide-react";
import {
  transportServer,
  useServerTransport,
  type ServerTransportView,
  type ServerVehicle,
} from "@/services/server-transport";
import {
  maxRouteMinutes,
  maxVehicleCapacity,
  trackerProviders,
  tripKinds,
  vehicleKinds,
} from "@/services/care/transport-rules";
import {
  confirmAction,
  FormDialog,
  type FormConfig,
} from "@/features/demo/form-dialog";
import {
  Avatar,
  Card,
  Empty,
  Note,
  Pill,
  friendlyTime,
  type Preschool,
  type Tone,
} from "./ui";

/**
 * Phase 4B.6 transport for a client school: vehicles, routes, stops, riders
 * and trip events from the server. No simulated map: until a GPS tracker is
 * connected each vehicle shows "Live tracking not configured" (or the
 * tracker's status). Demo schools keep the simulation in transport.tsx.
 */
export function ClientTransport({ p }: { p: Preschool }) {
  const { view, error } = useServerTransport(true);
  if (error) return <Empty>{error}</Empty>;
  if (!view) return <Empty>Loading transport…</Empty>;
  return p.role === "parent" ? (
    <ParentView p={p} view={view} />
  ) : (
    <FleetView p={p} view={view} />
  );
}

const tel = (phone: string) => "tel:" + phone.replace(/\s/g, "");
const trackingTone = (vehicle: ServerVehicle): Tone =>
  vehicle.tracking.status === "live"
    ? "good"
    : vehicle.tracking.status === "stale" ||
        vehicle.tracking.status === "offline"
      ? "warn"
      : "muted";
const optional = (value: FormDataEntryValue | null) =>
  String(value ?? "").trim() || undefined;
const coordinate = (value: FormDataEntryValue | null) => {
  const text = String(value ?? "").trim();
  return text ? Number(text) : null;
};

/** Shows a server command's outcome as a toast. */
async function run(
  p: Preschool,
  command: () => Promise<unknown>,
  done: string,
) {
  try {
    await command();
    p.toast.show(done);
  } catch (failure) {
    p.toast.show((failure as Error).message, "error");
  }
}

function Tracking({ vehicle }: { vehicle: ServerVehicle }) {
  const position = vehicle.tracking.position;
  return (
    <>
      <Pill tone={trackingTone(vehicle)} icon={Radio}>
        {vehicle.tracking.label}
      </Pill>
      {position && (
        <small className="pk-muted">
          {" "}
          {position.latitude.toFixed(5)}, {position.longitude.toFixed(5)}
          {position.speedKmh !== null && " · " + position.speedKmh + " km/h"}
          {" · "}
          {new Date(position.recordedAt).toLocaleTimeString()}
        </small>
      )}
    </>
  );
}

function Crew({ vehicle }: { vehicle: ServerVehicle }) {
  const crew = [
    { name: vehicle.driver, phone: vehicle.driverPhone, role: "Driver" },
    {
      name: vehicle.attendant,
      phone: vehicle.attendantPhone,
      role: "Attendant (travels with the children)",
    },
  ].filter((item) => item.name);
  return (
    <ul className="pk-crew">
      {crew.map((item) => (
        <li key={item.role}>
          <Avatar name={item.name} size={36} />
          <span>
            <strong>{item.name}</strong>
            <small>{item.role}</small>
          </span>
          {item.phone && (
            <a
              className="icon-button"
              href={tel(item.phone)}
              aria-label={"Call " + item.name}
            >
              <Phone size={16} aria-hidden="true" />
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

function ParentView({ p, view }: { p: Preschool; view: ServerTransportView }) {
  const child = p.data.child;
  if (!child) return <Empty>No children are linked to your account.</Empty>;
  const first = child.name.split(" ")[0];
  const ride = view.riders.find((item) => item.student === child.id);
  const vehicle = view.vehicles.find((item) => item.id === ride?.vehicle);
  if (!ride || !vehicle)
    return (
      <Card icon={BusFront} title="Not using school transport">
        <Empty>
          {first} isn&apos;t on a school bus or van route. To start, contact the
          school office.
        </Empty>
      </Card>
    );
  const route = view.routes.find((item) => item.id === vehicle.route);
  const trips = view.trips.filter(
    (item) => item.student === child.id && item.date === view.today,
  );
  const boardDrop = view.preferences?.boardDrop ?? true;
  return (
    <div className="pk-stack">
      <Card
        icon={BusFront}
        title={vehicle.label + " · " + vehicle.number}
        subtitle={route ? route.name + " route" : "No route set yet"}
        actions={<Tracking vehicle={vehicle} />}
      >
        {vehicle.tracking.status === "not configured" && (
          <Note>
            The school hasn&apos;t connected a live GPS tracker to this vehicle
            yet. You&apos;ll get a notification when {first} boards and is
            dropped off.
          </Note>
        )}
        <Crew vehicle={vehicle} />
      </Card>
      <div className="pk-columns">
        {route && (
          <Card
            icon={RouteIcon}
            title={route.name + " route"}
            subtitle="Pickup and drop times at each stop."
          >
            <ol className="pk-stops">
              {route.stops.map((item) => (
                <li
                  key={item.id}
                  data-mine={item.id === ride.stop ? "" : undefined}
                >
                  <span className="pk-stop-dot" aria-hidden="true" />
                  <span>
                    <strong>
                      {item.name}
                      {item.id === ride.stop && (
                        <Pill tone="accent">{first}&apos;s stop</Pill>
                      )}
                    </strong>
                    <small>
                      Pickup {friendlyTime(item.am)} · Drop{" "}
                      {friendlyTime(item.pm)}
                    </small>
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        )}
        <Card icon={BellRing} title="Today and alerts">
          {trips.length ? (
            <ul className="pk-list">
              {trips.map((item) => (
                <li key={item.id}>
                  <strong>{item.kind}</strong> · {friendlyTime(item.time)}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No trip updates yet today.</Empty>
          )}
          <label className="check-row">
            <input
              type="checkbox"
              checked={boardDrop}
              onChange={(event) =>
                void run(
                  p,
                  () => transportServer.preferences(event.target.checked),
                  "Alert preference saved.",
                )
              }
            />
            Notify me when {first} boards and is dropped off
          </label>
          <label className="check-row">
            <input type="checkbox" disabled checked={false} readOnly />
            Bus approaching my stop (needs live GPS, not available yet)
          </label>
        </Card>
      </div>
    </div>
  );
}

function FleetView({ p, view }: { p: Preschool; view: ServerTransportView }) {
  const [form, setForm] = useState<FormConfig>();
  const admin = p.role === "school-admin";
  const routeName = (id: string) =>
    view.routes.find((item) => item.id === id)?.name ?? "No route";
  const riders = (vehicle: string) =>
    view.riders.filter((item) => item.vehicle === vehicle).length;
  const stopOptions = view.routes.flatMap((route) =>
    route.stops.map((stop) => ({
      value: stop.id,
      label: stop.name,
      group: route.name,
    })),
  );

  const editVehicle = (vehicle?: ServerVehicle) =>
    setForm({
      title: vehicle ? "Edit " + vehicle.label : "Add a vehicle",
      fields: [
        { name: "label", label: "Name (e.g. Bus 2)", section: "Vehicle" },
        { name: "number", label: "Registration number" },
        {
          name: "kind",
          label: "Type",
          type: "select",
          options: vehicleKinds.map((value) => ({ value, label: value })),
        },
        {
          name: "capacity",
          label: "Seats",
          type: "number",
          min: 1,
          max: maxVehicleCapacity,
        },
        { name: "driver", label: "Driver", section: "Driver and attendant" },
        { name: "driverPhone", label: "Driver phone" },
        { name: "attendant", label: "Attendant", required: false },
        { name: "attendantPhone", label: "Attendant phone", required: false },
        {
          name: "route",
          label: "Route",
          type: "select",
          section: "Route and tracking",
          required: false,
          options: [
            { value: "", label: "No route" },
            ...view.routes.map((route) => ({
              value: route.id,
              label: route.name,
            })),
          ],
        },
        {
          name: "trackerProvider",
          label: "GPS tracker",
          type: "select",
          hint: "Staff only. Live tracking starts once the school connects a tracker service.",
          options: trackerProviders.map((value) => ({
            value,
            label: value === "none" ? "None" : value,
          })),
        },
        { name: "trackerId", label: "Tracker ID", required: false },
      ],
      values: {
        label: vehicle?.label ?? "",
        number: vehicle?.number ?? "",
        kind: vehicle?.kind ?? "Bus",
        capacity: String(vehicle?.capacity ?? 20),
        driver: vehicle?.driver ?? "",
        driverPhone: vehicle?.driverPhone ?? "",
        attendant: vehicle?.attendant ?? "",
        attendantPhone: vehicle?.attendantPhone ?? "",
        route: vehicle?.route ?? "",
        trackerProvider: vehicle?.trackerProvider ?? "none",
        trackerId: vehicle?.trackerId ?? "",
      },
      onSubmit: async (data) => {
        await transportServer.saveVehicle(vehicle?.id, {
          label: String(data.get("label")),
          number: String(data.get("number")),
          kind: String(data.get("kind")),
          capacity: Number(data.get("capacity")),
          driver: String(data.get("driver")),
          driverPhone: String(data.get("driverPhone")),
          attendant: optional(data.get("attendant")),
          attendantPhone: optional(data.get("attendantPhone")),
          route: optional(data.get("route")) ?? null,
          trackerProvider: String(data.get("trackerProvider")),
          trackerId: optional(data.get("trackerId")),
        });
        p.toast.show("Vehicle saved.");
      },
    });

  const editRoute = (route?: ServerTransportView["routes"][number]) =>
    setForm({
      title: route ? "Edit the " + route.name + " route" : "Add a route",
      fields: [
        { name: "name", label: "Route name" },
        {
          name: "minutes",
          label: "One-way trip (minutes)",
          type: "number",
          min: 1,
          max: maxRouteMinutes,
        },
      ],
      values: {
        name: route?.name ?? "",
        minutes: String(route?.minutes ?? 30),
      },
      onSubmit: async (data) => {
        await transportServer.saveRoute(route?.id, {
          name: String(data.get("name")),
          minutes: Number(data.get("minutes")),
        });
        p.toast.show("Route saved.");
      },
    });

  const editStop = (
    route: string,
    stop?: ServerTransportView["routes"][number]["stops"][number],
  ) =>
    setForm({
      title: stop ? "Edit " + stop.name : "Add a stop",
      fields: [
        { name: "name", label: "Stop name", section: "Stop and times" },
        { name: "am", label: "Morning pickup", type: "time" },
        { name: "pm", label: "Afternoon drop", type: "time" },
        {
          name: "position",
          label: "Order on the route",
          type: "number",
          min: 0,
        },
        {
          name: "latitude",
          label: "Latitude",
          section: "Location (optional)",
          required: false,
          hint: "Optional, for live tracking later (e.g. 12.97160).",
        },
        { name: "longitude", label: "Longitude", required: false },
      ],
      values: {
        name: stop?.name ?? "",
        am: stop?.am ?? "07:30",
        pm: stop?.pm ?? "13:30",
        position: String(
          stop?.position ??
            view.routes.find((item) => item.id === route)?.stops.length ??
            0,
        ),
        latitude: stop?.latitude == null ? "" : String(stop.latitude),
        longitude: stop?.longitude == null ? "" : String(stop.longitude),
      },
      onSubmit: async (data) => {
        await transportServer.saveStop(stop?.id, {
          route,
          name: String(data.get("name")),
          am: String(data.get("am")),
          pm: String(data.get("pm")),
          position: Number(data.get("position")),
          latitude: coordinate(data.get("latitude")),
          longitude: coordinate(data.get("longitude")),
        });
        p.toast.show("Stop saved.");
      },
    });

  const assign = (student: string, name: string) => {
    const ride = view.riders.find((item) => item.student === student);
    setForm({
      title: "Transport for " + name,
      fields: [
        {
          name: "vehicle",
          label: "Vehicle",
          type: "select",
          required: false,
          options: [
            { value: "", label: "Not using school transport" },
            ...view.vehicles.map((vehicle) => ({
              value: vehicle.id,
              label: vehicle.label + " · " + routeName(vehicle.route),
            })),
          ],
        },
        {
          name: "stop",
          label: "Stop",
          type: "select",
          required: false,
          options: [{ value: "", label: "—" }, ...stopOptions],
        },
      ],
      values: { vehicle: ride?.vehicle ?? "", stop: ride?.stop ?? "" },
      onSubmit: async (data) => {
        const vehicle = optional(data.get("vehicle")) ?? null;
        await transportServer.assign(
          student,
          vehicle,
          vehicle ? optional(data.get("stop")) : undefined,
        );
        p.toast.show(vehicle ? "Transport saved." : "Removed from transport.");
      },
    });
  };

  return (
    <div className="pk-stack">
      {!admin && (
        <Note>
          You see the vehicles and riders of the children you teach. Record
          boarding and drop-off as they happen; parents are notified.
        </Note>
      )}
      <Card
        icon={BusFront}
        title="Vehicles"
        subtitle="Live GPS isn't connected yet: each vehicle shows its tracker status."
        actions={
          admin && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => editVehicle()}
            >
              Add vehicle
            </button>
          )
        }
      >
        {view.vehicles.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Route</th>
                  <th>Riders</th>
                  <th>Crew</th>
                  <th>Tracking</th>
                  <th>Status</th>
                  {admin && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {view.vehicles.map((vehicle) => (
                  <tr key={vehicle.id}>
                    <td>
                      <strong>{vehicle.label}</strong>
                      <br />
                      <small>
                        {vehicle.kind} · {vehicle.number}
                      </small>
                    </td>
                    <td>{routeName(vehicle.route)}</td>
                    <td>
                      {riders(vehicle.id)} / {vehicle.capacity}
                    </td>
                    <td>
                      {vehicle.driver}
                      {vehicle.attendant && (
                        <>
                          <br />
                          <small>{vehicle.attendant}</small>
                        </>
                      )}
                    </td>
                    <td>
                      <Tracking vehicle={vehicle} />
                    </td>
                    <td>
                      <Pill
                        tone={vehicle.status === "Active" ? "good" : "warn"}
                      >
                        {vehicle.status}
                      </Pill>
                    </td>
                    {admin && (
                      <td className="pk-cell-action">
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => editVehicle(vehicle)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() =>
                            void run(
                              p,
                              () =>
                                transportServer.setStatus(
                                  vehicle.id,
                                  vehicle.status === "Active"
                                    ? "Maintenance"
                                    : "Active",
                                ),
                              "Vehicle status updated.",
                            )
                          }
                        >
                          {vehicle.status === "Active"
                            ? "Mark maintenance"
                            : "Mark active"}
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() =>
                            confirmAction("Remove " + vehicle.label + "?") &&
                            void run(
                              p,
                              () => transportServer.removeVehicle(vehicle.id),
                              "Vehicle removed.",
                            )
                          }
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            {admin
              ? "No vehicles yet. Add the school's buses and vans."
              : "None of your children use school transport."}
          </Empty>
        )}
      </Card>

      <Card
        icon={RouteIcon}
        title="Routes and stops"
        actions={
          admin && (
            <button
              type="button"
              className="button button-outline"
              onClick={() => editRoute()}
            >
              Add route
            </button>
          )
        }
      >
        {view.routes.length ? (
          view.routes.map((route) => (
            <section key={route.id} className="pk-stack">
              <strong>
                {route.name} · {route.minutes} min
              </strong>
              {admin && (
                <span className="pk-row">
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => editRoute(route)}
                  >
                    Edit route
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => editStop(route.id)}
                  >
                    Add stop
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      confirmAction("Remove the " + route.name + " route?") &&
                      void run(
                        p,
                        () => transportServer.removeRoute(route.id),
                        "Route removed.",
                      )
                    }
                  >
                    Remove route
                  </button>
                </span>
              )}
              <ol className="pk-stops">
                {route.stops.map((stop) => (
                  <li key={stop.id}>
                    <span className="pk-stop-dot" aria-hidden="true" />
                    <span>
                      <strong>{stop.name}</strong>
                      <small>
                        Pickup {friendlyTime(stop.am)} · Drop{" "}
                        {friendlyTime(stop.pm)}
                        {stop.latitude !== null && " · location set"}
                      </small>
                    </span>
                    {admin && (
                      <span>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => editStop(route.id, stop)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() =>
                            confirmAction(
                              "Remove the " + stop.name + " stop?",
                            ) &&
                            void run(
                              p,
                              () => transportServer.removeStop(stop.id),
                              "Stop removed.",
                            )
                          }
                        >
                          Remove
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          ))
        ) : (
          <Empty>No routes yet.</Empty>
        )}
      </Card>

      <Card
        icon={BusFront}
        title="Riders and today's trips"
        subtitle="Trip events are separate from the gate log: they don't check a child in or out."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Child</th>
                <th>Vehicle and stop</th>
                <th>Today</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {p.children.map((child) => {
                const ride = view.riders.find(
                  (item) => item.student === child.id,
                );
                const vehicle = view.vehicles.find(
                  (item) => item.id === ride?.vehicle,
                );
                const stop = view.routes
                  .flatMap((route) => route.stops)
                  .find((item) => item.id === ride?.stop);
                const done = view.trips.filter(
                  (item) =>
                    item.student === child.id && item.date === view.today,
                );
                if (!ride && !admin) return null;
                return (
                  <tr key={child.id}>
                    <td>{child.name}</td>
                    <td>
                      {vehicle
                        ? vehicle.label + (stop ? " · " + stop.name : "")
                        : "—"}
                    </td>
                    <td>
                      {done.length
                        ? done
                            .map(
                              (item) =>
                                item.kind + " " + friendlyTime(item.time),
                            )
                            .join(" · ")
                        : "—"}
                    </td>
                    <td className="pk-cell-action">
                      {ride &&
                        tripKinds
                          .filter(
                            (kind) => !done.some((item) => item.kind === kind),
                          )
                          .map((kind) => (
                            <button
                              key={kind}
                              type="button"
                              className="text-button"
                              onClick={() =>
                                void run(
                                  p,
                                  () =>
                                    transportServer.recordTrip(child.id, kind),
                                  kind + " recorded for " + child.name + ".",
                                )
                              }
                            >
                              {kind}
                            </button>
                          ))}
                      {admin && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => assign(child.id, child.name)}
                        >
                          Assign
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <FormDialog config={form} onClose={() => setForm(undefined)} />
    </div>
  );
}
