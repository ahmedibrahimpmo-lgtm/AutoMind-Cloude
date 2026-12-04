/**
 * src/drivers.test.ts
 * Drivers by phone: the company's list meets verified phone sign-ins,
 * in either order, without ever moving another company's car or trusting
 * a typed number.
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
import { OrgDashboardService } from './services/orgDashboardService';
import { DriverService } from './services/driverService';
import type { PhoneVerifier } from './services/phoneVerifier';
import { normalizePhone } from './domain/driver';
import { ForbiddenError, ServiceUnavailableError, UnauthorizedError } from './domain/errors';

/** "tok:<phone>" verifies as that phone; anything else is refused. */
const fakeVerifier: PhoneVerifier = {
  async verify(idToken) {
    const m = /^tok:(\+\d+):pad-pad-pad-pad$/.exec(idToken);
    if (!m) throw new UnauthorizedError('bad token');
    return { uid: `uid-${m[1]}`, phone: m[1]! };
  },
};
const tok = (phone: string) => `tok:${phone}:pad-pad-pad-pad`;

function stack(verifier: PhoneVerifier | null = fakeVerifier) {
  const repo = new MemoryPlatformRepository();
  const auth = new AuthService(repo, false);
  const vehicles = new VehicleService(repo, auth, new CohortService(repo));
  const orgs = new OrganizationService(repo, repo);
  const scorer = new HealthScoreService();
  const snapshots = new FleetSnapshotService(repo, scorer);
  const dash = new OrgDashboardService(repo, orgs, new MemoryRepository(), snapshots, scorer);
  vehicles.onRegistered((v, c) => dash.onVehicleRegistered(v, c));
  const drivers = new DriverService(repo, dash, verifier);
  return { repo, vehicles, dash, drivers };
}

async function company(s: ReturnType<typeof stack>, name = 'Cairo Taxi') {
  const c = await s.dash.createCompany('admin-key', name);
  return { ...c, uid: (await s.dash.resolveKey(c.accessKey))! };
}
let n = 0;
async function car(s: ReturnType<typeof stack>) {
  n++;
  const r = await s.vehicles.register('service', {
    make: 'Hyundai', model: 'Elantra', year: 2019, vin: `KMHDH41EXCU${String(n).padStart(6, '0')}`,
  });
  return { vehicleId: r.vehicle.vehicleId, token: r.token.token };
}

test('Egyptian numbers in every common form normalise to E.164', () => {
  for (const raw of ['01012345678', '1012345678', '+20 101 234 5678', '00201012345678', '+2001012345678', '٠١٠١٢٣٤٥٦٧٨', '010-1234-5678']) {
    assert.equal(normalizePhone(raw), '+201012345678', raw);
  }
  assert.equal(normalizePhone('+447911123456'), '+447911123456');
  for (const bad of ['', '12345', '01312345678', 'abc', '+20 999']) assert.equal(normalizePhone(bad), null, bad);
});

test('list first: the car joins the moment its driver signs in', async () => {
  const s = stack();
  const c = await company(s);
  const orgId = c.organization.orgId;
  const res = await s.drivers.uploadRoster(c.uid, orgId, [{ phone: '01012345678', name: 'Ahmed' }, { phone: 'nope' }]);
  assert.deepEqual(res.waiting, ['+201012345678']);
  assert.deepEqual(res.invalid, ['nope']);

  const { vehicleId, token } = await car(s);
  const link = await s.drivers.linkDriver(tok('+201012345678'), token);
  assert.equal(link.joined, true);
  assert.equal(link.company, 'Cairo Taxi');

  const view = await s.dash.dashboard(c.uid, orgId);
  const row = view.vehicles.find((r) => r.vehicleId === vehicleId)!;
  assert.equal(row.driverPhone, '+201012345678');
  assert.equal(row.driverName, 'Ahmed');
  const roster = await s.drivers.listRoster(c.uid, orgId);
  assert.equal(roster[0]!.status, 'joined');
});

