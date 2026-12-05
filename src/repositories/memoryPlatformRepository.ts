/**
 * src/repositories/memoryPlatformRepository.ts
 *
 * REQ-CLOUD-013 (extended): A real adapter, not a mock. Every method has
 * the same semantics as Firestore: monotonic change sequencing, ordering,
 * not-found errors. Blocked in production by config.ts.
 */

import type { Role } from '../domain/principal';
import type { DeviceTokenRecord, UserRecord, UserPatch } from '../domain/user';
import type { VehicleRecord, VehicleTokenRecord } from '../domain/vehicle';
import type { NotificationRecord } from '../domain/notification';
import type { OtaConfig } from '../domain/config';
import type { ChangeEntry } from '../domain/sync';
import type { TripRecord } from '../domain/trip';
import type { ReadingRecord } from '../domain/reading';
import type { ServiceRecord } from '../domain/maintenance';
import {
  EMPTY_FUEL_HISTOGRAM,
  EMPTY_HEALTH_BANDS,
  EMPTY_HISTOGRAM,
  EMPTY_STATUS_COUNTS,
  fuelBucketOf,
  type CohortDiagnosticExtra,
  type CohortStats,
  type CohortTripSample,
  type FaultBucket,
} from '../domain/cohort';
import type {
  Organization, Fleet, Membership, FleetVehicle,
} from '../domain/organization';
import { NotFoundError } from '../domain/errors';
import type {
  OrgAccessKeyRecord,
  PendingEnrollment,
  SnapshotTripDelta,
  VehicleSnapshot,
} from '../domain/fleetSnapshot';
import type { DriverAccount, OrgDriver } from '../domain/driver';
import type { PlatformRepository } from './platform';

/** CohortStats minus its id, with every counter (and nested record) writable. */
type MutableCohort = {
  -readonly [K in keyof Omit<CohortStats, 'cohortId'>]:
    Omit<CohortStats, 'cohortId'>[K] extends number | string
      ? Omit<CohortStats, 'cohortId'>[K]
      : { -readonly [J in keyof Omit<CohortStats, 'cohortId'>[K]]:
          Omit<CohortStats, 'cohortId'>[K][J] };
};

export class MemoryPlatformRepository implements PlatformRepository {
  private readonly users = new Map<string, UserRecord>();
  private readonly devices = new Map<string, Map<string, DeviceTokenRecord>>();
  private readonly notifications = new Map<string, NotificationRecord[]>();
  private readonly vehicles = new Map<string, VehicleRecord>();
  private readonly tokens = new Map<string, VehicleTokenRecord>();
  private readonly heartbeats = new Map<string, string>();
  private readonly changes = new Map<string, ChangeEntry[]>();
  private readonly changeSeq = new Map<string, number>();
  private otaConfig: OtaConfig | null = null;
  private readonly orgs = new Map<string, Organization>();
  private readonly fleets = new Map<string, Fleet>();
  private readonly memberships = new Map<string, Membership>(); // key orgId|uid
  private readonly fleetVehicles = new Map<string, FleetVehicle>(); // key fleetId|vehicleId
  private readonly trips = new Map<string, Map<string, TripRecord>>();
  private readonly serviceRecords = new Map<string, ServiceRecord[]>();
  private readonly cohorts = new Map<string, MutableCohort>();
  private readonly snapshots = new Map<string, VehicleSnapshot>();
  private readonly orgKeys = new Map<string, OrgAccessKeyRecord>();
  private readonly pending = new Map<string, PendingEnrollment>();
  private readonly orgDrivers = new Map<string, OrgDriver>();
  private readonly driverAccounts = new Map<string, DriverAccount>();

  // ---------------- Users ----------------

  async getUser(uid: string): Promise<UserRecord | null> {
    return this.users.get(uid) ?? null;
  }

  async createUser(user: UserRecord): Promise<void> {
    this.users.set(user.uid, user);
  }

  async updateUser(uid: string, patch: UserPatch): Promise<UserRecord> {
    const existing = this.users.get(uid);
    if (!existing) throw new NotFoundError(`User ${uid} not found.`);
    const updated: UserRecord = {
      ...existing,
      displayName: patch.displayName ?? existing.displayName,
      phone: patch.phone ?? existing.phone,
      locale: patch.locale ?? existing.locale,
      updatedAt: new Date().toISOString(),
    };
    this.users.set(uid, updated);
    return updated;
  }

