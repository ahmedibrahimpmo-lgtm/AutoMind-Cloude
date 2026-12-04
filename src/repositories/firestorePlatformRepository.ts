/**
 * src/repositories/firestorePlatformRepository.ts
 *
 * REQ-CLOUD-002 (extended): The second and last file permitted to import
 * firebase-admin. Everything upstream sees only PlatformRepository.
 */

import { createHash } from 'node:crypto';
import * as admin from 'firebase-admin';

import type { Role } from '../domain/principal';
import type { DeviceTokenRecord, UserRecord, UserPatch } from '../domain/user';
import type { VehicleRecord, VehicleTokenRecord } from '../domain/vehicle';
import type { NotificationRecord } from '../domain/notification';
import type { OtaConfig } from '../domain/config';
import type { ChangeEntry } from '../domain/sync';
import type { TripRecord } from '../domain/trip';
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
import type { PlatformRepository } from './platform';

function deviceDocId(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 32);
}

export class FirestorePlatformRepository implements PlatformRepository {
  private readonly db: admin.firestore.Firestore;

  constructor() {
    if (admin.apps.length === 0) admin.initializeApp();
    this.db = admin.firestore();
  }

  // ---------------- Users (REQ-USER-001) ----------------

  private userRef(uid: string) {
    return this.db.collection('users').doc(uid);
  }

  async getUser(uid: string): Promise<UserRecord | null> {
    const snap = await this.userRef(uid).get();
    return snap.exists ? (snap.data() as UserRecord) : null;
  }

  async createUser(user: UserRecord): Promise<void> {
    await this.userRef(user.uid).set(user);
  }

  async updateUser(uid: string, patch: UserPatch): Promise<UserRecord> {
    const ref = this.userRef(uid);
    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };
    if (patch.displayName !== undefined) updates.displayName = patch.displayName;
    if (patch.phone !== undefined) updates.phone = patch.phone;
    if (patch.locale !== undefined) updates.locale = patch.locale;

