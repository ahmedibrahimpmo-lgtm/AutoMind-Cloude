/**
 * src/highlights.test.ts
 * REQ-HIGHLIGHT: trends are claimed only on enough evidence, say what
 * changed in the driver's three languages, carry the numbers behind
 * them, and come back from POST /today.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';

import { HighlightsService } from './services/highlightsService';
import type { ReadingRecord } from './domain/reading';
import type { TripRecord } from './domain/trip';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-01T08:00:00Z');
const svc = new HighlightsService();

function reading(daysAgo: number, rest: number | null, health: number | null = null): ReadingRecord {
  const at = new Date(NOW - daysAgo * DAY).toISOString();
  return {
    readingId: `r${daysAgo}`, vehicleToken: 'vt', at,
    batteryVolts: null, restVolts: rest, rpm: null, coolantC: null, healthScore: health,
  };
}

function trip(daysAgo: number, km: number, brakes: number, fuelL: number | null = null): TripRecord {
  const end = NOW - daysAgo * DAY;
  return {
    tripId: `t${daysAgo}`, vehicleToken: 'vt', recordedAt: new Date(end).toISOString(),
    clientTripId: `c${daysAgo}`, startedAt: new Date(end - 30 * 60_000).toISOString(),
    endedAt: new Date(end).toISOString(), distanceKm: km, startOdometerKm: null, endOdometerKm: null,
    maxSpeedKph: null, avgSpeedKph: null, fuelUsedL: fuelL, fuelMethod: fuelL === null ? null : 'maf',
    dtcCodes: [],
    drivingEvents: { highRpmSeconds: 0, harshBrakes: brakes, harshAccels: 0, idleSeconds: 0, maxCoolantC: 90 },
  };
}

test('battery at rest falling for weeks → WATCH, with the series and both values', () => {
  const readings = [21, 18, 14, 10, 7, 3, 1].map((d, i) => reading(d, 12.7 - i * 0.05));
  const out = svc.build({ readings, trips: [], now: NOW });
  const b = out.find((h) => h.key === 'BATTERY_REST');
  assert.ok(b);
  assert.equal(b.level, 'WATCH');
  assert.equal(b.unit, 'V');
  assert.equal(b.series.length, 7);
  assert.match(b.textEg, /نازل بقاله \d أسابيع/);
  assert.match(b.textEn, /from 12\.\d to 12\.\d V/);
});

test('battery below 12.2 V at rest → BAD, listed first', () => {
  const readings = [20, 15, 10, 5, 1].map((d, i) => reading(d, 12.5 - i * 0.1, 80 + i * 3));
  const out = svc.build({ readings, trips: [], now: NOW });
  assert.equal(out[0]!.key, 'BATTERY_REST');
  assert.equal(out[0]!.level, 'BAD');
});

test('thin evidence claims nothing: too few points, or too few days', () => {
  assert.deepEqual(svc.build({ readings: [3, 2, 1].map((d) => reading(d, 12.0)), trips: [], now: NOW }), []);
  const sameWeek = [5, 4, 3, 2, 1].map((d, i) => reading(d, 12.8 - i * 0.2));
  assert.equal(svc.build({ readings: sameWeek, trips: [], now: NOW }).length, 0);
});

test('a steady battery says nothing; health up 5+ points is GOOD', () => {
  const readings = [22, 17, 12, 8, 4, 1].map((d, i) => reading(d, 12.6, 78 + i * 2));
  const out = svc.build({ readings, trips: [], now: NOW });
  assert.equal(out.find((h) => h.key === 'BATTERY_REST'), undefined);
  const h = out.find((x) => x.key === 'HEALTH');
  assert.ok(h);
  assert.equal(h.level, 'GOOD');
  assert.match(h.textEn, /improved by \d+ points/);
});

test('calmer driving this week → GOOD with the percentage', () => {
  const trips = [trip(20, 30, 6), trip(14, 30, 6), trip(10, 30, 6), trip(3, 30, 2), trip(1, 30, 1)];
  const d = svc.build({ readings: [], trips, now: NOW }).find((h) => h.key === 'DRIVING');
  assert.ok(d);
  assert.equal(d.level, 'GOOD');
  assert.match(d.textEg, /قلّوا \d+%/);
});

test('fuel use rising → WATCH; old trips (>30 days) are ignored', () => {
  const trips = [trip(45, 50, 0, 2), trip(25, 50, 0, 3.5), trip(20, 50, 0, 3.6), trip(10, 50, 0, 4.2), trip(2, 50, 0, 4.4)];
  const f = svc.build({ readings: [], trips, now: NOW }).find((h) => h.key === 'FUEL');
  assert.ok(f);
  assert.equal(f.level, 'WATCH');
  assert.equal(f.series.length, 4);
});

test('POST /today stores the check and returns highlights', async () => {
  process.env.STORAGE_DRIVER = 'memory';
  process.env.AUTH_MODE = 'apikey';
  process.env.AUTOMIND_API_KEY = 'test-key-1234567890';
  delete process.env.NODE_ENV;
  const { createApp } = await import('./app');
  const server = createApp().listen(0);
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const headers = { authorization: 'Bearer test-key-1234567890', 'content-type': 'application/json' };
    const reg = await fetch(`${base}/v1/vehicles`, {
      method: 'POST', headers, body: JSON.stringify({ make: 'Mitsubishi', model: 'Lancer', year: 2011 }),
    });
    const token = ((await reg.json()) as { vehicleToken: string }).vehicleToken;
    const res = await fetch(`${base}/v1/vehicles/${token}/today`, {
      method: 'POST', headers, body: JSON.stringify({ live: { batteryVolts: 14.1, restVolts: 12.5, rpm: 780, coolantC: 88 } }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { today: { highlights: unknown[] } };
    assert.ok(Array.isArray(body.today.highlights));
    // One check is not a trend.
    assert.equal(body.today.highlights.length, 0);
  } finally {
    server.close();
  }
});
