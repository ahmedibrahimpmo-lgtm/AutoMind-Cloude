/**
 * src/cohortPeers.test.ts
 * REQ-COHORT-010/011: a car is compared with its PEERS (same make, model
 * and year) on health, status, driving and fuel, and every comparison
 * refuses to run on too little data instead of inventing a rating.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MemoryPlatformRepository } from './repositories/memoryPlatformRepository';
import { SyncEngineService } from './services/syncEngineService';
import { TripService, parseTripSubmission } from './services/tripService';
import {
  CohortService,
  bandOfScore,
  statusOfReports,
} from './services/cohortService';
import type { CohortTripSample } from './domain/cohort';

const ANALYTICS = {
  totalDiagnostics: 3,
  totalFaults: 0,
  criticalCount: 0,
  warningCount: 0,
  infoCount: 0,
  distinctCodes: [] as string[],
};

const trip = (l100: number, km = 20, avgSpeed = 40, maxSpeed = 90): CohortTripSample => ({
  distanceKm: km,
  avgSpeedKph: avgSpeed,
  maxSpeedKph: maxSpeed,
  fuelLitres: (l100 * km) / 100,
});

/** A cohort with peers that all drive economically and stay healthy. */
async function seededCohort(): Promise<{ cohorts: CohortService; id: string }> {
  const cohorts = new CohortService(new MemoryPlatformRepository());
  const id = cohorts.idFor('Mitsubishi', 'Lancer', 2012);
  for (let i = 0; i < 6; i++) await cohorts.registerVehicle(id);
  for (let i = 0; i < 30; i++) {
    await cohorts.recordDiagnostic(id, [], 0, {
      healthScore: 100, healthBand: 'EXCELLENT', status: 'OK',
    });
  }
  for (let i = 0; i < 30; i++) await cohorts.recordTrip(id, trip(8, 20, 40, 90));
  return { cohorts, id };
}

test('a sick, thirsty car is rated worse than its peers on every axis', async () => {
  const { cohorts, id } = await seededCohort();

  // The car itself: 3 critical scans and 3 thirsty trips, all recorded in
  // the cohort too (as the live system does) and then subtracted.
  for (let i = 0; i < 3; i++) {
    await cohorts.recordDiagnostic(id, ['P0301'], 1, {
      healthScore: 55, healthBand: 'NEEDS_ATTENTION', status: 'CRITICAL',
    });
  }
  const own = [trip(14), trip(14), trip(14)];
  for (const t of own) await cohorts.recordTrip(id, t);

  const cmp = await cohorts.compare(
    id,
    { ...ANALYTICS, totalFaults: 3, criticalCount: 3, distinctCodes: ['P0301'] },
    {
      codeCounts: { P0301: 3 },
      scanCount: 3,
      healthScores: [55, 55, 55],
      statuses: ['CRITICAL', 'CRITICAL', 'CRITICAL'],
      trips: own,
    },
  );

  assert.equal(cmp.available, true);
  assert.equal(cmp.health?.available, true);
  assert.equal(cmp.health?.verdict, 'WORSE');
  assert.equal(cmp.health?.cohortAvgScore, 100); // peers only: self removed
  assert.equal(cmp.health?.vehicleAvgScore, 55);

  assert.equal(cmp.status?.verdict, 'WORSE');
  assert.equal(cmp.status?.vehicleCriticalShare, 1);
  assert.equal(cmp.status?.cohortCriticalShare, 0);

  assert.equal(cmp.fuel?.available, true);
  assert.equal(cmp.fuel?.verdict, 'WORSE');
  assert.equal(cmp.fuel?.vehicleLPer100km, 14);
  assert.equal(cmp.fuel?.cohortLPer100km, 8); // peers only
  assert.equal(cmp.fuel?.differenceRatio, 0.75);
  assert.equal(cmp.fuel?.approxBetterThanPercent, 0); // no peer burns more

  assert.ok(cmp.overallAr?.includes('الاستهلاك: أعلى'));
  assert.ok(cmp.overallAr?.includes('الصحة: أقل'));
});

