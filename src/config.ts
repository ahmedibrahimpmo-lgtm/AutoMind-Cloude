/**
 * src/config.ts
 *
 * REQ-CLOUD-008: Typed, fail-fast configuration.
 * Misconfiguration must crash at boot, never at request time.
 */

import { parseAppCheckMode, type AppCheckMode } from './middleware/appCheck';

export type StorageDriver = 'firestore' | 'memory';
export type AuthMode = 'apikey' | 'firebase' | 'none';
export type NotificationTransportKind = 'fcm' | 'console';

export interface AppConfig {
  readonly storageDriver: StorageDriver;
  readonly authMode: AuthMode;
  readonly apiKey: string | null;
  /** REQ-ADMIN-001: separate credential; the app key must never be admin. */
  readonly adminApiKey: string | null;
  /**
   * REQ-AUTH-004: allows privileged callers to use vehicle tokens that
   * were never issued by the registry. Required while the mobile build
   * still authenticates with the shared API key. Set false once the app
   * moves to Firebase Auth.
   */
  readonly allowUnregisteredVehicleTokens: boolean;
  /**
   * REQ-SEC-001: accept the shared AUTOMIND_API_KEY from old app builds.
   * Default true; set LEGACY_APP_KEY=off once every phone has updated.
   */
  readonly legacyAppKey: boolean;
  /** REQ-SEC-003: APP_CHECK = off | monitor (default) | enforce. */
  readonly appCheck: AppCheckMode;
  readonly notificationTransport: NotificationTransportKind;
  readonly port: number;
  readonly ai: {
    readonly enabled: boolean;
    readonly apiKey: string | null;
    readonly model: string;
  };
}

function readEnum<T extends string>(
  name: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = process.env[name];
  if (!raw) return fallback;
  if (!(allowed as readonly string[]).includes(raw)) {
    throw new Error(
      `Invalid ${name}="${raw}". Allowed: ${allowed.join(' | ')}`,
    );
  }
  return raw as T;
}

export function loadConfig(): AppConfig {
  const storageDriver = readEnum<StorageDriver>(
    'STORAGE_DRIVER',
    ['firestore', 'memory'],
    'firestore',
  );
  const authMode = readEnum<AuthMode>(
    'AUTH_MODE',
    ['apikey', 'firebase', 'none'],
    'apikey',
  );

  const apiKey = process.env.AUTOMIND_API_KEY ?? null;
  if (authMode === 'apikey' && (!apiKey || apiKey.length < 16)) {
    throw new Error(
      'AUTH_MODE=apikey requires AUTOMIND_API_KEY of at least 16 chars.',
    );
  }

  const aiKey = process.env.ANTHROPIC_API_KEY ?? null;
  const aiEnabled = process.env.AI_ENRICHMENT_ENABLED === 'true';
  if (aiEnabled && !aiKey) {
    throw new Error(
      'AI_ENRICHMENT_ENABLED=true requires ANTHROPIC_API_KEY.',
    );
  }

  const port = Number.parseInt(process.env.PORT ?? '8080', 10);
  if (Number.isNaN(port)) throw new Error('PORT must be a number.');

  if (storageDriver === 'memory' && process.env.NODE_ENV === 'production') {
    throw new Error(
      'STORAGE_DRIVER=memory is forbidden in production. Data would be lost.',
    );
  }

  // REQ-ADMIN-001: an admin key must not be guessable, and must differ
  // from the app key or the phone would inherit admin rights.
  const adminApiKey = process.env.ADMIN_API_KEY ?? null;
  if (adminApiKey !== null) {
    if (adminApiKey.length < 24) {
      throw new Error('ADMIN_API_KEY must be at least 24 chars.');
    }
    if (apiKey !== null && adminApiKey === apiKey) {
      throw new Error('ADMIN_API_KEY must differ from AUTOMIND_API_KEY.');
    }
  }

  // REQ-SEC-001: the shared app key baked into old builds. "off" retires
  // it: only per-user Firebase identities (and the admin / dashboard keys)
  // are accepted after that.
  const legacyAppKey = (process.env.LEGACY_APP_KEY ?? 'on') !== 'off';

  const allowUnregisteredVehicleTokens =
    (process.env.ALLOW_UNREGISTERED_VEHICLE_TOKENS ?? 'true') === 'true';

  const notificationTransport = readEnum<NotificationTransportKind>(
    'NOTIFICATION_TRANSPORT',
    ['fcm', 'console'],
    storageDriver === 'memory' ? 'console' : 'fcm',
  );

  return {
    storageDriver,
    authMode,
    apiKey,
    adminApiKey,
    allowUnregisteredVehicleTokens,
    legacyAppKey,
    appCheck: parseAppCheckMode(process.env.APP_CHECK),
    notificationTransport,
    port,
    ai: {
      enabled: aiEnabled,
      apiKey: aiKey,
      model: process.env.AI_MODEL ?? 'claude-sonnet-5',
    },
  };
}