  async setRoles(uid: string, roles: readonly Role[]): Promise<void> {
    const existing = this.users.get(uid);
    if (!existing) throw new NotFoundError(`User ${uid} not found.`);
    this.users.set(uid, {
      ...existing,
      roles: [...roles],
      updatedAt: new Date().toISOString(),
    });
  }

  async addDeviceToken(uid: string, device: DeviceTokenRecord): Promise<void> {
    let bucket = this.devices.get(uid);
    if (!bucket) {
      bucket = new Map();
      this.devices.set(uid, bucket);
    }
    bucket.set(device.token, device);
  }

  async listDeviceTokens(uid: string): Promise<DeviceTokenRecord[]> {
    return Array.from(this.devices.get(uid)?.values() ?? []);
  }

  async removeDeviceToken(uid: string, token: string): Promise<void> {
    this.devices.get(uid)?.delete(token);
  }

  // ---------------- Vehicles ----------------

  async createVehicle(vehicle: VehicleRecord): Promise<void> {
    this.vehicles.set(vehicle.vehicleId, vehicle);
  }

  async getVehicle(vehicleId: string): Promise<VehicleRecord | null> {
    return this.vehicles.get(vehicleId) ?? null;
  }

  async listVehiclesByOwner(ownerUid: string): Promise<VehicleRecord[]> {
    return Array.from(this.vehicles.values()).filter(
      (v) => v.ownerUid === ownerUid,
    );
  }

  async findVehicleByOwnerAndVin(
    ownerUid: string,
    vin: string,
  ): Promise<VehicleRecord | null> {
    for (const v of this.vehicles.values()) {
      if (v.ownerUid === ownerUid && v.vin === vin) return v;
    }
    return null;
  }

  async deleteVehicle(vehicleId: string): Promise<void> {
    this.vehicles.delete(vehicleId);
  }

  async saveVehicleToken(record: VehicleTokenRecord): Promise<void> {
    this.tokens.set(record.token, record);
  }

  async resolveVehicleToken(
    token: string,
  ): Promise<VehicleTokenRecord | null> {
    return this.tokens.get(token) ?? null;
  }

  async listVehicleTokens(vehicleId: string): Promise<VehicleTokenRecord[]> {
    return Array.from(this.tokens.values()).filter(
      (t) => t.vehicleId === vehicleId,
    );
  }

  async revokeVehicleToken(token: string, at: string): Promise<void> {
    const existing = this.tokens.get(token);
    if (!existing) throw new NotFoundError(`Token not found.`);
    this.tokens.set(token, { ...existing, revokedAt: at });
  }

  async touchHeartbeat(vehicleToken: string, at: string): Promise<void> {
    this.heartbeats.set(vehicleToken, at);
  }

  async getHeartbeat(vehicleToken: string): Promise<string | null> {
    return this.heartbeats.get(vehicleToken) ?? null;
  }

  // ---------------- Change feed ----------------

  async appendChange(
    vehicleToken: string,
    change: Omit<ChangeEntry, 'seq'>,
  ): Promise<ChangeEntry> {
    const seq = (this.changeSeq.get(vehicleToken) ?? 0) + 1;
    this.changeSeq.set(vehicleToken, seq);

    const entry: ChangeEntry = { ...change, seq };
    const list = this.changes.get(vehicleToken) ?? [];
    list.push(entry);
    this.changes.set(vehicleToken, list);
    return entry;
  }

  async listChanges(
    vehicleToken: string,
    sinceSeq: number,
    limit: number,
  ): Promise<ChangeEntry[]> {
    const list = this.changes.get(vehicleToken) ?? [];
    return list.filter((c) => c.seq > sinceSeq).slice(0, limit);
  }

  // ---------------- Notifications ----------------

  async saveNotification(record: NotificationRecord): Promise<void> {
    const list = this.notifications.get(record.uid) ?? [];
    list.unshift(record);
    this.notifications.set(record.uid, list);
  }

  async listNotifications(
    uid: string,
    limit: number,
  ): Promise<NotificationRecord[]> {
    return (this.notifications.get(uid) ?? []).slice(0, limit);
  }

