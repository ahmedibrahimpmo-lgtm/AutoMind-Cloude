/**
 * src/packs.test.ts
 *
 * Proves the three claims that matter:
 *   1. A licensed JSON pack drops in with zero code changes.
 *   2. An `unverified` pack CANNOT reach a driver in production.
 *   3. Root-cause separation and bus propagation are correct.
 *
 * The pack literals below are TEST FIXTURES. They are not shipped data
 * and no manufacturer DTC content is invented anywhere in this repo.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PackRegistry,
  PackValidationError,
  loadPackFromJson,
} from './knowledge/packs/registry';
import { GENERIC_PACK, GENERIC_PACK_ID } from './knowledge/packs/genericPack';
import { DtcResolver } from './services/dtcResolver';
import { CanPathAnalyzer } from './services/canPathAnalyzer';
import { DEFAULT_PROFILE, profileFor } from './knowledge/vehicleProfiles';
import { DEFAULT_OBD2_TOPOLOGY, transitiveDependents } from './domain/canTopology';
import type { VehicleProfile } from './knowledge/vehicleProfiles';

/** TEST FIXTURE ONLY. Shape demo, not real Mitsubishi service data. */
const fixtureJson = {
  packId: 'test.fixture.pack',
  scope: 'manufacturer',
  provenance: {
    source: 'unit test fixture',
    license: 'licensed',
    revision: 'test',
    verifiedAt: '2026-07-09',
  },
  entries: {
    // Deliberately overrides a generic code to prove precedence.
    // This is a LICENSED, brand-verified pack, so its entries are
    // authoritative and win over generic.
    P0301: {
      titleAr: 'عنوان من ملف المصنّع',
      descriptionAr: 'وصف من ملف المصنّع',
      severity: 'WARNING',
      recommendedActionAr: 'إجراء من ملف المصنّع',
      system: 'powertrain',
      causes: [],
      reviewStatus: 'reviewed',
      brandVerified: true,
    },
    P1601: {
      titleAr: 'كود خاص بالمصنّع',
      descriptionAr: 'وصف',
      severity: 'INFO',
      recommendedActionAr: 'إجراء',
      system: 'powertrain',
      module: 'ECM',
      causes: [],
      reviewStatus: 'reviewed',
      brandVerified: true,
    },
  },
};

// ---------------- Pack loading + validation ----------------

test('a valid JSON pack loads with zero code changes', () => {
  const pack = loadPackFromJson(fixtureJson);
  assert.equal(pack.packId, 'test.fixture.pack');
  assert.equal(pack.scope, 'manufacturer');
  assert.equal(Object.keys(pack.entries).length, 2);
});

test('module is derived from the code when the file omits it', () => {
  const pack = loadPackFromJson(fixtureJson);
  // P0301 had no `module` field; moduleForCode maps P-codes to ECM.
  assert.equal(pack.entries.P0301?.module, 'ECM');
});

test('a pack with no provenance is rejected', () => {
  const bad = { ...fixtureJson, provenance: undefined };
  assert.throws(() => loadPackFromJson(bad), PackValidationError);
});

test('a bad severity is rejected, not coerced', () => {
  const bad = JSON.parse(JSON.stringify(fixtureJson));
  bad.entries.P0301.severity = 'CATASTROPHIC';
  assert.throws(() => loadPackFromJson(bad), /severity must be one of/);
});

test('a malformed DTC key is rejected', () => {
  const bad = JSON.parse(JSON.stringify(fixtureJson));
  bad.entries.NOTACODE = bad.entries.P1601;
  assert.throws(() => loadPackFromJson(bad), /Malformed DTC key/);
});

test('a malformed causal edge is rejected', () => {
  const bad = JSON.parse(JSON.stringify(fixtureJson));
  bad.entries.P1601.causes = ['NOPE'];
  assert.throws(() => loadPackFromJson(bad), /malformed DTC/);
});

// ---------------- Provenance enforcement ----------------

test('an unverified pack is refused in production', () => {
  const unverified = loadPackFromJson({
    ...fixtureJson,
    packId: 'scraped.pack',
    provenance: {
      source: 'some website',
      license: 'unverified',
      revision: '?',
      verifiedAt: null,
    },
  });

  const production = new PackRegistry(true);
  assert.throws(
    () => production.register(unverified),
    /cannot be\s+served in production/,
  );
});

