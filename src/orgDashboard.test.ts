/**
 * src/orgDashboard.test.ts
 * Company dashboard: summaries kept current by scans and trips, ranked
 * triage, VIN enrollment (now or on first connect), dashboard keys, and
 * the access gates that keep one company out of another's cars.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MemoryPlatformRepository } from './repositories/memoryPlatformRepository';
import { MemoryRepository } from './repositories/memoryRepository';
import { VehicleService } from './services/vehicleService';
import { AuthService } from './services/authService';
import { CohortService } from './services/cohortService';
import { OrganizationService } from './services/organizationService';
import { FleetSnapshotService } from './services/fleetSnapshotService';
import { HealthScoreService } from './services/healthScoreService';
import { OrgDashboardService, orgIdOfKeyUid } from './services/orgDashboardService';
import { SyncEngineService } from './services/syncEngineService';
import { TripService } from './services/tripService';
import type { DiagnosisReport } from './domain/types';
import { ForbiddenError } from './domain/errors';

const vin = (n: number) => `JMBSNCY1XC${String(n).padStart(7, '0')}`;

function report(code: string, severity: DiagnosisReport['severity']): DiagnosisReport {
  return {
    code, title_ar: `عطل ${code}`, description_ar: 'وصف', severity,
    recommendedAction_ar: 'افحص', inferred: false, system: 'POWERTRAIN' as DiagnosisReport['system'],
    severityKnown: true,
  };
}

function stack(nowMs = Date.parse('2026-12-04T10:00:00Z')) {
  const repo = new MemoryPlatformRepository();
  const diag = new MemoryRepository();
  const auth = new AuthService(repo, false);
  const vehicles = new VehicleService(repo, auth, new CohortService(repo));
  const orgs = new OrganizationService(repo, repo);
  const scorer = new HealthScoreService();
  const snapshots = new FleetSnapshotService(repo, scorer);
  const dash = new OrgDashboardService(repo, orgs, diag, snapshots, scorer, () => nowMs);
  vehicles.onRegistered((v, c) => dash.onVehicleRegistered(v, c));
  const trips = new TripService(repo, new SyncEngineService(repo), undefined, repo, snapshots);
  return { repo, diag, vehicles, orgs, snapshots, dash, trips };
}

async function company(s: ReturnType<typeof stack>, name = 'Cairo Taxi') {
  const c = await s.dash.createCompany('admin-key', name);
  const uid = (await s.dash.resolveKey(c.accessKey))!;
  return { ...c, uid };
}

async function car(s: ReturnType<typeof stack>, n: number, model = 'Lancer') {
  const r = await s.vehicles.register('service', { make: 'Mitsubishi', model, year: 2011, vin: vin(n) });
  return { vehicleId: r.vehicle.vehicleId, token: r.token.token };
}

test('a company key resolves to its org membership; a revoked key does not', async () => {
  const s = stack();
  const c = await company(s);
  assert.equal(orgIdOfKeyUid(c.uid), c.organization.orgId);
  const session = await s.dash.session(c.uid);
  assert.equal(session.role, 'org_admin');
  assert.equal(session.fleets.length, 1);
  assert.equal(await s.dash.resolveKey('ok_nonsense'), null);
  assert.equal(await s.dash.resolveKey('not-a-key'), null);
  // Only the hash is stored.
  assert.ok((await s.dash.listKeys(c.organization.orgId)).every((k) => !('keyHash' in k)));

  await s.dash.revokeKey(c.organization.orgId, c.keyId);
  assert.equal(await s.dash.resolveKey(c.accessKey), null);
  await assert.rejects(s.dash.session(c.uid), ForbiddenError);
});

test('enroll by VIN: registered cars join now, unknown VINs join on first connect', async () => {
  const s = stack();
  const c = await company(s);
  const orgId = c.organization.orgId;
  await car(s, 1);
  const res = await s.dash.enroll(c.uid, orgId, [vin(1), vin(2).toLowerCase(), 'BAD', vin(1)]);
  assert.deepEqual(res.enrolled, [vin(1)]);
  assert.deepEqual(res.pending, [vin(2)]);
  assert.deepEqual(res.invalid, ['BAD']);
  assert.equal((await s.dash.dashboard(c.uid, orgId)).totals.pendingVins, 1);

  const second = await car(s, 2); // connects later
  const fv = await s.repo.getVehicleFleet(second.vehicleId);
  assert.equal(fv?.orgId, orgId);
  const view = await s.dash.dashboard(c.uid, orgId);
  assert.equal(view.totals.vehicles, 2);
  assert.equal(view.totals.pendingVins, 0);
});

test('a car in another company is never moved by enrolling its VIN', async () => {
  const s = stack();
  const a = await company(s, 'Company A');
  const b = await company(s, 'Company B');
  const { vehicleId } = await car(s, 1);
  await s.dash.enroll(a.uid, a.organization.orgId, [vin(1)]);
  const res = await s.dash.enroll(b.uid, b.organization.orgId, [vin(1)]);
  assert.deepEqual(res.otherOrg, [vin(1)]);
  assert.equal((await s.repo.getVehicleFleet(vehicleId))?.orgId, a.organization.orgId);
  // ...and B can neither list nor open it.
  assert.equal((await s.dash.dashboard(b.uid, b.organization.orgId)).totals.vehicles, 0);
  await assert.rejects(
    s.dash.vehicleDetail(b.uid, b.organization.orgId, vehicleId),
    ForbiddenError,
  );
  await assert.rejects(s.dash.dashboard(b.uid, a.organization.orgId), ForbiddenError);
});

test('triage: critical fault first, then attention, then no data, then healthy', async () => {
  const s = stack();
  const c = await company(s);
  const orgId = c.organization.orgId;
  const sick = await car(s, 1);
  const meh = await car(s, 2);
  const fine = await car(s, 3);
  await car(s, 4); // never scanned
  await s.dash.enroll(c.uid, orgId, [vin(1), vin(2), vin(3), vin(4)]);

  await s.snapshots.onScan(fine.token, []);
  await s.snapshots.onScan(meh.token, [report('P0420', 'WARNING')]);
  await s.snapshots.onScan(sick.token, [report('P0420', 'WARNING'), report('P0301', 'CRITICAL')]);

  const v = await s.dash.dashboard(c.uid, orgId);
  assert.deepEqual(v.vehicles.map((r) => r.priority), ['repair', 'attention', 'nodata', 'ok']);
  assert.equal(v.vehicles[0]!.vehicleId, sick.vehicleId);
  assert.match(v.vehicles[0]!.reasonAr, /P0301/);
  assert.equal(v.totals.needsRepair, 1);
  assert.equal(v.totals.attention, 1);
  assert.equal(v.totals.noData, 1);
  assert.equal(v.totals.healthy, 1);
  assert.equal(v.topFaults[0]!.code, 'P0420'); // on 2 cars
  assert.equal(v.topFaults[0]!.vehicles, 2);
  assert.equal(v.statuses.CRITICAL, 1);
});

test('trips build running totals and fuel economy on the summary', async () => {
  const s = stack();
  const c = await company(s);
  const { token } = await car(s, 1);
  await s.dash.enroll(c.uid, c.organization.orgId, [vin(1)]);
  for (let i = 0; i < 3; i++) {
    await s.trips.ingest(token, {
      clientTripId: `t${i}`, startedAt: '2026-12-04T08:00:00Z', endedAt: '2026-12-04T09:00:00Z',
      distanceKm: 20, startOdometerKm: null, endOdometerKm: 100000 + i * 20,
      maxSpeedKph: 90, avgSpeedKph: 40, fuelUsedL: 1.6, fuelMethod: 'mass_air_flow', dtcCodes: [],
    });
  }
  // A retried upload of the same trip is not counted twice.
  await s.trips.ingest(token, {
    clientTripId: 't0', startedAt: '2026-12-04T08:00:00Z', endedAt: '2026-12-04T09:00:00Z',
    distanceKm: 20, startOdometerKm: null, endOdometerKm: 100000,
    maxSpeedKph: 90, avgSpeedKph: 40, fuelUsedL: 1.6, fuelMethod: 'mass_air_flow', dtcCodes: [],
  });
  const row = (await s.dash.dashboard(c.uid, c.organization.orgId)).vehicles[0]!;
  assert.equal(row.tripKm, 60);
  assert.equal(row.avgLPer100, 8);
});

test('a car silent for more than 7 days is flagged stale', async () => {
  const s = stack(Date.parse('2026-12-20T10:00:00Z'));
  const c = await company(s);
  const { token } = await car(s, 1);
  await s.dash.enroll(c.uid, c.organization.orgId, [vin(1)]);
  await s.snapshots.onScan(token, []);
  await s.repo.mergeVehicleSnapshot(
    (await s.repo.findVehiclesByVin(vin(1)))[0]!.vehicleId,
    { lastSeenAt: '2026-12-01T10:00:00Z' },
  );
  const v = await s.dash.dashboard(c.uid, c.organization.orgId);
  assert.equal(v.vehicles[0]!.stale, true);
  assert.equal(v.totals.stale, 1);
});

test('a viewer key scoped to one fleet sees only that fleet and cannot enroll', async () => {
  const s = stack();
  const c = await company(s);
  const orgId = c.organization.orgId;
  const other = await s.orgs.createFleet(c.uid, orgId, 'Alexandria');
  await car(s, 1);
  await car(s, 2);
  await s.dash.enroll(c.uid, orgId, [vin(1)]); // main fleet
  await s.dash.enroll(c.uid, orgId, [vin(2)], other.fleetId);

  const viewer = await s.dash.issueKey(orgId, 'fleet_viewer', 'Alex ops', [other.fleetId]);
  const vUid = (await s.dash.resolveKey(viewer.accessKey))!;
  const view = await s.dash.dashboard(vUid, orgId);
  assert.equal(view.totals.vehicles, 1);
  assert.equal(view.vehicles[0]!.fleetName, 'Alexandria');
  await assert.rejects(s.dash.enroll(vUid, orgId, [vin(3)]), ForbiddenError);
});

test('vehicle detail: current faults with advice, recurring faults, scans', async () => {
  const s = stack();
  const c = await company(s);
  const orgId = c.organization.orgId;
  const { vehicleId, token } = await car(s, 1);
  await s.dash.enroll(c.uid, orgId, [vin(1)]);
  for (let i = 0; i < 3; i++) {
    await s.diag.saveDiagnostic({
      correlationId: `c${i}`, vehicleToken: token,
      recordedAt: `2026-12-0${i + 1}T10:00:00Z`, capturedAt: `2026-12-0${i + 1}T10:00:00Z`,
      codes: ['P0301'], reports: [report('P0301', 'CRITICAL')],
    } as never);
  }
  const d = await s.dash.vehicleDetail(c.uid, orgId, vehicleId);
  assert.equal(d.currentFaults[0]!.code, 'P0301');
  assert.equal(d.currentFaults[0]!.actionAr, 'افحص');
  assert.deepEqual(d.recurring, [{ code: 'P0301', scans: 3 }]);
  assert.equal(d.scans.length, 3);
});

test('the AutoMind owner key sees every company; a company key sees only its own', async () => {
  const s = stack();
  const a = await company(s, 'AutoMind Test Fleet');
  const b = await company(s, 'Other Co');
  await car(s, 1);
  await car(s, 2);
  await s.dash.enroll(a.uid, a.organization.orgId, [vin(1)]);
  await s.dash.enroll(b.uid, b.organization.orgId, [vin(2)]);

  const owner = await s.dash.issuePlatformKey('Ahmed');
  const ownerUid = (await s.dash.resolveKey(owner.accessKey))!;
  const session = await s.dash.session(ownerUid);
  assert.equal(session.platform, true);
  assert.equal(session.companies.length, 2);

  // Every company, in depth, including adding cars.
  const list = await s.dash.companies(ownerUid);
  assert.deepEqual(list.map((c) => c.vehicles).sort(), [1, 1]);
  const viewA = await s.dash.dashboard(ownerUid, a.organization.orgId);
  assert.equal(viewA.platform, true);
  assert.equal(viewA.totals.vehicles, 1);
  const carB = (await s.repo.findVehiclesByVin(vin(2)))[0]!;
  await s.dash.vehicleDetail(ownerUid, b.organization.orgId, carB.vehicleId);
  await car(s, 3);
  const res = await s.dash.enroll(ownerUid, a.organization.orgId, [vin(3)]);
  assert.deepEqual(res.enrolled, [vin(3)]);

  // A company key: never the owner view, never another company.
  await assert.rejects(s.dash.companies(a.uid), ForbiddenError);
  await assert.rejects(s.dash.dashboard(a.uid, b.organization.orgId), ForbiddenError);
  await assert.rejects(
    s.dash.vehicleDetail(a.uid, a.organization.orgId, carB.vehicleId),
    ForbiddenError,
  );
  const sa = await s.dash.session(a.uid);
  assert.equal(sa.platform, false);
  assert.deepEqual(sa.companies.map((c) => c.name), ['AutoMind Test Fleet']);

  // Revoked owner key stops working.
  await s.dash.revokeKey('*', owner.record.keyId);
  assert.equal(await s.dash.resolveKey(owner.accessKey), null);
});

test('enrolling a car that was waiting clears its waiting entry', async () => {
  const s = stack();
  const c = await company(s);
  const orgId = c.organization.orgId;
  await s.dash.enroll(c.uid, orgId, [vin(1)]); // not registered yet: waits
  // Registered through a path that did not consume the entry (e.g. before
  // a fix, or a listener failure), then enrolled again by the company.
  await s.repo.createVehicle({
    vehicleId: 'v1', ownerUid: 'service', make: 'Mitsubishi', model: 'Lancer',
    year: 2011, vin: vin(1), fuelType: null, createdAt: '2026-12-04T00:00:00Z',
  });
  const res = await s.dash.enroll(c.uid, orgId, [vin(1)]);
  assert.deepEqual(res.enrolled, [vin(1)]);
  assert.equal((await s.dash.dashboard(c.uid, orgId)).totals.pendingVins, 0);
});