  async markNotificationRead(
    uid: string,
    id: string,
    at: string,
  ): Promise<void> {
    const list = this.notifications.get(uid) ?? [];
    const idx = list.findIndex((n) => n.id === id);
    const found = list[idx];
    if (idx < 0 || !found) {
      throw new NotFoundError(`Notification ${id} not found.`);
    }
    list[idx] = { ...found, readAt: at };
    this.notifications.set(uid, list);
  }

  // ---------------- Trips ----------------

  async saveTrip(trip: TripRecord): Promise<void> {
    let bucket = this.trips.get(trip.vehicleToken);
    if (!bucket) {
      bucket = new Map();
      this.trips.set(trip.vehicleToken, bucket);
    }
    bucket.set(trip.tripId, trip);
  }

  async getTrip(
    vehicleToken: string,
    tripId: string,
  ): Promise<TripRecord | null> {
    return this.trips.get(vehicleToken)?.get(tripId) ?? null;
  }

  async listTrips(vehicleToken: string, limit: number): Promise<TripRecord[]> {
    const all = Array.from(this.trips.get(vehicleToken)?.values() ?? []);
    all.sort((a, b) => b.endedAt.localeCompare(a.endedAt));
    return all.slice(0, limit);
  }

  // ---------------- Readings (REQ-HIGHLIGHT-001) ----------------

  private readonly readings = new Map<string, Map<string, ReadingRecord>>();

  async saveReading(reading: ReadingRecord): Promise<void> {
    let bucket = this.readings.get(reading.vehicleToken);
    if (!bucket) {
      bucket = new Map();
      this.readings.set(reading.vehicleToken, bucket);
    }
    bucket.set(reading.readingId, reading);
  }

  async listReadings(
    vehicleToken: string,
    sinceIso: string,
    limit: number,
  ): Promise<ReadingRecord[]> {
    const all = Array.from(this.readings.get(vehicleToken)?.values() ?? [])
      .filter((r) => r.at >= sinceIso);
    all.sort((a, b) => b.at.localeCompare(a.at));
    return all.slice(0, limit);
  }

  // ---------------- Maintenance ----------------

  async saveServiceRecord(record: ServiceRecord): Promise<void> {
    const list = this.serviceRecords.get(record.vehicleId) ?? [];
    list.push(record);
    list.sort((a, b) => b.atDate.localeCompare(a.atDate));
    this.serviceRecords.set(record.vehicleId, list);
  }

  async listServiceRecords(
    vehicleId: string,
    limit: number,
  ): Promise<ServiceRecord[]> {
    return (this.serviceRecords.get(vehicleId) ?? []).slice(0, limit);
  }

  // ---------------- Cohorts ----------------

  private cohortBucket(cohortId: string) {
    let c = this.cohorts.get(cohortId);
    if (!c) {
      c = {
        vehicleCount: 0, diagnosticCount: 0, faultCount: 0, criticalCount: 0,
        codeFrequency: {}, histogram: { ...EMPTY_HISTOGRAM },
        healthCount: 0, healthScoreSum: 0,
        healthBands: { ...EMPTY_HEALTH_BANDS },
        statusCounts: { ...EMPTY_STATUS_COUNTS },
        tripCount: 0, tripKmSum: 0,
        avgSpeedSum: 0, avgSpeedCount: 0, maxSpeedSum: 0, maxSpeedCount: 0,
        fuelTripCount: 0, fuelLitresSum: 0, fuelKmSum: 0,
        fuelHistogram: { ...EMPTY_FUEL_HISTOGRAM },
        updatedAt: new Date().toISOString(),
      };
      this.cohorts.set(cohortId, c);
    }
    return c;
  }

  async getCohortStats(cohortId: string): Promise<CohortStats | null> {
    const c = this.cohorts.get(cohortId);
    if (!c) return null;
    return { cohortId, ...c };
  }

  async incrementCohortVehicles(cohortId: string): Promise<void> {
    const c = this.cohortBucket(cohortId);
    c.vehicleCount += 1;
    c.updatedAt = new Date().toISOString();
  }

