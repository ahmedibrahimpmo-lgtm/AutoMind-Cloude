/**
 * src/repositories/platform.ts
 *
 * REQ-CLOUD-002 (extended): Repository contracts for the platform
 * modules. Services depend on these interfaces only. firebase-admin is
 * imported by exactly one implementation file.
 *
 * Collection layout (Firestore):
 *   users/{uid}
 *   users/{uid}/devices/{tokenHash}
 *   users/{uid}/notifications/{id}
 *   vehicleRegistry/{vehicleId}
 *   vehicleTokens/{token}              -> { vehicleId, ownerUid, revokedAt }
 *   vehicles/{vehicleToken}            -> pre-existing state doc
 *   vehicles/{vehicleToken}/changes/{seq}
 *   platformConfig/ota
 */

import type { DeviceTokenRecord, UserRecord, UserPatch } from '../domain/user';
import type { Role } from '../domain/principal';
import type {
  VehicleRecord,
  VehicleTokenRecord,
} from '../domain/vehicle';
import type { NotificationRecord } from '../domain/notification';
import type { OtaConfig } from '../domain/config';
import type { ChangeEntry } from '../domain/sync';
import type { TripRecord } from '../domain/trip';
import type { ReadingRecord } from '../domain/reading';
import type { ServiceRecord } from '../domain/maintenance';
import type {
  CohortDiagnosticExtra,
  CohortStats,
  CohortTripSample,
  FaultBucket,
} from '../domain/cohort';
import type {
  Organization, Fleet, Membership, FleetVehicle,
} from '../domain/organization';

import type {
  OrgAccessKeyRecord,
  PendingEnrollment,
  SnapshotTripDelta,
  VehicleSnapshot,
} from '../domain/fleetSnapshot';
import type { DriverAccount, OrgDriver } from '../domain/driver';

export interface UserRepository {
  getUser(uid: string): Promise<UserRecord | null>;
  createUser(user: UserRecord): Promise<void>;
  updateUser(uid: string, patch: UserPatch): Promise<UserRecord>;
  setRoles(uid: string, roles: readonly Role[]): Promise<void>;

  addDeviceToken(uid: string, device: DeviceTokenRecord): Promise<void>;
  listDeviceTokens(uid: string): Promise<DeviceTokenRecord[]>;
  removeDeviceToken(uid: string, token: string): Promise<void>;
}

export interface VehicleRepository {
  createVehicle(vehicle: VehicleRecord): Promise<void>;
  getVehicle(vehicleId: string): Promise<VehicleRecord | null>;
  listVehiclesByOwner(ownerUid: string): Promise<VehicleRecord[]>;
  /** One equality lookup (no scan): the owner's vehicle with this VIN. */
  findVehicleByOwnerAndVin(
    ownerUid: string,
    vin: string,
  ): Promise<VehicleRecord | null>;
  deleteVehicle(vehicleId: string): Promise<void>;

  saveVehicleToken(record: VehicleTokenRecord): Promise<void>;
  resolveVehicleToken(token: string): Promise<VehicleTokenRecord | null>;
  listVehicleTokens(vehicleId: string): Promise<VehicleTokenRecord[]>;
  revokeVehicleToken(token: string, at: string): Promise<void>;

  /** REQ-STATUS-011: liveness ping from the gateway. */
  touchHeartbeat(vehicleToken: string, at: string): Promise<void>;
  getHeartbeat(vehicleToken: string): Promise<string | null>;
}

export interface ChangeFeedRepository {
  /** Assigns the next monotonic seq atomically and returns the entry. */
  appendChange(
    vehicleToken: string,
    change: Omit<ChangeEntry, 'seq'>,
  ): Promise<ChangeEntry>;

  listChanges(
    vehicleToken: string,
    sinceSeq: number,
    limit: number,
  ): Promise<ChangeEntry[]>;
}

export interface NotificationRepository {
  saveNotification(record: NotificationRecord): Promise<void>;
  listNotifications(uid: string, limit: number): Promise<NotificationRecord[]>;
  markNotificationRead(uid: string, id: string, at: string): Promise<void>;
}

export interface ConfigRepository {
  /** null when no override document exists; caller falls back to defaults. */
  getOtaConfig(): Promise<OtaConfig | null>;
  putOtaConfig(config: OtaConfig): Promise<void>;
}

export interface TripRepository {
  /** set() by tripId: retried uploads overwrite, never duplicate. */
  saveTrip(trip: TripRecord): Promise<void>;
  getTrip(vehicleToken: string, tripId: string): Promise<TripRecord | null>;
  listTrips(vehicleToken: string, limit: number): Promise<TripRecord[]>;
}

/** REQ-HIGHLIGHT-001: the checks behind the Highlights. */
export interface ReadingRepository {
  /** set() by readingId: a repeat within the same window overwrites. */
  saveReading(reading: ReadingRecord): Promise<void>;
  /** Newest first, at or after [sinceIso], at most [limit]. */
  listReadings(vehicleToken: string, sinceIso: string, limit: number): Promise<ReadingRecord[]>;
}