test('an unverified pack is allowed in development', () => {
  const unverified = loadPackFromJson({
    ...fixtureJson,
    packId: 'scraped.pack',
    provenance: {
      source: 'some website',
      license: 'unverified',
      revision: '?',
      verifiedAt: null,
    },
  });
  const dev = new PackRegistry(false);
  dev.register(unverified);
  assert.ok(dev.has('scraped.pack'));
});

// ---------------- Resolution precedence ----------------

function registryWithFixture(): PackRegistry {
  const r = new PackRegistry(false);
  r.register(GENERIC_PACK);
  r.register(loadPackFromJson(fixtureJson));
  return r;
}

const fixtureProfile: VehicleProfile = {
  profileId: 'test.profile',
  make: 'test',
  models: ['car'],
  yearFrom: 2000,
  yearTo: 2030,
  topology: DEFAULT_OBD2_TOPOLOGY,
  topologySource: 'default-obd2',
  dtcPackIds: ['test.fixture.pack', GENERIC_PACK_ID],
};

test('manufacturer pack wins over generic for the same code', () => {
  const resolver = new DtcResolver(registryWithFixture());
  const r = resolver.resolve('P0301', fixtureProfile);
  assert.equal(r.packId, 'test.fixture.pack');
  assert.equal(r.definition.titleAr, 'عنوان من ملف المصنّع');
  assert.equal(r.inferred, false);
});

test('generic pack answers when the manufacturer pack has no entry', () => {
  const resolver = new DtcResolver(registryWithFixture());
  const r = resolver.resolve('P0420', fixtureProfile);
  assert.equal(r.packId, GENERIC_PACK_ID);
  assert.equal(r.inferred, false);
});

test('an uncurated code falls back to structural decode, never a guess', () => {
  const registry = new PackRegistry(false);
  registry.register(GENERIC_PACK);
  const resolver = new DtcResolver(registry);

  // Profile referencing ONLY the curated pack, so P1234 (absent there)
  // exercises the structural-decode path in isolation.
  const curatedOnly: VehicleProfile = {
    ...DEFAULT_PROFILE,
    dtcPackIds: [GENERIC_PACK_ID],
  };
  const r = resolver.resolve('P1234', curatedOnly);
  assert.equal(r.packId, null);
  assert.equal(r.inferred, true);
  assert.equal(r.definition.causes.length, 0);
});

test('a missing pack is reported by name, not silently ignored', () => {
  const registry = new PackRegistry(false);
  registry.register(GENERIC_PACK);
  const resolver = new DtcResolver(registry);

  // The production Lancer profile requests a licensed brand pack plus the
  // community tiers. With only the curated pack registered, availability
  // must report the curated pack as used and everything else as missing.
  const lancer = profileFor({ make: 'Mitsubishi', model: 'Lancer', year: 2011 });
  const availability = resolver.availability(lancer);

  assert.deepEqual(availability.used, [GENERIC_PACK_ID]);
  assert.deepEqual(availability.missing, [
    'mitsubishi.lancer.2008-2016',
    'community.core.generic.v1',
    'community.core.manufacturer.v1',
  ]);
});

// ---------------- CAN topology ----------------

test('transitiveDependents finds modules that never threw a code', () => {
  const dependents = transitiveDependents(DEFAULT_OBD2_TOPOLOGY, 'ECM');
  // IPC depends on TCM which depends on ECM -> transitive, not direct.
  assert.ok(dependents.includes('TCM'));
  assert.ok(dependents.includes('ABS'));
  assert.ok(dependents.includes('EPS'));
  assert.ok(dependents.includes('IPC'));
  assert.ok(!dependents.includes('SRS'), 'SRS is independent of the ECM');
});

// ---------------- CAN path analysis ----------------

const analyzer = new CanPathAnalyzer();

// Curated-only profile: these tests validate the causal graph on our 71
// authored codes, isolated from the community import.
const CURATED_PROFILE: VehicleProfile = {
  ...DEFAULT_PROFILE,
  dtcPackIds: [GENERIC_PACK_ID],
};