  async recordCohortDiagnostic(
    cohortId: string,
    codes: readonly string[],
    criticalCount: number,
    bucket: FaultBucket,
    extra?: CohortDiagnosticExtra,
  ): Promise<void> {
    const c = this.cohortBucket(cohortId);
    c.diagnosticCount += 1;
    c.faultCount += codes.length;
    c.criticalCount += criticalCount;
    c.histogram[bucket] += 1;
    if (extra) {
      c.healthCount += 1;
      c.healthScoreSum += extra.healthScore;
      c.healthBands[extra.healthBand] += 1;
      c.statusCounts[extra.status] += 1;
    }
    for (const code of new Set(codes)) {
      c.codeFrequency[code] = (c.codeFrequency[code] ?? 0) + 1;
    }
    c.updatedAt = new Date().toISOString();
  }

  async recordCohortTrip(
    cohortId: string,
    sample: CohortTripSample,
  ): Promise<void> {
    const c = this.cohortBucket(cohortId);
    c.tripCount += 1;
    c.tripKmSum += sample.distanceKm;
    if (sample.avgSpeedKph !== null) {
      c.avgSpeedSum += sample.avgSpeedKph;
      c.avgSpeedCount += 1;
    }
    if (sample.maxSpeedKph !== null) {
      c.maxSpeedSum += sample.maxSpeedKph;
      c.maxSpeedCount += 1;
    }
    if (sample.fuelLitres !== null && sample.distanceKm > 0) {
      c.fuelTripCount += 1;
      c.fuelLitresSum += sample.fuelLitres;
      c.fuelKmSum += sample.distanceKm;
      c.fuelHistogram[fuelBucketOf((sample.fuelLitres / sample.distanceKm) * 100)] += 1;
    }
    c.updatedAt = new Date().toISOString();
  }

  // ---------------- Organizations ----------------

  async createOrganization(org: Organization): Promise<void> { this.orgs.set(org.orgId, org); }
  async getOrganization(orgId: string): Promise<Organization | null> { return this.orgs.get(orgId) ?? null; }

  async createFleet(fleet: Fleet): Promise<void> { this.fleets.set(fleet.fleetId, fleet); }
  async getFleet(fleetId: string): Promise<Fleet | null> { return this.fleets.get(fleetId) ?? null; }
  async listFleets(orgId: string): Promise<Fleet[]> {
    return Array.from(this.fleets.values()).filter((f) => f.orgId === orgId);
  }

  async putMembership(m: Membership): Promise<void> { this.memberships.set(`${m.orgId}|${m.uid}`, m); }
  async getMembership(orgId: string, uid: string): Promise<Membership | null> {
    return this.memberships.get(`${orgId}|${uid}`) ?? null;
  }
  async listMemberships(orgId: string): Promise<Membership[]> {
    return Array.from(this.memberships.values()).filter((m) => m.orgId === orgId);
  }
  async removeMembership(orgId: string, uid: string): Promise<void> {
    this.memberships.delete(`${orgId}|${uid}`);
  }
  async listMembershipsForUser(uid: string): Promise<Membership[]> {
    return Array.from(this.memberships.values()).filter((m) => m.uid === uid);
  }

  async addFleetVehicle(fv: FleetVehicle): Promise<void> {
    this.fleetVehicles.set(`${fv.fleetId}|${fv.vehicleId}`, fv);
  }
  async removeFleetVehicle(fleetId: string, vehicleId: string): Promise<void> {
    this.fleetVehicles.delete(`${fleetId}|${vehicleId}`);
  }
  async listFleetVehicles(fleetId: string): Promise<FleetVehicle[]> {
    return Array.from(this.fleetVehicles.values()).filter((fv) => fv.fleetId === fleetId);
  }
  async getVehicleFleet(vehicleId: string): Promise<FleetVehicle | null> {
    return Array.from(this.fleetVehicles.values()).find((fv) => fv.vehicleId === vehicleId) ?? null;
  }

  // ---------------- OTA config ----------------

  async getOtaConfig(): Promise<OtaConfig | null> {
    return this.otaConfig;
  }

  async putOtaConfig(config: OtaConfig): Promise<void> {
    this.otaConfig = config;
  }

  // ---------------- Fleet dashboard (REQ-FLEETDASH-002) ----------------

  private blankSnapshot(vehicleId: string): VehicleSnapshot {
    return {
      vehicleId, make: '', model: '', year: 0, vin: null, fuelType: null,
      orgId: null, fleetId: null, score: null, band: null, status: null,
      faultCount: 0, criticalFaults: 0, warningFaults: 0, faults: [],
      lastDiagnosticAt: null, scanCount: 0, tripCount: 0, tripKm: 0,
      fuelLitres: 0, fuelKm: 0, lastTripAt: null, lastOdometerKm: null,
      lastSeenAt: null, updatedAt: new Date().toISOString(),
    };
  }

