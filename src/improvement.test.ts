/**
 * src/improvement.test.ts
 * REQ-IMPROVE / REQ-DAILY: every score that is not good comes with a
 * plan, the plan's gain is exactly what the score gives back, and the
 * /today endpoint returns all three scores end to end.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';

import { HealthScoreService } from './services/healthScoreService';
import { DailyScoreService, type LiveReadings } from './services/dailyScoreService';
import { ImprovementService } from './services/improvementService';
import { CONDITION_TIPS, hasSpecificTip, tipForCode } from './domain/improvement';
import type { DiagnosisReport } from './domain/types';
import type { TripRecord } from './domain/trip';
import { parseTripSubmission } from './services/tripService';
import { withEgyptian } from './domain/improvementEgyptian';
import { tipForMaintenance } from './domain/improvement';

const report = (code: string, severity: DiagnosisReport['severity']): DiagnosisReport => ({
  code,
  title_ar: 't',
  description_ar: 'd',
  severity,
  recommendedAction_ar: 'a',
  inferred: false,
  system: 'powertrain',
  severityKnown: true,
});

const NO_LIVE: LiveReadings = { batteryVolts: null, rpm: null, coolantC: null, restVolts: null };

const scorer = new HealthScoreService();
const daily = new DailyScoreService();
const improver = new ImprovementService();

function trip(endedAgoMin: number, minutes: number, km: number, ev: Partial<NonNullable<TripRecord['drivingEvents']>>): TripRecord {
  const end = Date.now() - endedAgoMin * 60_000;
  return {
    tripId: `t${endedAgoMin}`,
    vehicleToken: 'vt',
    recordedAt: new Date(end).toISOString(),
    clientTripId: `c${endedAgoMin}`,
    startedAt: new Date(end - minutes * 60_000).toISOString(),
    endedAt: new Date(end).toISOString(),
    distanceKm: km,
    startOdometerKm: null,
    endOdometerKm: null,
    maxSpeedKph: null,
    avgSpeedKph: null,
    fuelUsedL: null,
    fuelMethod: null,
    dtcCodes: [],
    drivingEvents: {
      highRpmSeconds: 0, harshBrakes: 0, harshAccels: 0, idleSeconds: 0, maxCoolantC: 90,
      ...ev,
    },
  };
}

test('catalogue: exact codes, ranges and a generic fallback', () => {
  assert.match(tipForCode('P0420').titleAr, /الحفّاز/);
  assert.equal(tipForCode('p0304'), tipForCode('P0300')); // misfire range
  assert.equal(tipForCode('P0455'), tipForCode('P0442')); // EVAP range
  assert.ok(hasSpecificTip('P0171'));
  assert.ok(!hasSpecificTip('B1234'));
  assert.ok(tipForCode('B1234').steps.length >= 2);
  // Every plan has bilingual text and at least one step.
  for (const t of [...Object.values(CONDITION_TIPS), tipForCode('P0420'), tipForCode('P0101')]) {
    assert.ok(t.titleAr && t.titleEn && t.meaningAr && t.meaningEn && t.verifyAr && t.verifyEn);
    assert.ok(t.steps.length >= 1);
    for (const s of t.steps) assert.ok(s.ar && s.en && s.detailAr && s.detailEn);
  }
});

test('healthy car: everything good, no plans, ready verdict', () => {
  const health = scorer.compute([], [], null);
  const readiness = daily.readiness([], [], { batteryVolts: 14.1, rpm: 800, coolantC: 90, restVolts: 12.6 });
  const strain = daily.strain([trip(30, 30, 20, {})]);
  const r = improver.build(health, [], [], readiness, strain);
  assert.equal(readiness.score, 100);
  assert.equal(readiness.level, 'GOOD');
  assert.equal(strain.score, 0);
  assert.equal(r.plans.length, 0);
  assert.equal(r.healthAfterFixes, 100);
  assert.equal(daily.verdict(health, readiness, strain, null).level, 'GOOD');
});

test('fault plans: gain equals the health deduction, critical first', () => {
  const reports = [report('P0420', 'WARNING'), report('P0301', 'CRITICAL')];
  const health = scorer.compute(reports, [], null);
  assert.equal(health.score, 100 - 8 - 25);
  const readiness = daily.readiness(reports, [], NO_LIVE);
  const strain = daily.strain([]);
  const { plans, healthAfterFixes } = improver.build(health, reports, [], readiness, strain);

  assert.equal(plans[0]!.id, 'fault:P0301');
  assert.equal(plans[0]!.level, 'BAD');
  assert.equal(plans[0]!.gain, 25);
  const cat = plans.find((p) => p.id === 'fault:P0420')!;
  assert.equal(cat.gain, 8);
  assert.equal(cat.area, 'HEALTH');
  assert.equal(healthAfterFixes, 100);
  // Priorities are 1..n in order.
  assert.deepEqual(plans.map((p) => p.priority), plans.map((_, i) => i + 1));
});

test('readiness: a critical fault caps it and says do not travel', () => {
  const reports = [report('P0301', 'CRITICAL')];
  const health = scorer.compute(reports, [], null);
  const readiness = daily.readiness(reports, [], { batteryVolts: 14, rpm: 800, coolantC: 90, restVolts: null });
  assert.ok(readiness.score <= 55);
  assert.equal(readiness.level, 'BAD');
  const v = daily.verdict(health, readiness, daily.strain([]), null);
  assert.equal(v.level, 'BAD');
  assert.match(v.ar, /العطل الحرج/);
});

test('readiness: battery and temperature conditions, with honest missing readings', () => {
  const weak = daily.readiness([], [], { batteryVolts: 11.8, rpm: 0, coolantC: 90, restVolts: null });
  assert.deepEqual(weak.issues.map((i) => i.key), ['BATTERY_WEAK']);
  assert.equal(weak.score, 65);

  const charging = daily.readiness([], [], { batteryVolts: 12.6, rpm: 900, coolantC: 109, restVolts: null });
  assert.deepEqual(charging.issues.map((i) => i.key).sort(), ['CHARGING_LOW', 'OVERHEAT']);

  const nothing = daily.readiness([], [], NO_LIVE);
  assert.equal(nothing.score, 100);
  assert.deepEqual(nothing.missing, ['battery', 'coolant']);
});

test('strain: only the last 24 h of trips with events, issues ranked', () => {
  const trips = [
    // 60 min, 30 km: 6 min over 4000 rpm (10%), 6 harsh brakes, 15 min idle
    trip(60, 60, 30, { highRpmSeconds: 360, harshBrakes: 6, idleSeconds: 900 }),
    // older than 24 h: ignored
    trip(60 * 30, 60, 30, { highRpmSeconds: 3000, harshBrakes: 50 }),
  ];
  const s = daily.strain(trips);
  assert.equal(s.trips, 1);
  assert.equal(s.distanceKm, 30);
  const keys = s.issues.map((i) => i.key);
  assert.deepEqual(keys, ['HIGH_RPM', 'HARSH_BRAKING', 'IDLING']);
  assert.equal(s.score, 40 + 16 + 8);
  assert.equal(s.level, 'WATCH');

  const health = scorer.compute([], [], null);
  const readiness = daily.readiness([], [], NO_LIVE);
  const { plans } = improver.build(health, [], [], readiness, s);
  assert.deepEqual(plans.map((p) => p.id), ['cond:HIGH_RPM:strain', 'cond:HARSH_BRAKING:strain', 'cond:IDLING:strain']);
  assert.equal(plans[0]!.gain, 40);
  assert.equal(plans[0]!.area, 'STRAIN');
});

test('strain: no events means no score, not zero', () => {
  const s = daily.strain([{ ...trip(10, 10, 5, {}), drivingEvents: null }]);
  assert.equal(s.score, null);
  assert.equal(s.level, null);
});

test('trip parsing: driving events validated, absent is null', () => {
  const base = {
    clientTripId: 'am-12345', startedAt: '2026-12-04T10:00:00Z', endedAt: '2026-12-04T10:30:00Z',
  };
  assert.equal(parseTripSubmission(base).drivingEvents, null);
  const ok = parseTripSubmission({
    ...base, drivingEvents: { highRpmSeconds: 12.4, harshBrakes: 2, harshAccels: 1, idleSeconds: 60, maxCoolantC: 96 },
  });
  assert.deepEqual(ok.drivingEvents, { highRpmSeconds: 12, harshBrakes: 2, harshAccels: 1, idleSeconds: 60, maxCoolantC: 96 });
  assert.throws(() => parseTripSubmission({ ...base, drivingEvents: { harshBrakes: -1 } }), /harshBrakes/);
});

test('POST /v1/vehicles/:token/today end to end', async () => {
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
    assert.equal(reg.status, 201);
    const token = ((await reg.json()) as { vehicleToken: string }).vehicleToken;

    const now = Date.now();
    const t = await fetch(`${base}/v1/trips`, {
      method: 'POST', headers, body: JSON.stringify({
        vehicleToken: token, clientTripId: 'am-today-1',
        startedAt: new Date(now - 40 * 60_000).toISOString(), endedAt: new Date(now - 5 * 60_000).toISOString(),
        distanceKm: 20, drivingEvents: { highRpmSeconds: 300, harshBrakes: 4, harshAccels: 0, idleSeconds: 60, maxCoolantC: 95 },
      }),
    });
    assert.equal(t.status, 201);

    const res = await fetch(`${base}/v1/vehicles/${token}/today`, {
      method: 'POST', headers, body: JSON.stringify({ live: { batteryVolts: 11.9, rpm: 0, coolantC: 30 } }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      health: { score: number };
      today: {
        verdict: { ar: string; en: string; level: string };
        health: { score: number; level: string; afterFixes: number };
        readiness: { score: number; issues: { key: string }[] };
        strain: { score: number | null; trips: number };
        improvements: { id: string; area: string; steps: unknown[] }[];
      };
    };
    assert.equal(body.today.health.score, body.health.score);
    assert.equal(body.today.readiness.issues[0]!.key, 'BATTERY_WEAK');
    assert.equal(body.today.strain.trips, 1);
    assert.ok((body.today.strain.score ?? 0) > 0);
    const ids = body.today.improvements.map((p) => p.id);
    assert.ok(ids.includes('cond:BATTERY_WEAK'));
    assert.ok(ids.includes('cond:HIGH_RPM:strain'));
    assert.notEqual(body.today.verdict.level, 'GOOD');

    const bad = await fetch(`${base}/v1/vehicles/${token}/today`, {
      method: 'POST', headers, body: JSON.stringify({ live: { batteryVolts: 'x' } }),
    });
    assert.equal(bad.status, 400);

    // GET /health is unchanged by the refactor.
    const h = await fetch(`${base}/v1/vehicles/${token}/health`, { headers });
    assert.equal(h.status, 200);
    assert.equal(((await h.json()) as { today?: unknown }).today, undefined);
  } finally {
    server.close();
  }
});

test('Egyptian: every catalogue plan, step and verdict has its Egyptian copy', () => {
  const codes = ['P0420', 'P0171', 'P0172', 'P0304', 'P0128', 'P0011', 'P0101', 'P0111',
    'P0116', 'P0121', 'P0135', 'P0325', 'P0335', 'P0340', 'P0401', 'P0455', 'P0500',
    'P0505', 'P0562', 'P0700', 'B1234'];
  const entries = [
    ...codes.map((c) => tipForCode(c)),
    ...Object.values(CONDITION_TIPS),
    tipForMaintenance('تغيير الزيت', true, ''),
  ];
  for (const raw of entries) {
    const t = withEgyptian(raw);
    assert.ok(t.titleEg && t.meaningEg && t.verifyEg, `missing Egyptian for: ${t.titleAr}`);
    for (const s of t.steps) assert.ok(s.eg && s.detailEg, `missing Egyptian step: ${s.ar}`);
  }
  assert.match(withEgyptian(tipForCode('P0420')).titleEg!, /الشكمان/);

  // Plans built by the service carry it too, and the verdict speaks Egyptian.
  const reports = [report('P0420', 'WARNING')];
  const health = scorer.compute(reports, [], null);
  const readiness = daily.readiness(reports, [], { ...NO_LIVE, batteryVolts: 11.8, rpm: 0 });
  const strain = daily.strain([]);
  const { plans } = improver.build(health, reports, [], readiness, strain);
  assert.ok(plans[0]!.titleEg);
  assert.equal(plans[0]!.id, 'fault:P0420');
  const v = daily.verdict(health, readiness, strain, { ar: plans[0]!.titleAr, en: plans[0]!.titleEn, eg: plans[0]!.titleEg });
  assert.match(v.eg, /^عربيتك ماشية، والأهم دلوقتي: الشكمان/);
  assert.equal(daily.verdict(scorer.compute([], [], null), daily.readiness([], [], NO_LIVE), strain, null).eg, 'عربيتك جاهزة للطريق.');
});
