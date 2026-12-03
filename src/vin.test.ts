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

test('model year outside North America: newest past cycle, not char 7', () => {
  const now = new Date('2026-12-03');
  assert.equal(modelYearOf('U5YPB815ACL188517', now), 2012); // Kia EU, was 1982
  assert.equal(modelYearOf('LSJWS4397SZ258079', now), 2025); // MG, was 1995
  assert.equal(modelYearOf('JMBLNCS9W7U000911', now), 2007); // Lancer EU, was 2037
  assert.equal(modelYearOf('JA32U2FU7BU035132', now), 2011); // Lancer US
  assert.equal(modelYearOf('1NXBR30E98Z967458', now), 2008); // Corolla US
  assert.equal(modelYearOf('5NMJA3DE1TH723739', now), 2026); // Tucson US
});

test('makers without a year code in Europe give no year', () => {
  const now = new Date('2026-12-03');
  assert.equal(modelYearOf('UU1DJF00873604629', now), undefined); // Logan 2024
  assert.equal(modelYearOf('VF1RFB00X63818407', now), undefined); // Megane 2019
  assert.equal(modelYearOf('ZFA35600006M82338', now), undefined); // Tipo 2019
});

test('no model from NHTSA: its engine / body guesses are dropped', async () => {
  const svc = new VinIdentityService(
    (async () => ({
      ok: true,
      json: async () => ({ Results: [{ Make: 'CHEVROLET', Model: '', ModelYear: '1981', DisplacementL: '3.6' }] }),
    })) as unknown as FetchFn,
  );
  const id = await svc.identify('KL1SF48D9BW100340');
  assert.equal(id.source, 'vin');
  assert.equal(id.make, 'Chevrolet');
  assert.equal(id.engine, undefined);
  assert.equal(id.year, 2011);
});

test('confirmed patterns are written to and read back from the store', async () => {
  const saved = new Map<string, unknown>();
  const store = {
    get: async (k: string) => (saved.get(k) as never) ?? null,
    set: async (k: string, v: unknown) => void saved.set(k, v),
  };
  const offline = (async () => ({ ok: false, json: async () => ({}) })) as unknown as FetchFn;
  const a = new VinIdentityService(offline, 6000, store);
  await a.learn('JMBSNCY1ACU004028', { make: 'Mitsubishi', model: 'Lancer', year: 2012 });
  assert.ok(saved.has('JMBSNCY1|C'));
  assert.ok(saved.has('JMBSNCY1'));
  // A fresh process (restart) finds it in the store.
  const b = new VinIdentityService(offline, 6000, store);
  const id = await b.identify('JMBSNCY1ACU009999');
  assert.equal(id.source, 'learned');
  assert.equal(id.model, 'Lancer');
});

test('credentials JSON from the environment becomes a file', async () => {
  const { bootstrapCredentials } = await import('./credentials');
  const env: NodeJS.ProcessEnv = {
    GOOGLE_APPLICATION_CREDENTIALS_JSON: JSON.stringify({ project_id: 'automind-test' }),
  };
  assert.equal(bootstrapCredentials(env), 'automind-test');
  assert.ok(env.GOOGLE_APPLICATION_CREDENTIALS?.endsWith('automind-sa.json'));
  assert.equal(env.GOOGLE_CLOUD_PROJECT, 'automind-test');
});
