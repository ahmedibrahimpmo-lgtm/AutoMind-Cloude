/**
 * src/security.test.ts
 * REQ-SEC-001 / REQ-SEC-002: per-user identities instead of the shared
 * app key. A user sees only their own cars; legacy cars move to the phone
 * that holds their token; scratch tokens are private; the shared key can
 * be retired without a deploy.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

import { loadConfig } from './config';
import type { IdTokenVerifier } from './middleware/auth';
import { isPersonalScratchToken } from './services/authService';

const APP_KEY = 'test-app-key-1234567890';
const ADMIN_KEY = 'test-admin-key-1234567890-abcdef';

/** "eyJfake.<uid>.sig" verifies as <uid>; anything else is rejected. */
const fakeVerifier: IdTokenVerifier = {
  async verify(token) {
    const parts = token.split('.');
    if (parts[0] !== 'eyJfake' || !parts[1] || parts[1] === 'bad') {
      throw new Error('invalid token');
    }
    return { uid: parts[1] };
  },
};
const idToken = (uid: string) => `eyJfake.${uid}.sig`;

async function start(env: Record<string, string> = {}) {
  process.env.STORAGE_DRIVER = 'memory';
  process.env.AUTH_MODE = 'apikey';
  process.env.AUTOMIND_API_KEY = APP_KEY;
  process.env.ADMIN_API_KEY = ADMIN_KEY;
  process.env.ALLOW_UNREGISTERED_VEHICLE_TOKENS = 'true';
  delete process.env.LEGACY_APP_KEY;
  delete process.env.APP_CHECK;
  delete process.env.NODE_ENV;
  Object.assign(process.env, env);
  const { createApp } = await import('./app');
  const server: Server = createApp(loadConfig(), {
    idTokens: fakeVerifier,
    claimable: async (owner) => owner === 'service' || owner.startsWith('anon-'),
    appCheck: {
      async verify(token) {
        if (token !== 'genuine-app') throw new Error('bad attestation');
        return { appId: 'android' };
      },
    },
  }).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (method: string, path: string, bearer: string, body?: unknown, appCheck?: string) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${bearer}`,
        'content-type': 'application/json',
        ...(appCheck ? { 'x-firebase-appcheck': appCheck } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const register = async (bearer: string, vin?: string) => {
    const r = await call('POST', '/v1/vehicles', bearer, {
      make: 'Mitsubishi', model: 'Lancer', year: 2011, ...(vin ? { vin } : {}),
    });
    assert.ok(r.status === 201 || r.status === 200, `register ${r.status}`);
    return ((await r.json()) as { vehicleToken: string }).vehicleToken;
  };
  return { server, call, register };
}

test('scratch tokens are scoped to their owner', () => {
  assert.ok(isPersonalScratchToken('vtu_abc', 'abc'));
  assert.ok(isPersonalScratchToken('vtu_abc_test', 'abc'));
  assert.ok(!isPersonalScratchToken('vtu_abcd', 'abc'));
  assert.ok(!isPersonalScratchToken('vtu_abc', 'xyz'));
});

test('per-user identity: own cars only, invalid tokens refused', async () => {
  const { server, call, register } = await start();
  try {
    const carA = await register(idToken('alice'));
    assert.equal((await call('GET', `/v1/vehicles/${carA}/health`, idToken('alice'))).status, 200);
    assert.equal((await call('GET', `/v1/vehicles/${carA}/health`, idToken('bob'))).status, 403);

    // My cars lists only mine.
    const mine = (await (await call('GET', '/v1/vehicles', idToken('bob'))).json()) as { vehicles: unknown[] };
    assert.equal(mine.vehicles.length, 0);

    // Same VIN registered by two users = two separate cars (no hijack by VIN).
    const vin = 'JMBSNCY1ACU004028';
    const a2 = await register(idToken('alice'), vin);
    const b2 = await register(idToken('bob'), vin);
    assert.notEqual(a2, b2);
    assert.equal((await call('GET', `/v1/vehicles/${a2}/health`, idToken('bob'))).status, 403);

    // A forged or expired identity is a 401, never a fallback.
    assert.equal((await call('GET', `/v1/vehicles/${carA}/health`, idToken('bad'))).status, 401);
    assert.equal((await call('GET', '/v1/vehicles', 'eyJnot.a.real-token')).status, 401);

    // Identity endpoint reports the per-user method.
    const me = (await (await call('GET', '/v1/me', idToken('alice'))).json()) as { method?: string; roles?: string[] };
    if (me.method) {
      assert.equal(me.method, 'firebase');
      assert.deepEqual(me.roles, ['user']);
    }
  } finally {
    server.close();
  }
});

test('legacy cars move to the phone that holds their token, once', async () => {
  const { server, call, register } = await start();
  try {
    const legacy = await register(APP_KEY); // old build: owner "service"
    // Alice's phone (now on per-user identity) uses its stored token.
    assert.equal((await call('GET', `/v1/vehicles/${legacy}/health`, idToken('alice'))).status, 200);
    // It is hers now: Bob with the same token is refused.
    assert.equal((await call('GET', `/v1/vehicles/${legacy}/health`, idToken('bob'))).status, 403);
    const mine = (await (await call('GET', '/v1/vehicles', idToken('alice'))).json()) as { vehicles: unknown[] };
    assert.equal(mine.vehicles.length, 1);

    // An anonymous identity's car follows the same phone into its phone sign-in.
    const anonCar = await register(idToken('anon-123'));
    assert.equal((await call('GET', `/v1/vehicles/${anonCar}/health`, idToken('phone-uid'))).status, 200);
    assert.equal((await call('GET', `/v1/vehicles/${anonCar}/health`, idToken('anon-123'))).status, 403);
  } finally {
    server.close();
  }
});

test('scratch tokens: private to their user; the shared demo token is closed to users', async () => {
  const { server, call } = await start();
  try {
    assert.equal((await call('GET', '/v1/vehicles/vtu_alice/health', idToken('alice'))).status, 200);
    assert.equal((await call('GET', '/v1/vehicles/vtu_alice_test/health', idToken('alice'))).status, 200);
    assert.equal((await call('GET', '/v1/vehicles/vtu_alice/health', idToken('bob'))).status, 404);
    assert.equal((await call('GET', '/v1/vehicles/vt_lancer_2011_demo/health', idToken('alice'))).status, 404);
  } finally {
    server.close();
  }
});

test('LEGACY_APP_KEY=off retires the shared key; admin and per-user identities keep working', async () => {
  const { server, call, register } = await start({ LEGACY_APP_KEY: 'off' });
  try {
    assert.equal((await call('GET', '/v1/vehicles', APP_KEY)).status, 401);
    const car = await register(idToken('alice'));
    assert.equal((await call('GET', `/v1/vehicles/${car}/health`, idToken('alice'))).status, 200);
    assert.notEqual((await call('GET', '/v1/admin/companies', ADMIN_KEY)).status, 401);
  } finally {
    server.close();
  }
});

test('App Check monitor (default): never blocks, counts what it sees', async () => {
  const { server, call } = await start();
  try {
    const { appCheckStats } = await import('./middleware/appCheck');
    const before = { ...appCheckStats };
    assert.equal(appCheckStats.mode, 'monitor');
    assert.equal((await call('GET', '/v1/vehicles', idToken('alice'))).status, 200);
    assert.equal((await call('GET', '/v1/vehicles', idToken('alice'), undefined, 'forged')).status, 200);
    assert.equal((await call('GET', '/v1/vehicles', idToken('alice'), undefined, 'genuine-app')).status, 200);
    assert.equal(appCheckStats.missing, before.missing + 1);
    assert.equal(appCheckStats.invalid, before.invalid + 1);
    assert.equal(appCheckStats.verified, before.verified + 1);
  } finally {
    server.close();
  }
});

test('App Check enforce: phones need a genuine attestation; admin keys are exempt', async () => {
  const { server, call } = await start({ APP_CHECK: 'enforce' });
  try {
    assert.equal((await call('GET', '/v1/vehicles', idToken('alice'))).status, 401);
    assert.equal((await call('GET', '/v1/vehicles', idToken('alice'), undefined, 'forged')).status, 401);
    assert.equal((await call('GET', '/v1/vehicles', idToken('alice'), undefined, 'genuine-app')).status, 200);
    assert.notEqual((await call('GET', '/v1/admin/companies', ADMIN_KEY)).status, 401);
  } finally {
    server.close();
    delete process.env.APP_CHECK;
  }
});