function analyzeCodes(codes: string[]) {
  const registry = new PackRegistry(false);
  registry.register(GENERIC_PACK);
  const resolver = new DtcResolver(registry);
  const resolved = codes.map((c) => resolver.resolve(c, CURATED_PROFILE));
  return analyzer.analyze(resolved, CURATED_PROFILE, resolver.availability(CURATED_PROFILE));
}

test('misfire is the root cause, catalyst is the symptom', () => {
  const a = analyzeCodes(['P0420', 'P0301']);
  assert.deepEqual(a.rootCauses.map((r) => r.code), ['P0301']);
  assert.deepEqual(a.symptoms.map((s) => s.code), ['P0420']);
  assert.deepEqual(a.symptoms[0]?.causedBy, ['P0301']);
});

test('catalyst alone is its own root cause', () => {
  const a = analyzeCodes(['P0420']);
  assert.deepEqual(a.rootCauses.map((r) => r.code), ['P0420']);
  assert.equal(a.symptoms.length, 0);
});

test('a silent ECM degrades modules that reported nothing', () => {
  const a = analyzeCodes(['U0100']);
  assert.deepEqual(a.offlineModules, ['ECM']);

  const ids = a.affectedModules.map((m) => m.id);
  assert.ok(ids.includes('EPS'), 'EPS threw no code but depends on ECM');
  assert.ok(ids.includes('IPC'));
  assert.ok(!ids.includes('SRS'), 'SRS is independent');

  const ecm = a.affectedModules.find((m) => m.id === 'ECM');
  assert.equal(ecm?.offline, true);
});

test('an unrelated fault stays an independent root cause', () => {
  const a = analyzeCodes(['U0100', 'P0700', 'C0035']);
  const roots = a.rootCauses.map((r) => r.code).sort();
  assert.deepEqual(roots, ['C0035', 'U0100']);
  assert.deepEqual(a.symptoms.map((s) => s.code), ['P0700']);
});

test('assumptions are always stated, never silent', () => {
  const a = analyzeCodes(['P0301']);
  assert.ok(a.notesAr.length > 0);
  assert.ok(a.notesAr.some((n) => n.includes('العامة')), 'says profile unknown');
  assert.ok(a.notesAr.some((n) => n.includes('القياسي')), 'says topology default');
});

test('lean mixture causes misfire causes catalyst: two-hop chain', () => {
  const a = analyzeCodes(['P0171', 'P0300', 'P0420']);
  assert.deepEqual(a.rootCauses.map((r) => r.code), ['P0171']);
  const symptomCodes = a.symptoms.map((s) => s.code).sort();
  assert.deepEqual(symptomCodes, ['P0300', 'P0420']);
});

// ---------------- Provenance honesty (REQ-PACK-008/009) ----------------

test('the generic pack does NOT claim to be human-verified', () => {
  assert.equal(
    GENERIC_PACK.provenance.verifiedAt,
    null,
    'verifiedAt must stay null until a technician signs off on severity',
  );
  assert.match(GENERIC_PACK.provenance.source, /NOT reviewed/);
});

test('the registry can list packs nobody has reviewed', () => {
  const r = new PackRegistry(false);
  r.register(GENERIC_PACK);
  assert.deepEqual(r.unreviewedPackIds, [GENERIC_PACK_ID]);
});

test('a reviewed pack is not listed as unreviewed', () => {
  const r = new PackRegistry(false);
  r.register(loadPackFromJson(fixtureJson)); // verifiedAt: '2026-07-09'
  assert.deepEqual(r.unreviewedPackIds, []);
});

// ---------------- Community pack import (REQ-PACK-011..013) ----------------

import {
  importCommunityPack,
  COMMUNITY_GENERIC_PACK_ID,
  COMMUNITY_MANUFACTURER_PACK_ID,
} from './knowledge/packs/communityPackImporter';
import {
  effectiveSeverity,
  severityKnown,
  isDriverAuthoritative,
  displayTitle,
} from './knowledge/dtcPresentation';

