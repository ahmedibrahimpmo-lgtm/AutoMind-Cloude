/**
 * src/organizations.test.ts
 * Fleet operator (multi-tenancy) — the security model is the feature, so
 * these tests exist to PROVE the access gates, not just the happy path.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MemoryPlatformRepository } from './repositories/memoryPlatformRepository';
import { OrganizationService } from './services/organizationService';
import { VehicleService } from './services/vehicleService';
import { AuthService } from './services/authService';

function makeStack() {
  const repo = new MemoryPlatformRepository();
  const auth = new AuthService(repo, false);
  const orgs = new OrganizationService(repo, repo);
  const vehicles = new VehicleService(repo, auth);
  return { repo, auth, orgs, vehicles };
}

async function registerCar(vehicles: VehicleService, owner: string) {
  const reg = await vehicles.register(owner, {
    make: 'Toyota', model: 'Corolla', year: 2018,
  });
  return reg.vehicle.vehicleId;
}

// ---- lifecycle ----

test('creating an org makes the creator an org_admin with full scope', async () => {
  const { orgs } = makeStack();
  const org = await orgs.createOrg('uid-boss', 'Uber Cairo');
  const mine = await orgs.myOrganizations('uid-boss');
  assert.equal(mine.length, 1);
  assert.equal(mine[0]?.role, 'org_admin');
  assert.deepEqual(mine[0]?.fleetScope, []); // empty = all fleets
  assert.equal(org.name, 'Uber Cairo');
});

test('org_admin can create fleets; a non-member cannot', async () => {
  const { orgs } = makeStack();
  const org = await orgs.createOrg('uid-boss', 'Uber Cairo');
  const fleet = await orgs.createFleet('uid-boss', org.orgId, 'Maadi depot');
  assert.equal(fleet.name, 'Maadi depot');

  await assert.rejects(
    () => orgs.createFleet('uid-stranger', org.orgId, 'Nasr City depot'),
    /not a member/,
  );
});

// ---- scoped membership ----

test('a fleet_viewer scoped to fleet A cannot read fleet B', async () => {
  const { orgs } = makeStack();
  const org = await orgs.createOrg('boss', 'Uber Cairo');
  const fleetA = await orgs.createFleet('boss', org.orgId, 'Fleet A');
  const fleetB = await orgs.createFleet('boss', org.orgId, 'Fleet B');

  await orgs.addMember('boss', org.orgId, 'viewer', 'fleet_viewer', [fleetA.fleetId]);

  // scope includes A
  const okA = await orgs.assertFleetReadAccess('viewer', fleetA.fleetId);
  assert.equal(okA.role, 'fleet_viewer');

  // scope excludes B -> 403
  await assert.rejects(
    () => orgs.assertFleetReadAccess('viewer', fleetB.fleetId),
    /outside your scope/,
  );
});

test('listFleets returns only in-scope fleets for a scoped member', async () => {
  const { orgs } = makeStack();
  const org = await orgs.createOrg('boss', 'Uber Cairo');
  const fleetA = await orgs.createFleet('boss', org.orgId, 'Fleet A');
  await orgs.createFleet('boss', org.orgId, 'Fleet B');
  await orgs.addMember('boss', org.orgId, 'viewer', 'fleet_viewer', [fleetA.fleetId]);

  const asBoss = await orgs.listFleets('boss', org.orgId);
  const asViewer = await orgs.listFleets('viewer', org.orgId);
  assert.equal(asBoss.length, 2);      // admin sees all
  assert.equal(asViewer.length, 1);    // viewer sees only A
  assert.equal(asViewer[0]?.fleetId, fleetA.fleetId);
});

// ---- vehicle assignment + the fleet vehicle gate ----

test('assigning a vehicle needs write role; viewer is refused', async () => {
  const { orgs, vehicles } = makeStack();
  const org = await orgs.createOrg('boss', 'Uber Cairo');
  const fleet = await orgs.createFleet('boss', org.orgId, 'Fleet A');
  await orgs.addMember('boss', org.orgId, 'viewer', 'fleet_viewer', [fleet.fleetId]);
  const carId = await registerCar(vehicles, 'owner-1');

  await assert.rejects(
    () => orgs.assignVehicle('viewer', org.orgId, fleet.fleetId, carId),
    /not permitted/,
  );
  // admin can
  const fv = await orgs.assignVehicle('boss', org.orgId, fleet.fleetId, carId);
  assert.equal(fv.vehicleId, carId);
});

test('a vehicle belongs to at most one fleet (reassign moves it)', async () => {
  const { repo, orgs, vehicles } = makeStack();
  const org = await orgs.createOrg('boss', 'Uber Cairo');
  const fleetA = await orgs.createFleet('boss', org.orgId, 'Fleet A');
  const fleetB = await orgs.createFleet('boss', org.orgId, 'Fleet B');
  const carId = await registerCar(vehicles, 'owner-1');

  await orgs.assignVehicle('boss', org.orgId, fleetA.fleetId, carId);
  await orgs.assignVehicle('boss', org.orgId, fleetB.fleetId, carId);

  const inA = await repo.listFleetVehicles(fleetA.fleetId);
  const inB = await repo.listFleetVehicles(fleetB.fleetId);
  assert.equal(inA.length, 0); // moved out of A
  assert.equal(inB.length, 1); // now in B
});

test('fleet vehicle access gate: out-of-scope member is refused', async () => {
  const { orgs, vehicles } = makeStack();
  const org = await orgs.createOrg('boss', 'Uber Cairo');
  const fleetA = await orgs.createFleet('boss', org.orgId, 'Fleet A');
  const fleetB = await orgs.createFleet('boss', org.orgId, 'Fleet B');
  const carInA = await registerCar(vehicles, 'owner-1');
  await orgs.assignVehicle('boss', org.orgId, fleetA.fleetId, carInA);

  // viewer scoped to B only
  await orgs.addMember('boss', org.orgId, 'viewer', 'fleet_viewer', [fleetB.fleetId]);

  await assert.rejects(
    () => orgs.assertFleetVehicleAccess('viewer', carInA, 'read'),
    /outside your scope/,
  );
});

test('a car not in any fleet is not fleet-accessible', async () => {
  const { orgs, vehicles } = makeStack();
  await orgs.createOrg('boss', 'Uber Cairo');
  const lonelyCar = await registerCar(vehicles, 'owner-1');
  await assert.rejects(
    () => orgs.assertFleetVehicleAccess('boss', lonelyCar, 'read'),
    /not in any fleet/,
  );
});

test('maintenance_manager can write maintenance but not manage the org', async () => {
  const { orgs, vehicles } = makeStack();
  const org = await orgs.createOrg('boss', 'Uber Cairo');
  const fleet = await orgs.createFleet('boss', org.orgId, 'Fleet A');
  const carId = await registerCar(vehicles, 'owner-1');
  await orgs.assignVehicle('boss', org.orgId, fleet.fleetId, carId);
  await orgs.addMember('boss', org.orgId, 'mech', 'maintenance_manager', [fleet.fleetId]);

  const wm = await orgs.assertFleetVehicleAccess('mech', carId, 'writeMaintenance');
  assert.equal(wm.role, 'maintenance_manager');

  await assert.rejects(
    () => orgs.assertFleetVehicleAccess('mech', carId, 'writeVehicles'),
    /cannot perform/,
  );
});
