/**
 * src/observations.test.ts
 * REQ-OBS-001: expert findings from gateway observations.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { adviseObservations, parseObservations } from './services/observationAdvisor';

test('misfire concentrated in one cylinder points at that cylinder', () => {
  const f = adviseObservations(
    parseObservations({ misfire: [{ cylinder: 1, count: 47 }, { cylinder: 2, count: 3 }] }),
    ['P0301'],
  );
  const m = f.find((x) => x.kind === 'misfire');
  assert.ok(m);
  assert.match(m.titleAr, /السلندر 1/);
  assert.equal(m.severity, 'critical');
  assert.ok(f.some((x) => x.titleAr.includes('الكتاليست')));
});

test('misfire spread over cylinders points at a shared cause', () => {
  const f = adviseObservations(
    parseObservations({
      misfire: [
        { cylinder: 1, count: 6 }, { cylinder: 2, count: 5 },
        { cylinder: 3, count: 7 }, { cylinder: 4, count: 4 },
      ],
    }),
    ['P0300'],
  );
  assert.match(f[0]!.titleAr, /موزّع/);
});

test('freeze frame: conditions, cold engine, lean trims', () => {
  const f = adviseObservations(
    parseObservations({
      freezeFrame: { dtc: 'P0171', values: { '0C': 780, '0D': 0, '04': 22, '05': 41, '06': 9, '07': 16 } },
    }),
    ['P0171'],
  );
  const ff = f.find((x) => x.kind === 'freeze_frame');
  assert.ok(ff);
  assert.match(ff.titleAr, /P0171/);
  assert.match(ff.detailAr, /بارد/);
  const trim = f.find((x) => x.kind === 'fuel_trim');
  assert.ok(trim);
  assert.match(trim.titleAr, /فقير/);
});

test('pending codes already stored are not repeated', () => {
  const f = adviseObservations(
    parseObservations({ pendingCodes: ['P0301', 'P0302'] }),
    ['P0301'],
  );
  const p = f.find((x) => x.kind === 'pending');
  assert.ok(p);
  assert.match(p.titleAr, /P0302/);
  assert.doesNotMatch(p.titleAr, /P0301/);
});

test('permanent code no longer stored = repair not yet verified', () => {
  const f = adviseObservations(parseObservations({ permanentCodes: ['P0420'] }), []);
  assert.equal(f[0]!.kind, 'permanent');
});

test('readiness incomplete names the monitors', () => {
  const f = adviseObservations(
    parseObservations({ readiness: { total: 8, incomplete: 2, incompleteMonitors: ['catalyst', 'o2'] } }),
    [],
  );
  assert.match(f[0]!.titleAr, /2 من 8/);
  assert.match(f[0]!.detailAr, /الكتاليست/);
});

test('malformed observations are dropped, never thrown', () => {
  assert.deepEqual(adviseObservations(parseObservations('nope'), []), []);
  assert.deepEqual(
    adviseObservations(
      parseObservations({ pendingCodes: ['XX', 3], misfire: [{ cylinder: 'a' }], freezeFrame: 7 }),
      [],
    ),
    [],
  );
  assert.deepEqual(adviseObservations(undefined, ['P0301']), []);
});