test('a healthy, frugal car is rated better than its peers', async () => {
  const { cohorts, id } = await seededCohort();
  const own = [trip(6), trip(6), trip(6)];
  for (const t of own) await cohorts.recordTrip(id, t);
  for (let i = 0; i < 3; i++) {
    await cohorts.recordDiagnostic(id, [], 0, {
      healthScore: 100, healthBand: 'EXCELLENT', status: 'OK',
    });
  }
  const cmp = await cohorts.compare(id, ANALYTICS, {
    codeCounts: {},
    scanCount: 3,
    healthScores: [100, 100, 100],
    statuses: ['OK', 'OK', 'OK'],
    trips: own,
  });
  assert.equal(cmp.fuel?.verdict, 'BETTER');
  assert.equal(cmp.fuel?.approxBetterThanPercent, 100); // all peers burn more
  assert.equal(cmp.health?.verdict, 'SIMILAR');
  assert.equal(cmp.status?.verdict, 'SIMILAR');
});

test('driving style is compared, with neutral wording', async () => {
  const { cohorts, id } = await seededCohort();
  const own = [trip(8, 20, 70, 150), trip(8, 20, 70, 150)];
  for (const t of own) await cohorts.recordTrip(id, t);
  const cmp = await cohorts.compare(id, ANALYTICS, {
    codeCounts: {}, scanCount: 3, healthScores: [100], statuses: ['OK'], trips: own,
  });
  assert.equal(cmp.driving?.available, true);
  assert.equal(cmp.driving?.verdict, 'HIGHER');
  assert.equal(cmp.driving?.cohortAvgSpeedKph, 40);
  assert.equal(cmp.driving?.vehicleAvgSpeedKph, 70);
  assert.equal(cmp.driving?.vehicleMaxSpeedKph, 150);
  assert.ok(cmp.overallAr?.includes('القيادة: أسرع'));
});

test('fuel and driving refuse when the cohort has too few trips', async () => {
  const cohorts = new CohortService(new MemoryPlatformRepository());
  const id = cohorts.idFor('Kia', 'Cerato', 2018);
  for (let i = 0; i < 6; i++) await cohorts.registerVehicle(id);
  for (let i = 0; i < 25; i++) {
    await cohorts.recordDiagnostic(id, [], 0, {
      healthScore: 100, healthBand: 'EXCELLENT', status: 'OK',
    });
  }
  for (let i = 0; i < 5; i++) await cohorts.recordTrip(id, trip(8)); // < 20
  const own = [trip(9)];
  await cohorts.recordTrip(id, own[0]!);

  const cmp = await cohorts.compare(id, ANALYTICS, {
    codeCounts: {}, scanCount: 3, healthScores: [100], statuses: ['OK'], trips: own,
  });
  assert.equal(cmp.available, true); // faults/health still compared
  assert.equal(cmp.health?.available, true);
  assert.equal(cmp.fuel?.available, false);
  assert.equal(cmp.fuel?.verdict, null);
  assert.ok((cmp.fuel?.reasonAr ?? '').length > 0);
  assert.equal(cmp.driving?.available, false);
});

test('a car with no fuel trips of its own is not given a fuel rating', async () => {
  const { cohorts, id } = await seededCohort();
  const cmp = await cohorts.compare(id, ANALYTICS, {
    codeCounts: {}, scanCount: 3, healthScores: [100], statuses: ['OK'], trips: [],
  });
  assert.equal(cmp.fuel?.available, false);
  assert.equal(cmp.driving?.available, false);
  assert.equal(cmp.health?.available, true);
});

test('sampleFromTrip drops short trips and implausible fuel figures', () => {
  assert.equal(
    CohortService.sampleFromTrip({
      distanceKm: 0.8, avgSpeedKph: 30, maxSpeedKph: 50, fuelUsedL: 0.1,
    }),
    null,
  );
  assert.equal(
    CohortService.sampleFromTrip({
      distanceKm: null, avgSpeedKph: 30, maxSpeedKph: 50, fuelUsedL: 1,
    }),
    null,
  );
  // 40 L over 10 km = 400 L/100 km: a sensor glitch. The trip stays for
  // driving stats, but its fuel figure is dropped.
  const glitch = CohortService.sampleFromTrip({
    distanceKm: 10, avgSpeedKph: 30, maxSpeedKph: 50, fuelUsedL: 40,
  });
  assert.equal(glitch?.fuelLitres, null);
  assert.equal(glitch?.avgSpeedKph, 30);
  const good = CohortService.sampleFromTrip({
    distanceKm: 20, avgSpeedKph: 30, maxSpeedKph: 50, fuelUsedL: 1.6,
  });
  assert.equal(good?.fuelLitres, 1.6);
  // no fuel measured at all
  const none = CohortService.sampleFromTrip({
    distanceKm: 20, avgSpeedKph: 30, maxSpeedKph: 50, fuelUsedL: null,
  });
  assert.equal(none?.fuelLitres, null);
});