    await ref.set(updates, { merge: true });
    const snap = await ref.get();
    if (!snap.exists) throw new NotFoundError(`User ${uid} not found.`);
    return snap.data() as UserRecord;
  }

  async setRoles(uid: string, roles: readonly Role[]): Promise<void> {
    await this.userRef(uid).set(
      { roles, updatedAt: new Date().toISOString() },
      { merge: true },
    );
  }

  async addDeviceToken(
    uid: string,
    device: DeviceTokenRecord,
  ): Promise<void> {
    await this.userRef(uid)
      .collection('devices')
      .doc(deviceDocId(device.token))
      .set(device);
  }

  async listDeviceTokens(uid: string): Promise<DeviceTokenRecord[]> {
    const snap = await this.userRef(uid).collection('devices').get();
    return snap.docs.map((d) => d.data() as DeviceTokenRecord);
  }

  async removeDeviceToken(uid: string, token: string): Promise<void> {
    await this.userRef(uid)
      .collection('devices')
      .doc(deviceDocId(token))
      .delete();
  }

  // ---------------- Vehicles (REQ-VEHICLE-001) ----------------

  private registryRef(vehicleId: string) {
    return this.db.collection('vehicleRegistry').doc(vehicleId);
  }

  private tokenRef(token: string) {
    return this.db.collection('vehicleTokens').doc(token);
  }

  /** Pre-existing runtime state doc, keyed by vehicleToken. */
  private stateRef(vehicleToken: string) {
    return this.db.collection('vehicles').doc(vehicleToken);
  }

  async createVehicle(vehicle: VehicleRecord): Promise<void> {
    await this.registryRef(vehicle.vehicleId).set(vehicle);
  }

  async getVehicle(vehicleId: string): Promise<VehicleRecord | null> {
    const snap = await this.registryRef(vehicleId).get();
    return snap.exists ? (snap.data() as VehicleRecord) : null;
  }

  async listVehiclesByOwner(ownerUid: string): Promise<VehicleRecord[]> {
    const snap = await this.db
      .collection('vehicleRegistry')
      .where('ownerUid', '==', ownerUid)
      .get();
    return snap.docs.map((d) => d.data() as VehicleRecord);
  }

  async findVehicleByOwnerAndVin(
    ownerUid: string,
    vin: string,
  ): Promise<VehicleRecord | null> {
    // Two equality filters: served by the automatic single-field indexes.
    const snap = await this.db
      .collection('vehicleRegistry')
      .where('ownerUid', '==', ownerUid)
      .where('vin', '==', vin)
      .limit(1)
      .get();
    const doc = snap.docs[0];
    return doc ? (doc.data() as VehicleRecord) : null;
  }

  async deleteVehicle(vehicleId: string): Promise<void> {
    await this.registryRef(vehicleId).delete();
  }

  async saveVehicleToken(record: VehicleTokenRecord): Promise<void> {
    await this.tokenRef(record.token).set(record);
  }

  async resolveVehicleToken(
    token: string,
  ): Promise<VehicleTokenRecord | null> {
    const snap = await this.tokenRef(token).get();
    return snap.exists ? (snap.data() as VehicleTokenRecord) : null;
  }

  async listVehicleTokens(vehicleId: string): Promise<VehicleTokenRecord[]> {
    const snap = await this.db
      .collection('vehicleTokens')
      .where('vehicleId', '==', vehicleId)
      .get();
    return snap.docs.map((d) => d.data() as VehicleTokenRecord);
  }

  async revokeVehicleToken(token: string, at: string): Promise<void> {
    await this.tokenRef(token).set({ revokedAt: at }, { merge: true });
  }

  async touchHeartbeat(vehicleToken: string, at: string): Promise<void> {
    await this.stateRef(vehicleToken).set(
      { lastSeenAt: at, vehicleToken },
      { merge: true },
    );
  }

  async getHeartbeat(vehicleToken: string): Promise<string | null> {
    const snap = await this.stateRef(vehicleToken).get();
    if (!snap.exists) return null;
    return (snap.get('lastSeenAt') as string | undefined) ?? null;
  }

  // ---------------- Change feed (REQ-SYNC-020) ----------------

  /**
   * Monotonic seq assigned inside a transaction so concurrent writers
   * can never collide or skip a number.
   */
  async appendChange(
    vehicleToken: string,
    change: Omit<ChangeEntry, 'seq'>,
  ): Promise<ChangeEntry> {
    const state = this.stateRef(vehicleToken);

    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(state);
      const current = (snap.get('changeSeq') as number | undefined) ?? 0;
      const seq = current + 1;

      const entry: ChangeEntry = { ...change, seq };

      tx.set(state, { changeSeq: seq, vehicleToken }, { merge: true });
      tx.set(
        state.collection('changes').doc(String(seq).padStart(12, '0')),
        entry,
      );
      return entry;
    });
  }

  async listChanges(
    vehicleToken: string,
    sinceSeq: number,
    limit: number,
  ): Promise<ChangeEntry[]> {
    const snap = await this.stateRef(vehicleToken)
      .collection('changes')
      .where('seq', '>', sinceSeq)
      .orderBy('seq', 'asc')
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as ChangeEntry);
  }

  // ---------------- Notifications (REQ-NOTIFY-001) ----------------

  async saveNotification(record: NotificationRecord): Promise<void> {
    await this.userRef(record.uid)
      .collection('notifications')
      .doc(record.id)
      .set(record);
  }

  async listNotifications(
    uid: string,
    limit: number,
  ): Promise<NotificationRecord[]> {
    const snap = await this.userRef(uid)
      .collection('notifications')
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as NotificationRecord);
  }

  async markNotificationRead(
    uid: string,
    id: string,
    at: string,
  ): Promise<void> {
    const ref = this.userRef(uid).collection('notifications').doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new NotFoundError(`Notification ${id} not found.`);
    await ref.set({ readAt: at }, { merge: true });
  }

  // ---------------- Trips (REQ-TRIP-002) ----------------
  // Layout: vehicles/{token}/trips/{tripId}

  async saveTrip(trip: TripRecord): Promise<void> {
    await this.stateRef(trip.vehicleToken)
      .collection('trips')
      .doc(trip.tripId)
      .set(trip);
  }

  async getTrip(
    vehicleToken: string,
    tripId: string,
  ): Promise<TripRecord | null> {
    const snap = await this.stateRef(vehicleToken)
      .collection('trips')
      .doc(tripId)
      .get();
    return snap.exists ? (snap.data() as TripRecord) : null;
  }

  async listTrips(vehicleToken: string, limit: number): Promise<TripRecord[]> {
    const snap = await this.stateRef(vehicleToken)
      .collection('trips')
      .orderBy('endedAt', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as TripRecord);
  }

  // ---------------- Maintenance (REQ-MAINT-002) ----------------
  // Layout: vehicleRegistry/{vehicleId}/serviceRecords/{recordId}

  async saveServiceRecord(record: ServiceRecord): Promise<void> {
    await this.registryRef(record.vehicleId)
      .collection('serviceRecords')
      .doc(record.recordId)
      .set(record);
  }

  async listServiceRecords(
    vehicleId: string,
    limit: number,
  ): Promise<ServiceRecord[]> {
    const snap = await this.registryRef(vehicleId)
      .collection('serviceRecords')
      .orderBy('atDate', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as ServiceRecord);
  }

  // ---------------- Organizations (REQ-ORG-002) ----------------
  // Layout:
  //   organizations/{orgId}
  //   organizations/{orgId}/fleets/{fleetId}
  //   organizations/{orgId}/members/{uid}
  //   fleetVehicles/{fleetId__vehicleId}  (flat, for reverse lookup)

  private orgRef(orgId: string) { return this.db.collection('organizations').doc(orgId); }

  async createOrganization(org: Organization): Promise<void> {
    await this.orgRef(org.orgId).set(org);
  }
  async getOrganization(orgId: string): Promise<Organization | null> {
    const s = await this.orgRef(orgId).get();
    return s.exists ? (s.data() as Organization) : null;
  }
  async createFleet(fleet: Fleet): Promise<void> {
    await this.orgRef(fleet.orgId).collection('fleets').doc(fleet.fleetId).set(fleet);
  }
  async getFleet(fleetId: string): Promise<Fleet | null> {
    const s = await this.db.collectionGroup('fleets').where('fleetId', '==', fleetId).limit(1).get();
    const doc = s.docs[0];
    return doc ? (doc.data() as Fleet) : null;
  }
  async listFleets(orgId: string): Promise<Fleet[]> {
    const s = await this.orgRef(orgId).collection('fleets').get();
    return s.docs.map((d) => d.data() as Fleet);
  }
  async putMembership(m: Membership): Promise<void> {
    await this.orgRef(m.orgId).collection('members').doc(m.uid).set(m);
  }
  async getMembership(orgId: string, uid: string): Promise<Membership | null> {
    const s = await this.orgRef(orgId).collection('members').doc(uid).get();
    return s.exists ? (s.data() as Membership) : null;
  }
  async listMemberships(orgId: string): Promise<Membership[]> {
    const s = await this.orgRef(orgId).collection('members').get();
    return s.docs.map((d) => d.data() as Membership);
  }
  async removeMembership(orgId: string, uid: string): Promise<void> {
    await this.orgRef(orgId).collection('members').doc(uid).delete();
  }
  async listMembershipsForUser(uid: string): Promise<Membership[]> {
    const s = await this.db.collectionGroup('members').where('uid', '==', uid).get();
    return s.docs.map((d) => d.data() as Membership);
  }
  async addFleetVehicle(fv: FleetVehicle): Promise<void> {
    await this.db.collection('fleetVehicles').doc(`${fv.fleetId}__${fv.vehicleId}`).set(fv);
  }
  async removeFleetVehicle(fleetId: string, vehicleId: string): Promise<void> {
    await this.db.collection('fleetVehicles').doc(`${fleetId}__${vehicleId}`).delete();
  }
  async listFleetVehicles(fleetId: string): Promise<FleetVehicle[]> {
    const s = await this.db.collection('fleetVehicles').where('fleetId', '==', fleetId).get();
    return s.docs.map((d) => d.data() as FleetVehicle);
  }
  async getVehicleFleet(vehicleId: string): Promise<FleetVehicle | null> {
    const s = await this.db.collection('fleetVehicles').where('vehicleId', '==', vehicleId).limit(1).get();
    const doc = s.docs[0];
    return doc ? (doc.data() as FleetVehicle) : null;
  }

  // ---------------- Cohorts (REQ-COHORT-003) ----------------
  // Layout: cohorts/{cohortId}. All counters via FieldValue.increment so
  // concurrent diagnostics from different instances never lose updates.

  private cohortRef(cohortId: string) {
    return this.db.collection('cohorts').doc(cohortId);
  }

  async getCohortStats(cohortId: string): Promise<CohortStats | null> {
    const snap = await this.cohortRef(cohortId).get();
    if (!snap.exists) return null;
    const d = snap.data() as Partial<CohortStats>;
    return {
      cohortId,
      vehicleCount: d.vehicleCount ?? 0,
      diagnosticCount: d.diagnosticCount ?? 0,
      faultCount: d.faultCount ?? 0,
      criticalCount: d.criticalCount ?? 0,
      codeFrequency: d.codeFrequency ?? {},
      histogram: { ...EMPTY_HISTOGRAM, ...(d.histogram ?? {}) },
      healthCount: d.healthCount ?? 0,
      healthScoreSum: d.healthScoreSum ?? 0,
      healthBands: { ...EMPTY_HEALTH_BANDS, ...(d.healthBands ?? {}) },
      statusCounts: { ...EMPTY_STATUS_COUNTS, ...(d.statusCounts ?? {}) },
      tripCount: d.tripCount ?? 0,
      tripKmSum: d.tripKmSum ?? 0,
      avgSpeedSum: d.avgSpeedSum ?? 0,
      avgSpeedCount: d.avgSpeedCount ?? 0,
      maxSpeedSum: d.maxSpeedSum ?? 0,
      maxSpeedCount: d.maxSpeedCount ?? 0,
      fuelTripCount: d.fuelTripCount ?? 0,
      fuelLitresSum: d.fuelLitresSum ?? 0,
      fuelKmSum: d.fuelKmSum ?? 0,
      fuelHistogram: { ...EMPTY_FUEL_HISTOGRAM, ...(d.fuelHistogram ?? {}) },
      updatedAt: d.updatedAt ?? new Date(0).toISOString(),
    };
  }

  async incrementCohortVehicles(cohortId: string): Promise<void> {
    await this.cohortRef(cohortId).set(
      {
        cohortId,
        vehicleCount: admin.firestore.FieldValue.increment(1),
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
  }

  async recordCohortDiagnostic(
    cohortId: string,
    codes: readonly string[],
    criticalCount: number,
    bucket: FaultBucket,
    extra?: CohortDiagnosticExtra,
  ): Promise<void> {
    const inc = admin.firestore.FieldValue.increment;
    const updates: Record<string, unknown> = {
      cohortId,
      diagnosticCount: admin.firestore.FieldValue.increment(1),
      faultCount: admin.firestore.FieldValue.increment(codes.length),
      criticalCount: admin.firestore.FieldValue.increment(criticalCount),
      updatedAt: new Date().toISOString(),
    };
    // NESTED objects, never dotted keys: set(..., {merge:true}) takes a
    // dotted key as one literal field name (only update() reads it as a
    // path), which would silently create "histogram.h0" fields and leave
    // the real histogram empty.
    updates.histogram = { [bucket]: inc(1) };
    if (extra) {
      updates.healthCount = inc(1);
      updates.healthScoreSum = inc(extra.healthScore);
      updates.healthBands = { [extra.healthBand]: inc(1) };
      updates.statusCounts = { [extra.status]: inc(1) };
    }
    const codeFrequency: Record<string, unknown> = {};
    for (const code of new Set(codes)) codeFrequency[code] = inc(1);
    if (codes.length > 0) updates.codeFrequency = codeFrequency;
    await this.cohortRef(cohortId).set(updates, { merge: true });
  }

  async recordCohortTrip(
    cohortId: string,
    sample: CohortTripSample,
  ): Promise<void> {
    const inc = admin.firestore.FieldValue.increment;
    const updates: Record<string, unknown> = {
      cohortId,
      tripCount: inc(1),
      tripKmSum: inc(sample.distanceKm),
      updatedAt: new Date().toISOString(),
    };
    if (sample.avgSpeedKph !== null) {
      updates.avgSpeedSum = inc(sample.avgSpeedKph);
      updates.avgSpeedCount = inc(1);
    }
    if (sample.maxSpeedKph !== null) {
      updates.maxSpeedSum = inc(sample.maxSpeedKph);
      updates.maxSpeedCount = inc(1);
    }
    if (sample.fuelLitres !== null && sample.distanceKm > 0) {
      updates.fuelTripCount = inc(1);
      updates.fuelLitresSum = inc(sample.fuelLitres);
      updates.fuelKmSum = inc(sample.distanceKm);
      const bucket = fuelBucketOf((sample.fuelLitres / sample.distanceKm) * 100);
      updates.fuelHistogram = { [bucket]: inc(1) };
    }
    await this.cohortRef(cohortId).set(updates, { merge: true });
  }

  // ---------------- OTA config (REQ-OTA-001) ----------------

  async getOtaConfig(): Promise<OtaConfig | null> {
    const snap = await this.db.collection('platformConfig').doc('ota').get();
    return snap.exists ? (snap.data() as OtaConfig) : null;
  }

  async putOtaConfig(config: OtaConfig): Promise<void> {
    await this.db.collection('platformConfig').doc('ota').set(config);
  }
}