const communityFixture = {
  packId: 'test-core',
  generatedAt: '2026-07-18',
  codes: [
    {
      code: 'P0001', description: 'Fuel Volume Regulator Control Circuit/Open',
      category: 'powertrain', scope: 'generic', severity: null,
      reviewStatus: 'pending',
      provenance: { source: 'python-OBD', license: 'open-source', retrievedAt: '2026-07-18' },
    },
    {
      code: 'P1101', description: 'Reverse Inhibit Control Circuit Malfunction',
      category: 'powertrain', scope: 'manufacturer', severity: null,
      reviewStatus: 'pending',
      provenance: { source: 'mytrile', license: 'open-source', retrievedAt: '2026-07-18' },
    },
    { code: 'NOTACODE', description: 'junk', category: 'body', scope: 'generic', severity: null, reviewStatus: 'pending' },
    { code: 'P0002', description: '', category: 'powertrain', scope: 'generic', severity: null, reviewStatus: 'pending' },
  ],
};

test('community import splits generic and manufacturer, skips malformed', () => {
  const imported = importCommunityPack(communityFixture);
  assert.equal(imported.stats.generic, 1);
  assert.equal(imported.stats.manufacturer, 1);
  assert.equal(imported.stats.skippedMalformed, 2); // NOTACODE + empty desc
  assert.equal(imported.generic.packId, COMMUNITY_GENERIC_PACK_ID);
  assert.equal(imported.manufacturer.packId, COMMUNITY_MANUFACTURER_PACK_ID);
});

test('imported generic codes are English, severity-null, brand-universal', () => {
  const imported = importCommunityPack(communityFixture);
  const p0001 = imported.generic.entries.P0001;
  assert.equal(p0001?.descriptionAr, null);
  assert.equal(p0001?.descriptionEn, 'Fuel Volume Regulator Control Circuit/Open');
  assert.equal(p0001?.severity, null);
  assert.equal(p0001?.brandVerified, true);
  assert.equal(p0001?.reviewStatus, 'pending');
});

test('imported manufacturer codes are NOT brand-verified (structural hints)', () => {
  const imported = importCommunityPack(communityFixture);
  const p1101 = imported.manufacturer.entries.P1101;
  assert.equal(p1101?.brandVerified, false);
  assert.ok(!isDriverAuthoritative(p1101!), 'brandless code is not driver-authoritative');
});

test('effectiveSeverity never invents: severityKnown stays false for null', () => {
  const imported = importCommunityPack(communityFixture);
  const p0001 = imported.generic.entries.P0001!;
  assert.equal(severityKnown(p0001), false);
  assert.equal(effectiveSeverity(p0001), 'WARNING'); // placeholder only
});

test('resolver: curated pack beats community for the same code', () => {
  const registry = new PackRegistry(false);
  registry.register(GENERIC_PACK);
  const imported = importCommunityPack({
    packId: 't', generatedAt: '2026-07-18',
    codes: [{ code: 'P0301', description: 'community version', category: 'powertrain', scope: 'generic', severity: null, reviewStatus: 'pending' }],
  });
  registry.register(imported.generic);
  const resolver = new DtcResolver(registry);

  const profile: VehicleProfile = {
    ...DEFAULT_PROFILE,
    dtcPackIds: [GENERIC_PACK_ID, COMMUNITY_GENERIC_PACK_ID],
  };
  const r = resolver.resolve('P0301', profile);
  // curated Arabic wins, not the English community string
  assert.equal(r.packId, GENERIC_PACK_ID);
  assert.equal(r.definition.descriptionAr !== null, true);
});

test('resolver: community generic answers when curated has no entry', () => {
  const registry = new PackRegistry(false);
  registry.register(GENERIC_PACK);
  const imported = importCommunityPack(communityFixture);
  registry.register(imported.generic);
  const resolver = new DtcResolver(registry);

  const profile: VehicleProfile = {
    ...DEFAULT_PROFILE,
    dtcPackIds: [GENERIC_PACK_ID, COMMUNITY_GENERIC_PACK_ID],
  };
  // P0001 is not in our 71, but is in the community generic pack
  const r = resolver.resolve('P0001', profile);
  assert.equal(r.packId, COMMUNITY_GENERIC_PACK_ID);
  assert.equal(r.definition.severity, null);
  assert.equal(displayTitle(r.definition, 'P0001'), 'Fuel Volume Regulator Control Circuit/Open');
});

test('open-source license is allowed in production (unlike unverified)', () => {
  const imported = importCommunityPack(communityFixture);
  const prod = new PackRegistry(true);
  // open-source is permitted; it just carries no severity and is unreviewed
  prod.register(imported.generic);
  assert.ok(prod.has(COMMUNITY_GENERIC_PACK_ID));
});