test('status and band helpers use known severities only', () => {
  assert.equal(statusOfReports([]), 'OK');
  assert.equal(statusOfReports([{ severity: 'WARNING' }]), 'WARNING');
  assert.equal(
    statusOfReports([{ severity: 'WARNING' }, { severity: 'CRITICAL' }]),
    'CRITICAL',
  );
  // an unreviewed CRITICAL does not make the car "critical"
  assert.equal(
    statusOfReports([{ severity: 'CRITICAL', severityKnown: false }]),
    'OK',
  );
  assert.equal(bandOfScore(90), 'EXCELLENT');
  assert.equal(bandOfScore(75), 'GOOD');
  assert.equal(bandOfScore(60), 'NEEDS_ATTENTION');
  assert.equal(bandOfScore(10), 'CRITICAL');
});

// ---------------- trip ingest feeds the cohort ----------------

function tripBody(clientTripId: string, extra: Record<string, unknown> = {}) {
  return {
    clientTripId,
    startedAt: '2026-12-04T08:00:00.000Z',
    endedAt: '2026-12-04T08:30:00.000Z',
    distanceKm: 20,
    maxSpeedKph: 90,
    avgSpeedKph: 40,
    dtcCodes: [],
    ...extra,
  };
}

test('trip upload accepts fuel fields and rejects an unknown method', () => {
  const ok = parseTripSubmission(
    tripBody('t-fuel-1', { fuelUsedL: 1.8, fuelMethod: 'mass_air_flow' }),
  );
  assert.equal(ok.fuelUsedL, 1.8);
  assert.equal(ok.fuelMethod, 'mass_air_flow');
  // old apps send neither
  const legacy = parseTripSubmission(tripBody('t-legacy-1'));
  assert.equal(legacy.fuelUsedL, null);
  assert.equal(legacy.fuelMethod, null);
  assert.throws(() =>
    parseTripSubmission(tripBody('t-bad-1', { fuelMethod: 'guess' })),
  );
  assert.throws(() =>
    parseTripSubmission(tripBody('t-neg-1', { fuelUsedL: -2 })),
  );
});

test('a new trip joins its cohort once; a retried upload does not double count', async () => {
  const repo = new MemoryPlatformRepository();
  const cohorts = new CohortService(repo);
  const trips = new TripService(repo, new SyncEngineService(repo), cohorts, repo);

  await repo.createVehicle({
    vehicleId: 'veh-1', ownerUid: 'u1', make: 'Mitsubishi', model: 'Lancer',
    year: 2012, vin: null, createdAt: '2026-12-04T00:00:00.000Z',
  });
  await repo.saveVehicleToken({
    token: 'vt_test_cohort_1', vehicleId: 'veh-1', ownerUid: 'u1',
    createdAt: '2026-12-04T00:00:00.000Z', revokedAt: null,
  });

  const sub = parseTripSubmission(
    tripBody('t-cohort-1', { fuelUsedL: 1.6, fuelMethod: 'mass_air_flow' }),
  );
  const first = await trips.ingest('vt_test_cohort_1', sub);
  const again = await trips.ingest('vt_test_cohort_1', sub);
  assert.equal(first.duplicate, false);
  assert.equal(again.duplicate, true);

  const stats = await repo.getCohortStats(cohorts.idFor('Mitsubishi', 'Lancer', 2012));
  assert.equal(stats?.tripCount, 1);
  assert.equal(stats?.fuelTripCount, 1);
  assert.equal(stats?.fuelKmSum, 20);
  assert.equal(stats?.fuelLitresSum, 1.6);
  assert.equal(stats?.avgSpeedSum, 40);
  assert.equal(stats?.fuelHistogram.f2, 1); // 8 L/100 km -> 7..9 bucket
});

test('an unregistered token still stores its trip but feeds no cohort', async () => {
  const repo = new MemoryPlatformRepository();
  const cohorts = new CohortService(repo);
  const trips = new TripService(repo, new SyncEngineService(repo), cohorts, repo);
  const r = await trips.ingest(
    'vt_legacy_token_1',
    parseTripSubmission(tripBody('t-legacy-2', { fuelUsedL: 1.6 })),
  );
  assert.equal(r.duplicate, false);
  assert.equal(await repo.getCohortStats('anything'), null);
});
