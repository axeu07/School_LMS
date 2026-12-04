import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { Prisma } from "../../../generated/prisma/client";
import {
  locationProblem,
  type TrackerProvider,
  type VehicleLocation,
} from "../lms/transport-rules";

/**
 * GPS-ready provision (Phase 4B.6). No tracker hardware or vendor has been
 * chosen, so nothing here is connected and no endpoint receives positions.
 *
 * To connect a tracker later (see docs/phase-4b/transport.md):
 * 1. Implement `LocationProvider` for the chosen source (a device protocol
 *    gateway, a vendor API, or a Traccar server's forwarding).
 * 2. Authenticate the feed per provider (signed webhook or mutual TLS),
 *    never by school or vehicle IDs supplied in the payload.
 * 3. Resolve the vehicle from (provider, trackerId), which is unique
 *    platform-wide, and call `TransportLocationService.record` with the
 *    vehicle's own school: one tracker can only ever write to one vehicle
 *    in one school.
 * 4. Only then switch on live maps, ETAs, geofences and proximity alerts.
 */
export interface LocationProvider {
  readonly kind: Exclude<TrackerProvider, "none">;
  /**
   * Turns one raw report into the tracker's ID and a location, or null when
   * the report isn't a position (heartbeats, alarms).
   */
  parse(raw: unknown): { trackerId: string; location: VehicleLocation } | null;
}

/** Registered providers. Empty until hardware or a vendor is selected. */
export const locationProviders: readonly LocationProvider[] = [];

@Injectable()
export class TransportLocationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Stores a real tracker's last-known position on its vehicle. Internal
   * only: called by a future, authenticated ingestion path. Older or
   * invalid fixes are ignored. Simulated (demo) positions never come here.
   */
  async record(
    provider: Exclude<TrackerProvider, "none">,
    trackerId: string,
    location: VehicleLocation,
    now = new Date(),
  ): Promise<"stored" | "ignored" | "unknown tracker"> {
    if (locationProblem(location, now.getTime())) return "ignored";
    // Platform-wide lookup by the tracker's identity; the write below is
    // then confined to that vehicle's own school.
    const vehicle = await this.prisma.db.transportVehicle.findUnique({
      where: { trackerProvider_trackerId: { trackerProvider: provider, trackerId } },
      select: { schoolId: true, id: true },
    });
    if (!vehicle) return "unknown tracker";
    const recordedAt = new Date(location.recordedAt);
    const done = await this.prisma
      .forSchool(vehicle.schoolId)
      .transportVehicle.updateMany({
        where: {
          id: vehicle.id,
          trackerProvider: provider,
          trackerId,
          OR: [{ lastRecordedAt: null }, { lastRecordedAt: { lt: recordedAt } }],
        },
        data: {
          lastLatitude: new Prisma.Decimal(location.latitude.toFixed(6)),
          lastLongitude: new Prisma.Decimal(location.longitude.toFixed(6)),
          lastSpeedKmh: location.speedKmh ?? null,
          lastHeading: location.heading ?? null,
          lastAccuracyM: location.accuracyM ?? null,
          lastRecordedAt: recordedAt,
          lastReceivedAt: now,
        },
      });
    return done.count ? "stored" : "ignored";
  }
}
