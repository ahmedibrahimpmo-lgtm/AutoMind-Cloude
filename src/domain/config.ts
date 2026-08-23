/**
 * src/domain/config.ts
 * REQ-OTA-001: Over-the-air client configuration.
 *
 * This is real, served configuration - not a feature stub. The mobile
 * gateway reads it at boot to learn scan cadence, sync batch size, and
 * whether its build is still supported.
 */

export interface OtaConfig {
  /** Monotonic. Clients cache and compare. */
  readonly configVersion: number;
  /** Semver. Clients below this must force-upgrade. */
  readonly minSupportedAppVersion: string;
  readonly scanIntervalSeconds: number;
  readonly syncBatchSize: number;
  readonly syncRetryMaxBackoffSeconds: number;
  readonly featureFlags: Readonly<Record<string, boolean>>;
  readonly updatedAt: string;
}

/** REQ-OTA-002: shipped defaults, used when no override doc exists. */
export const DEFAULT_OTA_CONFIG: OtaConfig = {
  configVersion: 1,
  minSupportedAppVersion: '0.1.0',
  scanIntervalSeconds: 300,
  syncBatchSize: 25,
  syncRetryMaxBackoffSeconds: 300,
  featureFlags: {
    aiInsights: false,
    telemetryStreaming: false,
  },
  updatedAt: '1970-01-01T00:00:00.000Z',
};

export interface OtaConfigPatch {
  readonly minSupportedAppVersion?: string;
  readonly scanIntervalSeconds?: number;
  readonly syncBatchSize?: number;
  readonly syncRetryMaxBackoffSeconds?: number;
  readonly featureFlags?: Record<string, boolean>;
}
