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
    ARABIC_PACK_ID,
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

// ---------------- Arabic overlay pack (REQ-PACK-015/016) ----------------
//
// These tests load the REAL shipped file (dist/knowledge/packs/data), not a
// fixture, because the point is to prove the data and the chain together.

import * as nodePath from 'node:path';
import * as nodeFs from 'node:fs';
import * as nodeOs from 'node:os';
import { ARABIC_PACK_ID, loadArabicPack } from './knowledge/packs/arabicPack';
import { summarizeRegistry } from './knowledge/packs/registry';

const PACK_DATA_DIR = nodePath.join(__dirname, 'knowledge', 'packs', 'data');

/** Production-shaped registry: curated + Arabic overlay + community tiers. */
function fullRegistry(isProduction: boolean): PackRegistry {
  const registry = new PackRegistry(isProduction);
  registry.register(GENERIC_PACK);
  registry.register(loadArabicPack(PACK_DATA_DIR));
  const community = importCommunityPack(
    JSON.parse(
      nodeFs.readFileSync(
        nodePath.join(PACK_DATA_DIR, 'dtc-core-pack-v1.json'),
        'utf8',
      ),
    ),
  );
  registry.register(community.generic);
  registry.register(community.manufacturer);
  return registry;
}

test('arabic pack: loads through the strict loader and never carries a severity', () => {
  const pack = loadArabicPack(PACK_DATA_DIR);
  assert.equal(pack.packId, ARABIC_PACK_ID);
  const defs = Object.values(pack.entries);
  assert.ok(defs.length > 2000, `expected >2000 codes, got ${defs.length}`);
  assert.ok(defs.every((d) => d.severity === null), 'severity must never be invented');
  assert.ok(defs.every((d) => d.titleAr && d.descriptionAr), 'every entry has Arabic');
  assert.equal(pack.provenance.verifiedAt, null, 'unreviewed stays unreviewed');
});

test('arabic pack: source garbling and layout artefacts are gone', () => {
  const pack = loadArabicPack(PACK_DATA_DIR);
  for (const [code, d] of Object.entries(pack.entries)) {
    assert.ok(!d.titleAr!.includes('\\'), `${code} still has a backslash`);
    assert.ok(!(d.descriptionEn ?? '').includes('¡'), `${code} has mojibake`);
  }
});

test('arabic pack: registers in production (license is not unverified)', () => {
  assert.doesNotThrow(() => fullRegistry(true));
});

test('arabic pack: both profiles resolve it after curated and before community', () => {
  for (const p of [DEFAULT_PROFILE, profileFor({ make: 'Mitsubishi', model: 'Lancer', year: 2011 })]) {
    const ids = p.dtcPackIds;
    const curated = ids.indexOf(GENERIC_PACK_ID);
    const arabic = ids.indexOf(ARABIC_PACK_ID);
    const community = ids.indexOf(COMMUNITY_GENERIC_PACK_ID);
    assert.ok(curated >= 0 && arabic > curated && community > arabic, p.profileId);
  }
});

test('arabic pack: loader rejects a file whose packId drifts from the profiles', () => {
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'arpack-'));
  const real = JSON.parse(
    nodeFs.readFileSync(nodePath.join(PACK_DATA_DIR, 'arabic-dtc-pack-v1.json'), 'utf8'),
  );
  real.packId = 'something.else';
  nodeFs.writeFileSync(nodePath.join(dir, 'arabic-dtc-pack-v1.json'), JSON.stringify(real));
  assert.throws(() => loadArabicPack(dir), /expected "automind.arabic-core.v1"/);
});

test('resolver: curated 71 still beat the Arabic overlay (severity + causal edges kept)', () => {
  const resolver = new DtcResolver(fullRegistry(false));
  const r = resolver.resolve('P0301', DEFAULT_PROFILE);
  assert.equal(r.packId, GENERIC_PACK_ID);
  assert.notEqual(r.definition.severity, null);
});

test('resolver: a generic code now gets Arabic text but stays severity-unknown', () => {
  const resolver = new DtcResolver(fullRegistry(false));
  // P0910 is not among the curated 71, so the overlay is the first to answer.
  const r = resolver.resolve('P0910', DEFAULT_PROFILE);
  assert.equal(r.packId, ARABIC_PACK_ID);
  assert.equal(r.inferred, false);
  assert.equal(r.definition.brandVerified, true);
  assert.equal(r.definition.severity, null);
  assert.equal(severityKnown(r.definition), false);
  assert.match(r.definition.titleAr!, /[؀-ۿ]/);
});

test('resolver: the seven codes the cloud never had now resolve', () => {
  const resolver = new DtcResolver(fullRegistry(false));
  for (const code of ['B1101', 'B1102', 'B1111', 'B1112', 'P1552', 'P1553', 'P1665']) {
    const r = resolver.resolve(code, DEFAULT_PROFILE);
    assert.equal(r.packId, ARABIC_PACK_ID, code);
    assert.match(r.definition.titleAr!, /[؀-ۿ]/, code);
  }
});

test('resolver: a brandless hint keeps its Arabic AND stays a flagged hint (REQ-PACK-016)', () => {
  const resolver = new DtcResolver(fullRegistry(false));
  const r = resolver.resolve('P1552', DEFAULT_PROFILE);
  assert.equal(r.inferred, true, 'still a hint, not a diagnosis');
  assert.equal(r.definition.brandVerified, false);
  assert.equal(r.definition.severity, null);
  // Arabic title from the pack, not the generic structural sentence.
  assert.match(r.definition.titleAr!, /حساس رفع الدورة/);
  // And the driver is told it is not brand-confirmed.
  assert.match(r.definition.descriptionAr!, /غير مؤكد لماركة سيارتك/);
});

test('resolver: a hint with NO Arabic still gets the structural text (behaviour unchanged)', () => {
  const resolver = new DtcResolver(fullRegistry(false));
  // B1200 is a community manufacturer hint with English only and is not in the Arabic pack.
  const r = resolver.resolve('B1200', DEFAULT_PROFILE);
  assert.equal(r.inferred, true);
  assert.equal(r.definition.titleAr, null);
  assert.match(r.definition.descriptionAr!, /غير مُدرج بعد/);
});

test('arabic pack: a code defined two ways keeps both, as a hint', () => {
  const resolver = new DtcResolver(fullRegistry(false));
  const r = resolver.resolve('B1346', DEFAULT_PROFILE);
  assert.equal(r.definition.brandVerified, false);
  assert.match(r.definition.titleAr!, /أو حسب الماركة/);
});

test('registry: coverage grew by exactly the seven new codes', () => {
  const before = new PackRegistry(false);
  before.register(GENERIC_PACK);
  const c = importCommunityPack(
    JSON.parse(nodeFs.readFileSync(nodePath.join(PACK_DATA_DIR, 'dtc-core-pack-v1.json'), 'utf8')),
  );
  before.register(c.generic);
  before.register(c.manufacturer);
  const after = fullRegistry(false);
  assert.equal(
    summarizeRegistry(after).totalCodes - summarizeRegistry(before).totalCodes,
    7,
  );
});
