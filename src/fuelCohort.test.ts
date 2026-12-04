/**
 * src/fuelCohort.test.ts
 *
 * Engine spec: the car reports its fuel family (OBD PID 51). A diesel is
 * compared with diesels of the same model once there are enough of them,
 * and with the whole model until then — the model group is never split.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MemoryPlatformRepository } from './repositories/memoryPlatformRepository';
import { VehicleService } from './services/vehicleService';
import { AuthService } from './services/authService';
import { CohortService } from './services/cohortService';
import { BadRequestError } from './domain/errors';

const ANALYTICS = {
  totalDiagnostics: 1, totalFaults: 0, criticalCount: 0,
  warningCount: 0, infoCount: 0, distinctCodes: [] as string[],
};
const LANCER = { make: 'Mitsubishi', model: 'Lancer', year: 2011 };

function stack() {
  const repo = new MemoryPlatformRepository();
  const auth = new AuthService(repo, false);
  const cohorts = new CohortService(repo);
  const vehicles = new VehicleService(repo, auth, cohorts);
  return { repo, cohorts, vehicles };
}

const vin = (n: number) => `JMBSNCY1XC${String(n).padStart(7, '0')}`;

test('a car with a known fuel counts in its model AND its fuel group', async () => {
  const { repo, cohorts, vehicles } = stack();
  await vehicles.register('svc', { ...LANCER, vin: vin(1), fuelType: 'diesel' });
  await vehicles.register('svc', { ...LANCER, vin: vin(2) }); // fuel unknown
  const model = await repo.getCohortStats('mitsubishi|lancer|2011');
  const diesel = await repo.getCohortStats('mitsubishi|lancer|2011|diesel');
  assert.equal(model?.vehicleCount, 2);
  assert.equal(diesel?.vehicleCount, 1);
  assert.deepEqual(cohorts.idsFor({ ...LANCER, fuelType: null }), ['mitsubishi|lancer|2011']);
});

test('fuel learned after registration fills in once and joins the fuel group', async () => {
  const { repo, vehicles } = stack();
  await vehicles.register('svc', { ...LANCER, vin: vin(1) });
  const again = await vehicles.register('svc', { ...LANCER, vin: vin(1), fuelType: 'petrol' });
  assert.equal(again.created, false);
  assert.equal(again.vehicle.fuelType, 'petrol');
  await vehicles.register('svc', { ...LANCER, vin: vin(1), fuelType: 'petrol' });
  // Never overwritten by a later, different report.
  const third = await vehicles.register('svc', { ...LANCER, vin: vin(1), fuelType: 'diesel' });
  assert.equal(third.vehicle.fuelType, 'petrol');
  assert.equal((await repo.getCohortStats('mitsubishi|lancer|2011'))?.vehicleCount, 1);
  assert.equal((await repo.getCohortStats('mitsubishi|lancer|2011|petrol'))?.vehicleCount, 1);
  assert.equal(await repo.getCohortStats('mitsubishi|lancer|2011|diesel'), null);
});

test('an unknown fuel type is rejected', async () => {
  const { vehicles } = stack();
  await assert.rejects(
    vehicles.register('svc', { ...LANCER, fuelType: 'kerosene' as never }),
    BadRequestError,
  );
});

async function fill(cohorts: CohortService, id: string, cars: number, scans: number) {
  for (let i = 0; i < cars; i++) await cohorts.registerVehicle(id);
  for (let i = 0; i < scans; i++) {
    await cohorts.recordDiagnostic(id, [], 0, {
      healthScore: 100, healthBand: 'EXCELLENT', status: 'OK',
    });
  }
}

test('a small fuel group falls back to the whole model, and says so', async () => {
  const { cohorts } = stack();
  await fill(cohorts, 'mitsubishi|lancer|2011', 8, 40);
  await fill(cohorts, 'mitsubishi|lancer|2011|diesel', 2, 6);
  const cmp = await cohorts.compareBest({ ...LANCER, fuelType: 'diesel' }, ANALYTICS);
  assert.equal(cmp.available, true);
  assert.equal(cmp.scope, 'model');
  assert.equal(cmp.cohortId, 'mitsubishi|lancer|2011');
  assert.equal(cmp.fuelType, 'diesel');
});

test('a big enough fuel group is used: like for like', async () => {
  const { cohorts } = stack();
  await fill(cohorts, 'mitsubishi|lancer|2011', 12, 60);
  await fill(cohorts, 'mitsubishi|lancer|2011|diesel', 6, 25);
  const cmp = await cohorts.compareBest({ ...LANCER, fuelType: 'diesel' }, ANALYTICS);
  assert.equal(cmp.scope, 'fuel');
  assert.equal(cmp.cohortId, 'mitsubishi|lancer|2011|diesel');
});

test('fuel unknown: always the model group', async () => {
  const { cohorts } = stack();
  await fill(cohorts, 'mitsubishi|lancer|2011', 6, 25);
  const cmp = await cohorts.compareBest({ ...LANCER }, ANALYTICS);
  assert.equal(cmp.scope, 'model');
  assert.equal(cmp.fuelType, null);
});
