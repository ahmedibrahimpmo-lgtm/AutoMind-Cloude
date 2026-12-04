/**
 * src/firestoreCohort.test.ts
 *
 * Regression: Firestore's set(data, {merge:true}) reads a dotted key such
 * as "histogram.h1" as ONE literal field name (only update() treats it as
 * a path). The live database showed exactly that: fields named
 * "histogram.h1", "codeFrequency.P0301" ... with the real maps empty, so
 * every histogram and every code-frequency read back as zero. Cohort
 * writes must therefore send NESTED objects.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FirestorePlatformRepository } from './repositories/firestorePlatformRepository';

interface Captured {
  readonly data: Record<string, unknown>;
  readonly opts: unknown;
}

function repoWithFakeDb(): { repo: FirestorePlatformRepository; sets: Captured[] } {
  const sets: Captured[] = [];
  const fakeDb = {
    collection: () => ({
      doc: () => ({
        set: async (data: Record<string, unknown>, opts: unknown) => {
          sets.push({ data, opts });
        },
      }),
    }),
  };
  const repo = Object.create(
    FirestorePlatformRepository.prototype,
  ) as FirestorePlatformRepository;
  (repo as unknown as { db: unknown }).db = fakeDb;
  return { repo, sets };
}

function assertNoDottedKeys(data: Record<string, unknown>): void {
  for (const key of Object.keys(data)) {
    assert.ok(!key.includes('.'), `dotted key would be a literal field: ${key}`);
  }
}

test('a diagnostic writes histogram, codes, health and status as nested maps', async () => {
  const { repo, sets } = repoWithFakeDb();
  await repo.recordCohortDiagnostic('lancer', ['P0301', 'P0420'], 1, 'h2', {
    healthScore: 75,
    healthBand: 'NEEDS_ATTENTION',
    status: 'CRITICAL',
  });
  const { data, opts } = sets[0]!;
  assert.deepEqual(opts, { merge: true });
  assertNoDottedKeys(data);
  assert.deepEqual(Object.keys(data.histogram as object), ['h2']);
  assert.deepEqual(Object.keys(data.codeFrequency as object).sort(), ['P0301', 'P0420']);
  assert.deepEqual(Object.keys(data.healthBands as object), ['NEEDS_ATTENTION']);
  assert.deepEqual(Object.keys(data.statusCounts as object), ['CRITICAL']);
});

test('a clean scan writes no empty codeFrequency map', async () => {
  const { repo, sets } = repoWithFakeDb();
  await repo.recordCohortDiagnostic('lancer', [], 0, 'h0');
  const { data } = sets[0]!;
  assertNoDottedKeys(data);
  assert.equal('codeFrequency' in data, false);
  assert.equal('healthBands' in data, false); // no health extra supplied
});

test('a trip writes its fuel bucket as a nested map', async () => {
  const { repo, sets } = repoWithFakeDb();
  await repo.recordCohortTrip('lancer', {
    distanceKm: 12.5,
    avgSpeedKph: 42,
    maxSpeedKph: 80,
    fuelLitres: 1.1, // 8.8 L/100 km -> bucket f2
  });
  const { data, opts } = sets[0]!;
  assert.deepEqual(opts, { merge: true });
  assertNoDottedKeys(data);
  assert.deepEqual(Object.keys(data.fuelHistogram as object), ['f2']);
});

test('a trip without fuel leaves the fuel aggregates untouched', async () => {
  const { repo, sets } = repoWithFakeDb();
  await repo.recordCohortTrip('lancer', {
    distanceKm: 12.5, avgSpeedKph: 42, maxSpeedKph: 80, fuelLitres: null,
  });
  const { data } = sets[0]!;
  assert.equal('fuelHistogram' in data, false);
  assert.equal('fuelTripCount' in data, false);
});
