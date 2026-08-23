/**
 * src/platform.test.ts
 *
 * Unit tests for the two things that must never silently regress:
 *   1. the vehicle authorization gate (REQ-AUTH-004)
 *   2. rule evaluation (REQ-RULES-001..004)
 *
 * Run: npm run build && node --test dist/platform.test.js
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MemoryPlatformRepository } from './repositories/memoryPlatformRepository';
import { AuthService } from './services/authService';
import { RulesEngine } from './services/rulesEngine';
import type { Principal } from './domain/principal';
import type { DiagnosisReport, VehicleAnalytics } from './domain/types';

const owner: Principal = { uid: 'owner-1', roles: ['user'], method: 'firebase' };
const stranger: Principal = { uid: 'stranger', roles: ['user'], method: 'firebase' };
const service: Principal = { uid: 'service', roles: ['service'], method: 'apikey' };

function report(code: string, severity: DiagnosisReport['severity']): DiagnosisReport {
  return {
    code,
    title_ar: 't',
    description_ar: 'd',
    severity,
    recommendedAction_ar: 'a',
    inferred: false,
    system: 'powertrain',
  };
}

const emptyAnalytics: VehicleAnalytics = {
  totalDiagnostics: 0,
  totalFaults: 0,
  criticalCount: 0,
  warningCount: 0,
  infoCount: 0,
  distinctCodes: [],
};

// ---------------- Authorization gate ----------------

test('owner can access their own vehicle token', async () => {
  const repo = new MemoryPlatformRepository();
  const auth = new AuthService(repo, false);
  const token = await auth.issueVehicleToken('veh-1', owner.uid);

  const access = await auth.assertVehicleAccess(owner, token.token);
  assert.equal(access.record?.ownerUid, owner.uid);
});

test('a stranger is refused another user vehicle', async () => {
  const repo = new MemoryPlatformRepository();
  const auth = new AuthService(repo, false);
  const token = await auth.issueVehicleToken('veh-1', owner.uid);

  await assert.rejects(
    () => auth.assertVehicleAccess(stranger, token.token),
    /do not own this vehicle/i,
  );
});

test('revoked token is refused even for the owner', async () => {
  const repo = new MemoryPlatformRepository();
  const auth = new AuthService(repo, false);
  const token = await auth.issueVehicleToken('veh-1', owner.uid);
  await auth.revokeVehicleToken(token.token);

  await assert.rejects(
    () => auth.assertVehicleAccess(owner, token.token),
    /revoked/i,
  );
});

test('unregistered token: refused when policy is strict', async () => {
  const auth = new AuthService(new MemoryPlatformRepository(), false);
  await assert.rejects(
    () => auth.assertVehicleAccess(service, 'vt_legacy'),
    /Unknown vehicle token/i,
  );
});

test('unregistered token: allowed for service when policy is lenient', async () => {
  const auth = new AuthService(new MemoryPlatformRepository(), true);
  const access = await auth.assertVehicleAccess(service, 'vt_legacy');
  assert.equal(access.record, null);
});

test('unregistered token: never allowed for a plain user', async () => {
  const auth = new AuthService(new MemoryPlatformRepository(), true);
  await assert.rejects(
    () => auth.assertVehicleAccess(owner, 'vt_legacy'),
    /Unknown vehicle token/i,
  );
});

// ---------------- Rules engine ----------------

const rules = new RulesEngine();

test('R-001 fires on a critical fault', () => {
  const actions = rules.evaluate({
    vehicleToken: 'vt',
    reports: [report('P0301', 'CRITICAL')],
    analytics: emptyAnalytics,
    recentCodes: [],
  });
  assert.ok(actions.some((a) => a.ruleId === 'R-001-CRITICAL-FAULT'));
});

test('R-002 fires on misfire codes and is scoped to P0300-P0312', () => {
  const hit = rules.evaluate({
    vehicleToken: 'vt',
    reports: [report('P0312', 'CRITICAL')],
    analytics: emptyAnalytics,
    recentCodes: [],
  });
  assert.ok(hit.some((a) => a.ruleId === 'R-002-CATALYST-RISK'));

  const miss = rules.evaluate({
    vehicleToken: 'vt',
    reports: [report('P0313', 'WARNING')],
    analytics: emptyAnalytics,
    recentCodes: [],
  });
  assert.ok(!miss.some((a) => a.ruleId === 'R-002-CATALYST-RISK'));
});

test('R-003 needs three occurrences, not two', () => {
  const two = rules.evaluate({
    vehicleToken: 'vt',
    reports: [report('P0171', 'WARNING')],
    analytics: emptyAnalytics,
    recentCodes: ['P0171', 'P0171'],
  });
  assert.ok(!two.some((a) => a.ruleId === 'R-003-CHRONIC-CODE'));

  const three = rules.evaluate({
    vehicleToken: 'vt',
    reports: [report('P0171', 'WARNING')],
    analytics: emptyAnalytics,
    recentCodes: ['P0171', 'P0171', 'P0171'],
  });
  assert.ok(three.some((a) => a.ruleId === 'R-003-CHRONIC-CODE'));
});

test('R-005 fires only at five or more faults', () => {
  const four = rules.evaluate({
    vehicleToken: 'vt',
    reports: ['P0171', 'P0420', 'P0442', 'P0128'].map((c) => report(c, 'WARNING')),
    analytics: emptyAnalytics,
    recentCodes: [],
  });
  assert.ok(!four.some((a) => a.ruleId === 'R-005-MULTI-FAULT'));

  const five = rules.evaluate({
    vehicleToken: 'vt',
    reports: ['P0171', 'P0420', 'P0442', 'P0128', 'P0505'].map((c) =>
      report(c, 'WARNING'),
    ),
    analytics: emptyAnalytics,
    recentCodes: [],
  });
  assert.ok(five.some((a) => a.ruleId === 'R-005-MULTI-FAULT'));
});

test('a throwing rule never breaks evaluation', () => {
  const engine = new RulesEngine([
    {
      id: 'R-BOOM',
      descriptionAr: 'x',
      evaluate() {
        throw new Error('boom');
      },
    },
    {
      id: 'R-OK',
      descriptionAr: 'x',
      evaluate() {
        return [
          {
            type: 'NOTIFY_OWNER' as const,
            ruleId: 'R-OK',
            priority: 'NORMAL' as const,
            titleAr: 't',
            bodyAr: 'b',
            data: {},
          },
        ];
      },
    },
  ]);

  const actions = engine.evaluate({
    vehicleToken: 'vt',
    reports: [],
    analytics: emptyAnalytics,
    recentCodes: [],
  });
  assert.equal(actions.length, 1);
  assert.equal(actions[0]?.ruleId, 'R-OK');
});
