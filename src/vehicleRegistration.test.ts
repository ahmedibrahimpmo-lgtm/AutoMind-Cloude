/**
 * src/vehicleRegistration.test.ts
 *
 * The app registers each car it identifies. That call is made from phones
 * that reinstall, retry on timeouts and share a car, so it must be
 * idempotent by VIN: one car = one vehicle = one cohort count.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MemoryPlatformRepository } from './repositories/memoryPlatformRepository';
import { VehicleService } from './services/vehicleService';
import { AuthService } from './services/authService';
import { CohortService } from './services/cohortService';

const VIN = 'JMBSNCY1XC0000001';
const LANCER = { make: 'Mitsubishi', model: 'Lancer', year: 2011, vin: VIN };

function stack() {
  const repo = new MemoryPlatformRepository();
  const auth = new AuthService(repo, false);
  const cohorts = new CohortService(repo);
  const vehicles = new VehicleService(repo, auth, cohorts);
  return { repo, cohorts, vehicles };
}

test('registering the same VIN twice returns the same vehicle and token', async () => {
  const { vehicles } = stack();
  const first = await vehicles.register('svc', LANCER);
  const again = await vehicles.register('svc', LANCER);
  assert.equal(first.created, true);
  assert.equal(again.created, false);
  assert.equal(again.vehicle.vehicleId, first.vehicle.vehicleId);
  assert.equal(again.token.token, first.token.token);
});

test('a repeated registration does not count the car twice in its cohort', async () => {
  const { vehicles, cohorts, repo } = stack();
  await vehicles.register('svc', LANCER);
  await vehicles.register('svc', LANCER);
  await vehicles.register('svc', { ...LANCER, vin: VIN.toLowerCase() });
  const stats = await repo.getCohortStats(
    cohorts.idFor('Mitsubishi', 'Lancer', 2011),
  );
  assert.equal(stats?.vehicleCount, 1);
});

test('different VINs are different cars and both join the cohort', async () => {
  const { vehicles, cohorts, repo } = stack();
  const a = await vehicles.register('svc', LANCER);
  const b = await vehicles.register('svc', {
    ...LANCER,
    vin: 'JMBSNCY1XC0000002',
  });
  assert.notEqual(a.vehicle.vehicleId, b.vehicle.vehicleId);
  const stats = await repo.getCohortStats(
    cohorts.idFor('Mitsubishi', 'Lancer', 2011),
  );
  assert.equal(stats?.vehicleCount, 2);
});

test('the same VIN under another owner is not merged', async () => {
  const { vehicles } = stack();
  const a = await vehicles.register('owner-a', LANCER);
  const b = await vehicles.register('owner-b', LANCER);
  assert.notEqual(a.vehicle.vehicleId, b.vehicle.vehicleId);
});

test('a car without a VIN always registers fresh (nothing to match on)', async () => {
  const { vehicles } = stack();
  const noVin = { make: 'Fiat', model: 'Tipo', year: 1998 };
  const a = await vehicles.register('svc', noVin);
  const b = await vehicles.register('svc', noVin);
  assert.equal(b.created, true);
  assert.notEqual(a.vehicle.vehicleId, b.vehicle.vehicleId);
});

test('if every token was revoked, a re-registration issues a live one', async () => {
  const { vehicles, repo } = stack();
  const first = await vehicles.register('svc', LANCER);
  await repo.revokeVehicleToken(first.token.token, new Date().toISOString());
  const again = await vehicles.register('svc', LANCER);
  assert.equal(again.created, false);
  assert.notEqual(again.token.token, first.token.token);
  assert.equal(again.token.revokedAt, null);
});