  async mergeVehicleSnapshot(
    vehicleId: string,
    patch: Partial<VehicleSnapshot>,
  ): Promise<void> {
    const cur = this.snapshots.get(vehicleId) ?? this.blankSnapshot(vehicleId);
    this.snapshots.set(vehicleId, { ...cur, ...patch, vehicleId });
  }

  async addSnapshotTrip(
    vehicleId: string,
    delta: SnapshotTripDelta,
    patch: Partial<VehicleSnapshot>,
  ): Promise<void> {
    const cur = this.snapshots.get(vehicleId) ?? this.blankSnapshot(vehicleId);
    this.snapshots.set(vehicleId, {
      ...cur,
      ...patch,
      vehicleId,
      tripCount: cur.tripCount + 1,
      tripKm: cur.tripKm + delta.km,
      fuelLitres: cur.fuelLitres + delta.fuelLitres,
      fuelKm: cur.fuelKm + delta.fuelKm,
    });
  }

  async addSnapshotScan(
    vehicleId: string,
    patch: Partial<VehicleSnapshot>,
  ): Promise<void> {
    const cur = this.snapshots.get(vehicleId) ?? this.blankSnapshot(vehicleId);
    this.snapshots.set(vehicleId, {
      ...cur, ...patch, vehicleId, scanCount: cur.scanCount + 1,
    });
  }

  async getVehicleSnapshot(vehicleId: string): Promise<VehicleSnapshot | null> {
    return this.snapshots.get(vehicleId) ?? null;
  }

  async listOrgSnapshots(orgId: string): Promise<VehicleSnapshot[]> {
    return Array.from(this.snapshots.values()).filter((s) => s.orgId === orgId);
  }

  async saveOrgKey(rec: OrgAccessKeyRecord): Promise<void> {
    this.orgKeys.set(rec.keyHash, rec);
  }

  async getOrgKey(keyHash: string): Promise<OrgAccessKeyRecord | null> {
    return this.orgKeys.get(keyHash) ?? null;
  }

  async listOrgKeys(orgId: string): Promise<OrgAccessKeyRecord[]> {
    return Array.from(this.orgKeys.values()).filter((k) => k.orgId === orgId);
  }

  async putPendingEnrollment(p: PendingEnrollment): Promise<void> {
    this.pending.set(p.vin, p);
  }

  async getPendingEnrollment(vin: string): Promise<PendingEnrollment | null> {
    return this.pending.get(vin) ?? null;
  }

  async deletePendingEnrollment(vin: string): Promise<void> {
    this.pending.delete(vin);
  }

  async listPendingEnrollments(orgId: string): Promise<PendingEnrollment[]> {
    return Array.from(this.pending.values()).filter((p) => p.orgId === orgId);
  }

  async putOrgDriver(d: OrgDriver): Promise<void> { this.orgDrivers.set(d.phone, d); }
  async getOrgDriver(phone: string): Promise<OrgDriver | null> { return this.orgDrivers.get(phone) ?? null; }
  async listOrgDrivers(orgId: string): Promise<OrgDriver[]> {
    return Array.from(this.orgDrivers.values()).filter((d) => d.orgId === orgId);
  }
  async deleteOrgDriver(phone: string): Promise<void> { this.orgDrivers.delete(phone); }
  async putDriverAccount(a: DriverAccount): Promise<void> { this.driverAccounts.set(a.phone, a); }
  async getDriverAccount(phone: string): Promise<DriverAccount | null> { return this.driverAccounts.get(phone) ?? null; }
  async findDriverAccountByVehicle(vehicleId: string): Promise<DriverAccount | null> {
    for (const a of this.driverAccounts.values()) if (a.vehicleIds.includes(vehicleId)) return a;
    return null;
  }

  async listOrganizations(): Promise<Organization[]> {
    return Array.from(this.orgs.values());
  }

  async findVehiclesByVin(vin: string): Promise<VehicleRecord[]> {
    return Array.from(this.vehicles.values()).filter((v) => v.vin === vin);
  }
}
