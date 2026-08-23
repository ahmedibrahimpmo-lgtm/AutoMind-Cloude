/**
 * src/ecosystem.test.ts
 * Tests for the modules added from the ecosystem diagrams:
 * Trips, Maintenance, Rate limiting, Intrusion detection.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MemoryPlatformRepository } from './repositories/memoryPlatformRepository';
import { SyncEngineService } from './services/syncEngineService';
import { TripService, parseTripSubmission } from './services/tripService';
import { MaintenanceService } from './services/maintenanceService';
import { RateLimiter, IntrusionDetector } from './platform/security';

function tripBody(clientTripId: string): Record<string, unknown> {
  return {
    clientTripId,
    startedAt: '2026-07-18T08:00:00.000Z',
    endedAt: '2026-07-18T08:45:00.000Z',
    distanceKm: 32.5,
    startOdometerKm: 120_000,
    endOdometerKm: 120_032,
    maxSpeedKph: 95,
    avgSpeedKph: 44,
    dtcCodes: ['P0301'],
  };
}

// ---------------- Trips ----------------

test('trip ingestion is idempotent: same clientTripId never duplicates', async () => {
  const repo = new MemoryPlatformRepository();
  const trips = new TripService(repo, new SyncEngineService(repo));
  const sub = parseTripSubmission(tripBody('trip-abc-1'));

  const first = await trips.ingest('vt_x', sub);
  const second = await trips.ingest('vt_x', sub);
  const third = await trips.ingest('vt_x', sub);

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(third.duplicate, true);
  assert.equal((await trips.list('vt_x', 10)).length, 1);
});

test('trip validation rejects impossible odometer and time ranges', () => {
  assert.throws(
    () => parseTripSubmission({ ...tripBody('trip-2'), endOdometerKm: 100 }),
    /endOdometerKm/,
  );
  assert.throws(
    () =>
      parseTripSubmission({
        ...tripBody('trip-3'),
        endedAt: '2026-07-18T07:00:00.000Z',
      }),
    /must not precede/,
  );
  assert.throws(
    () => parseTripSubmission({ ...tripBody('trip-4'), dtcCodes: ['NOPE'] }),
    /Malformed DTC/,
  );
});

test('a recorded trip lands in the vehicle change feed', async () => {
  const repo = new MemoryPlatformRepository();
  const sync = new SyncEngineService(repo);
  const trips = new TripService(repo, sync);
  await trips.ingest('vt_feed', parseTripSubmission(tripBody('trip-5')));

  const page = await sync.changesSince('vt_feed', 0, 10);
  assert.equal(page.changes.length, 1);
  assert.equal(page.changes[0]?.payload.event, 'TRIP_RECORDED');
});

// ---------------- Maintenance ----------------

test('maintenance: overdue when past interval, no fabricated OK', async () => {
  const repo = new MemoryPlatformRepository();
  const m = new MaintenanceService(repo);

  // Oil changed at 100,000 km; interval 10,000; now at 111,000 -> OVERDUE.
  await m.recordService('veh1', 'oil_change', 100_000, '2026-01-01', null);
  const items = await m.upcoming('veh1', 111_000);

  const oil = items.find((i) => i.task.taskId === 'oil_change');
  assert.equal(oil?.state, 'OVERDUE');
  assert.equal(oil?.remainingKm, -1_000);

  // A task with no record is UNKNOWN, never OK.
  const plugs = items.find((i) => i.task.taskId === 'spark_plugs');
  assert.equal(plugs?.state, 'UNKNOWN');
});

test('maintenance: DUE_SOON inside the 1000 km window', async () => {
  const repo = new MemoryPlatformRepository();
  const m = new MaintenanceService(repo);
  await m.recordService('veh2', 'oil_change', 100_000, '2026-07-01', null);
  const items = await m.upcoming('veh2', 109_500);
  const oil = items.find((i) => i.task.taskId === 'oil_change');
  assert.equal(oil?.state, 'DUE_SOON');
  assert.equal(oil?.remainingKm, 500);
});

test('maintenance rejects an unknown task id', async () => {
  const m = new MaintenanceService(new MemoryPlatformRepository());
  await assert.rejects(
    () => m.recordService('veh3', 'flux_capacitor', 1, '2026-07-18', null),
    /Unknown taskId/,
  );
});

test('every generic task is flagged as guidance, not a factory schedule', () => {
  const m = new MaintenanceService(new MemoryPlatformRepository());
  assert.ok(m.tasks.length >= 6);
  assert.ok(m.tasks.every((t) => t.genericGuidance === true));
});

// ---------------- Security services ----------------

test('rate limiter allows a burst up to capacity then blocks', () => {
  const limiter = new RateLimiter(5);
  let allowed = 0;
  for (let i = 0; i < 8; i++) {
    if (limiter.check('user-1').allowed) allowed++;
  }
  assert.equal(allowed, 5);
  // A different key has its own budget.
  assert.equal(limiter.check('user-2').allowed, true);
});

test('intrusion detector blocks an IP after repeated auth failures', () => {
  const ids = new IntrusionDetector(3, 60_000, 60_000);
  assert.equal(ids.isBlocked('1.2.3.4'), false);
  ids.reportAuthFailure('1.2.3.4');
  ids.reportAuthFailure('1.2.3.4');
  assert.equal(ids.isBlocked('1.2.3.4'), false);
  ids.reportAuthFailure('1.2.3.4');
  assert.equal(ids.isBlocked('1.2.3.4'), true);
  // Other IPs unaffected.
  assert.equal(ids.isBlocked('5.6.7.8'), false);
});

test('a successful auth clears the failure counter', () => {
  const ids = new IntrusionDetector(3, 60_000, 60_000);
  ids.reportAuthFailure('9.9.9.9');
  ids.reportAuthFailure('9.9.9.9');
  ids.reportAuthSuccess('9.9.9.9');
  ids.reportAuthFailure('9.9.9.9');
  assert.equal(ids.isBlocked('9.9.9.9'), false);
});

// ---------------- Health score + cohorts (REQ-HEALTH/COHORT) ----------------

import { HealthScoreService } from './services/healthScoreService';
import { CohortService } from './services/cohortService';
import type { DiagnosisReport } from './domain/types';

function report(code: string, severity: DiagnosisReport['severity'], known = true): DiagnosisReport {
  return {
    code, title_ar: 't', description_ar: 'd', severity,
    recommendedAction_ar: 'a', inferred: false, system: 'powertrain',
    severityKnown: known,
  };
}

test('band is capped: active known-critical can never be GOOD', () => {
  const s = new HealthScoreService().compute([report('P0301', 'CRITICAL')], [], null);
  assert.equal(s.score, 75); // arithmetic says GOOD...
  assert.equal(s.band, 'NEEDS_ATTENTION'); // ...safety cap says no
});

test('missing maintenance history is a note, not a confidence collapse', () => {
  const scorer = new HealthScoreService();
  const unknownItems = Array.from({ length: 8 }, (_, i) => ({
    task: { taskId: `t${i}`, nameAr: 'x', intervalKm: 1, intervalMonths: 1, genericGuidance: true },
    state: 'UNKNOWN' as const, lastServiceAtKm: null, lastServiceAtDate: null,
    remainingKm: null, remainingDays: null, noteAr: '',
  }));
  const s = scorer.compute([report('P0301', 'CRITICAL')], unknownItems, null);
  assert.equal(s.confidence, 1); // fault data is fully verified
  assert.ok(s.confidenceNoteAr?.includes('سجل الصيانة'));
});

test('cohort comparison excludes the vehicle itself from the peer side', async () => {
  const repo = new MemoryPlatformRepository();
  const cohorts = new CohortService(repo);
  const id = cohorts.idFor('Mitsubishi', 'Lancer', 2011);

  for (let i = 0; i < 6; i++) await cohorts.registerVehicle(id);
  // 5 peers: 4 clean scans each (20 clean scans)
  for (let i = 0; i < 20; i++) await cohorts.recordDiagnostic(id, [], 0);
  // the sick car: 3 scans, P0301 every time
  for (let i = 0; i < 3; i++) await cohorts.recordDiagnostic(id, ['P0301'], 1);

  const cmp = await cohorts.compare(
    id,
    { totalDiagnostics: 3, totalFaults: 3, criticalCount: 3, warningCount: 0, infoCount: 0, distinctCodes: ['P0301'] },
    { codeCounts: { P0301: 3 }, scanCount: 3 },
  );
  assert.equal(cmp.available, true);
  // Peers never threw P0301 -> it must be flagged unusual, not "common".
  assert.deepEqual(cmp.unusualCodes, ['P0301']);
  assert.equal(cmp.cohortAvgFaultsPerScan, 0); // peer average excludes self
});

test('a cohort below minimum sample refuses to compare', async () => {
  const cohorts = new CohortService(new MemoryPlatformRepository());
  const id = cohorts.idFor('Rare', 'Car', 1999);
  await cohorts.registerVehicle(id);
  await cohorts.recordDiagnostic(id, ['P0301'], 1);
  const cmp = await cohorts.compare(id, {
    totalDiagnostics: 1, totalFaults: 1, criticalCount: 1,
    warningCount: 0, infoCount: 0, distinctCodes: ['P0301'],
  });
  assert.equal(cmp.available, false);
  assert.ok(cmp.unavailableReasonAr && cmp.unavailableReasonAr.length > 0);
});
