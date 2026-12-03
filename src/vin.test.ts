/**
 * src/vin.test.ts
 * REQ-VIN-001: VIN → make / model / year.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  VinIdentityService,
  modelYearOf,
  parseConfirmation,
  type FetchFn,
} from './services/vinIdentityService';

const LANCER = 'JA32U2FU1BU900001';

function fakeNhtsa(result: Record<string, string> | null): FetchFn & { calls: number } {
  const f = (async () => {
    f.calls++;
    if (!result) throw new Error('offline');
    return { ok: true, json: async () => ({ Results: [result] }) };
  }) as unknown as FetchFn & { calls: number };
  f.calls = 0;
  return f;
}

test('model year from char 10 with the char-7 cycle rule', () => {
  assert.equal(modelYearOf(LANCER), 2011);
  assert.equal(modelYearOf('1G1JC5444R7252367'), 1994);
});

test('NHTSA names the model of a North-American car', async () => {
  const fetch = fakeNhtsa({
    Make: 'MITSUBISHI', Model: 'Lancer', ModelYear: '2011',
    BodyClass: 'Sedan/Saloon', DisplacementL: '2.0',
  });
  const s = new VinIdentityService(fetch);
  const v = await s.identify(LANCER);
  assert.equal(v.source, 'nhtsa');
  assert.equal(v.make, 'Mitsubishi');
  assert.equal(v.model, 'Lancer');
  assert.equal(v.year, 2011);
  assert.equal(v.body, 'sedan');
  assert.equal(v.engine, '2.0');
  await s.identify(LANCER);
  assert.equal(fetch.calls, 1, 'cached');
});

test('no model from NHTSA: make + year only, never a guess', async () => {
  const s = new VinIdentityService(fakeNhtsa({ Make: '', Model: '', ModelYear: '' }));
  const v = await s.identify(LANCER);
  assert.equal(v.source, 'vin');
  assert.equal(v.make, 'Mitsubishi');
  assert.equal(v.year, 2011);
  assert.equal(v.model, undefined);
});

test('offline: still make + year', async () => {
  const s = new VinIdentityService(fakeNhtsa(null));
  const v = await s.identify(LANCER);
  assert.equal(v.source, 'vin');
  assert.equal(v.model, undefined);
});

test('one confirmation identifies every car of the same pattern', async () => {
  const s = new VinIdentityService(fakeNhtsa(null));
  s.learn(LANCER, { make: 'Mitsubishi', model: 'Lancer Shark', year: 2011, body: 'sedan', engine: '1.6' });
  // Another 2011 Lancer: same chars 1-8 and 10, different serial.
  const other = await s.identify('JA32U2FU5BU912345');
  assert.equal(other.source, 'learned');
  assert.equal(other.model, 'Lancer Shark');
  assert.equal(other.engine, '1.6');
  // Same descriptor, other model year: model learned, year from the VIN.
  const y2012 = await s.identify('JA32U2FU5CU900777');
  assert.equal(y2012.model, 'Lancer Shark');
  assert.equal(y2012.year, 2012);
  // Different descriptor: not affected.
  const outlander = await s.identify('JA4AZ3A35BZ001234');
  assert.notEqual(outlander.source, 'learned');
});

test('invalid VINs are rejected, confirmations validated', async () => {
  const s = new VinIdentityService(null);
  assert.equal((await s.identify('JA32U2FU1BU9000O1')).source, 'none');
  assert.equal(parseConfirmation({ make: 'Kia', model: 'Cerato', year: 2015 })?.model, 'Cerato');
  assert.equal(parseConfirmation({ make: 'Kia', year: 2015 }), null);
  assert.equal(parseConfirmation({ make: 'Kia', model: 'x', year: 1700 }), null);
});