test('sign-in first: uploading the list brings the car in at once', async () => {
  const s = stack();
  const c = await company(s);
  const { token } = await car(s);
  const link = await s.drivers.linkDriver(tok('+201112223333'), token);
  assert.equal(link.company, null);
  const res = await s.drivers.uploadRoster(c.uid, c.organization.orgId, [{ phone: '01112223333' }]);
  assert.deepEqual(res.joined, ['+201112223333']);
  assert.equal((await s.dash.dashboard(c.uid, c.organization.orgId)).totals.vehicles, 1);
});

test('the number comes from the verified sign-in, never from the request', async () => {
  const s = stack();
  const { token } = await car(s);
  await assert.rejects(s.drivers.linkDriver('forged-token-xxxxxxxxxxxx', token), UnauthorizedError);
  const off = stack(null);
  const other = await car(off);
  await assert.rejects(off.drivers.linkDriver(tok('+201012345678'), other.token), ServiceUnavailableError);
});

test('a number on another company list, or another company car, is never moved', async () => {
  const s = stack();
  const a = await company(s, 'Company A');
  const b = await company(s, 'Company B');
  await s.drivers.uploadRoster(a.uid, a.organization.orgId, [{ phone: '01012345678' }]);
  const res = await s.drivers.uploadRoster(b.uid, b.organization.orgId, [{ phone: '01012345678' }]);
  assert.deepEqual(res.otherOrg, ['+201012345678']);

  // A car already in company B, driven by A's listed driver: stays in B.
  await s.drivers.uploadRoster(b.uid, b.organization.orgId, [{ phone: '01099998888' }]);
  const { vehicleId, token } = await car(s);
  await s.drivers.linkDriver(tok('+201099998888'), token); // joins B
  const link = await s.drivers.linkDriver(tok('+201012345678'), token); // A's driver
  assert.equal(link.joined, false);
  assert.equal((await s.repo.getVehicleFleet(vehicleId))?.orgId, b.organization.orgId);
});

test('one phone per car: a new phone replaces the old one', async () => {
  const s = stack();
  const c = await company(s);
  await s.drivers.uploadRoster(c.uid, c.organization.orgId, [{ phone: '01010000001' }, { phone: '01010000002' }]);
  const { vehicleId, token } = await car(s);
  await s.drivers.linkDriver(tok('+201010000001'), token);
  await s.drivers.linkDriver(tok('+201010000002'), token);
  assert.deepEqual((await s.repo.getDriverAccount('+201010000001'))?.vehicleIds, []);
  assert.equal((await s.repo.getVehicleSnapshot(vehicleId))?.driverPhone, '+201010000002');
});

test('removing a driver hides the number; the car stays in the fleet', async () => {
  const s = stack();
  const c = await company(s);
  const orgId = c.organization.orgId;
  await s.drivers.uploadRoster(c.uid, orgId, [{ phone: '01012345678' }]);
  const { vehicleId, token } = await car(s);
  await s.drivers.linkDriver(tok('+201012345678'), token);
  await s.drivers.removeDriver(c.uid, orgId, '+201012345678');
  assert.equal((await s.repo.getVehicleSnapshot(vehicleId))?.driverPhone, null);
  assert.equal((await s.repo.getVehicleFleet(vehicleId))?.orgId, orgId);
  assert.equal((await s.drivers.listRoster(c.uid, orgId)).length, 0);
});

test('viewers cannot change the list; other companies cannot read it', async () => {
  const s = stack();
  const c = await company(s);
  const other = await company(s, 'Other');
  const viewer = await s.dash.issueKey(c.organization.orgId, 'fleet_viewer', 'ops');
  const vUid = (await s.dash.resolveKey(viewer.accessKey))!;
  await assert.rejects(s.drivers.uploadRoster(vUid, c.organization.orgId, [{ phone: '01012345678' }]), ForbiddenError);
  await assert.rejects(s.drivers.listRoster(other.uid, c.organization.orgId), ForbiddenError);
  assert.deepEqual(await s.drivers.listRoster(vUid, c.organization.orgId), []);
});
