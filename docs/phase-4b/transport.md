# Phase 4B.6: Transport (`transport` module)

Server backend for the Transport page. Client schools manage vehicles, routes, stops, riders and trip events on the server. Demo schools keep the simulated live map. The module can be switched on for any product type.

## What was built

- **API** (`apps/api/src/modules/transport/`): controller `school/transport`, guarded by `@RequireModule("transport")`, permissions, `AccessPolicyService` and `forRequest()` scoping. Demo schools get 409.
  - `GET /` returns the view.
  - Vehicles:
    - `POST vehicles`
    - `PUT vehicles/:id`
    - `POST vehicles/:id/status`
    - `DELETE vehicles/:id`
  - Routes:
    - `POST routes`
    - `PUT routes/:id`
    - `DELETE routes/:id`
  - Stops (with optional lat/lng):
    - `POST stops`
    - `PUT stops/:id`
    - `DELETE stops/:id`
  - Riders and trips:
    - `POST riders` assigns or unassigns a child.
    - `POST trips` records one event per child, day and kind.
  - Settings and records:
    - `PUT preferences`
    - `POST retention`
    - `GET export/:student`
- **Web:**
  - `services/server-transport.ts`.
  - `features/preschool/transport-client.tsx` is the client-school view: fleet, routes, stops, riders, trip buttons and FormDialog management forms. There is no simulated map.
  - `transport.tsx` sends client schools to that view; the demo is unchanged.
- **Migration:** `20261214100000_preschool_transport` (additive): routes, stops, vehicles, riders, trip events and alert preferences, plus CHECKs, audit triggers and permissions.

## Permissions

| Code | School Admin | Teacher | Parent |
|---|---|---|---|
| `transport.read` | ✓ (whole fleet) | ✓ (their children's vehicles) | ✓ (linked children's vehicle) |
| `transport.manage` | ✓ | — | — |
| `transport.events.record` | ✓ | ✓ (own sections) | — |

`transport.events.record` is also intended for a future attendant role.

## The user's decisions

1. **GPS:** there is no GPS vendor. The simulation is for demo schools only.
   - A client vehicle without a tracker shows "Live tracking not configured".
   - Stops may carry real lat/lng, kept separate from the simulation.
2. **Management:** vehicle, route and stop forms live inside the Transport page.
3. **Trip events:** recorded by admins and assigned teachers within their scope.
   - Trips are separate from the gate log: a trip never checks a child in or out.
4. **Notifications:** in-app boarding and drop-off notifications, deduplicated as `transport:trip:<id>:<parent>`.
   - The parent's preference is persisted.
   - Proximity alerts and ETA are disabled.
5. **Contacts and trackers:** parents see the crew contacts for their child's bus. Tracker IDs are staff-only.
6. **Visibility:** teachers see only their children's vehicles; the admin sees the whole fleet.
7. **Retention:** trips are kept for the academic year plus 1 year. On erasure, the rider is removed, and trip stop names and notifications are anonymised.

## GPS readiness (no vendor connected)

- **Tracker mapping:** each `TransportVehicle` has `trackerProvider` (`none|device|vendor-api|traccar`), `trackerId` (unique per provider, platform-wide) and a connection status.
- **Last known location:** stored as `last*` fields: lat, lng, speed, heading, accuracy and recorded time. From these the system derives the status: not configured, waiting for tracker, live, stale (over 120 s) or offline (over 15 min).
- **Location contract and adapter:** `VehicleLocation` and `locationProblem()` are in `transport-rules.ts`. The `LocationProvider` adapter interface and `TransportLocationService.record()` are in `gps/location.ts`.
  - `record()` is internal only.
  - It looks up the tracker platform-wide, then writes through the owning school's scope.
  - It rejects invalid or future fixes.
  - Simulated data never touches these fields.
- **Not added:** no public ingestion endpoint, no vendor, no Traccar install, no subscriptions.
- **Future steps** (documented in `gps/location.ts`):
  1. Choose a provider and implement its `LocationProvider`.
  2. Add an authenticated ingestion route (per-device credentials or a signed vendor webhook), with rate limits, mapped to one school and vehicle.
  3. Enable proximity alerts and ETA from real stop coordinates.
  4. Schedule the retention service (Phase 5).

## Verification

See `pickup.md`; the same tests cover both modules. The browser check `verify-transport.js` covers:

- a client school creates a route, a stop with coordinates, and a vehicle
- "Live tracking not configured" is shown
- the records persist after a reload
- there is no simulated map
- the demo map is unchanged

## Limitations

- No live GPS, proximity alerts or ETA.
- No attendant role yet: its permission code is reserved.
- No scheduled retention.