export interface MaintenanceRepository {
  saveServiceRecord(record: ServiceRecord): Promise<void>;
  listServiceRecords(vehicleId: string, limit: number): Promise<ServiceRecord[]>;
}

export interface CohortRepository {
  getCohortStats(cohortId: string): Promise<CohortStats | null>;
  incrementCohortVehicles(cohortId: string): Promise<void>;
  /** One atomic aggregate update per committed diagnostic. */
  recordCohortDiagnostic(
    cohortId: string,
    codes: readonly string[],
    criticalCount: number,
    bucket: FaultBucket,
    extra?: CohortDiagnosticExtra,
  ): Promise<void>;
  /** One atomic aggregate update per finished trip (REQ-COHORT-011). */
  recordCohortTrip(cohortId: string, sample: CohortTripSample): Promise<void>;
}

export interface OrganizationRepository {
  createOrganization(org: Organization): Promise<void>;
  getOrganization(orgId: string): Promise<Organization | null>;

  createFleet(fleet: Fleet): Promise<void>;
  getFleet(fleetId: string): Promise<Fleet | null>;
  listFleets(orgId: string): Promise<Fleet[]>;

  putMembership(m: Membership): Promise<void>;
  getMembership(orgId: string, uid: string): Promise<Membership | null>;
  listMemberships(orgId: string): Promise<Membership[]>;
  removeMembership(orgId: string, uid: string): Promise<void>;
  /** All orgs a user belongs to (for "my organizations"). */
  listMembershipsForUser(uid: string): Promise<Membership[]>;

  addFleetVehicle(fv: FleetVehicle): Promise<void>;
  removeFleetVehicle(fleetId: string, vehicleId: string): Promise<void>;
  listFleetVehicles(fleetId: string): Promise<FleetVehicle[]>;
  /** The fleet a vehicle belongs to, if any (for access checks). */
  getVehicleFleet(vehicleId: string): Promise<FleetVehicle | null>;
}

/** REQ-FLEETDASH-002: per-vehicle summaries, dashboard keys, enrollment. */
export interface FleetDashboardRepository {
  /** Merges (never replaces) the summary; creates it when missing. */
  mergeVehicleSnapshot(
    vehicleId: string,
    patch: Partial<VehicleSnapshot>,
  ): Promise<void>;
  /** Adds one trip to the running totals atomically, plus [patch]. */
  addSnapshotTrip(
    vehicleId: string,
    delta: SnapshotTripDelta,
    patch: Partial<VehicleSnapshot>,
  ): Promise<void>;
  /** Counts one scan atomically, plus [patch]. */
  addSnapshotScan(vehicleId: string, patch: Partial<VehicleSnapshot>): Promise<void>;
  getVehicleSnapshot(vehicleId: string): Promise<VehicleSnapshot | null>;
  /** Every summary of one company: one equality query. */
  listOrgSnapshots(orgId: string): Promise<VehicleSnapshot[]>;

  saveOrgKey(rec: OrgAccessKeyRecord): Promise<void>;
  getOrgKey(keyHash: string): Promise<OrgAccessKeyRecord | null>;
  listOrgKeys(orgId: string): Promise<OrgAccessKeyRecord[]>;

  putPendingEnrollment(p: PendingEnrollment): Promise<void>;
  getPendingEnrollment(vin: string): Promise<PendingEnrollment | null>;
  deletePendingEnrollment(vin: string): Promise<void>;
  listPendingEnrollments(orgId: string): Promise<PendingEnrollment[]>;

  // ---- drivers (REQ-DRIVER) ----
  putOrgDriver(d: OrgDriver): Promise<void>;
  getOrgDriver(phone: string): Promise<OrgDriver | null>;
  listOrgDrivers(orgId: string): Promise<OrgDriver[]>;
  deleteOrgDriver(phone: string): Promise<void>;
  putDriverAccount(a: DriverAccount): Promise<void>;
  getDriverAccount(phone: string): Promise<DriverAccount | null>;
  /** The account whose vehicleIds holds this car, if any. */
  findDriverAccountByVehicle(vehicleId: string): Promise<DriverAccount | null>;

  /** Every company on the platform (owner view). */
  listOrganizations(): Promise<Organization[]>;

  /** Every registered vehicle with this VIN (any owner). */
  findVehiclesByVin(vin: string): Promise<VehicleRecord[]>;
}

/** The composite every service graph is wired against. */
export interface PlatformRepository
  extends UserRepository,
    VehicleRepository,
    ChangeFeedRepository,
    NotificationRepository,
    ConfigRepository,
    TripRepository,
    ReadingRepository,
    MaintenanceRepository,
    CohortRepository,
    OrganizationRepository,
    FleetDashboardRepository {}
