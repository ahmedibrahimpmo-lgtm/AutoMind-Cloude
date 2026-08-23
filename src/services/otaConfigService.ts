/**
 * src/services/otaConfigService.ts
 * REQ-OTA-001..004: Over-the-air client configuration.
 *
 * GET /v1/config is served from an override document when one exists,
 * otherwise from DEFAULT_OTA_CONFIG. The version is bumped on every
 * admin write so clients can cache with an ETag and skip re-downloads.
 */

import { createHash } from 'node:crypto';

import {
  DEFAULT_OTA_CONFIG,
  type OtaConfig,
  type OtaConfigPatch,
} from '../domain/config';
import type { ConfigRepository } from '../repositories/platform';
import { BadRequestError } from '../domain/errors';

const SEMVER = /^\d+\.\d+\.\d+$/;

export class OtaConfigService {
  constructor(private readonly repo: ConfigRepository) {}

  async effective(): Promise<OtaConfig> {
    const override = await this.repo.getOtaConfig();
    return override ?? DEFAULT_OTA_CONFIG;
  }

  /** Weak ETag over the served body. */
  etag(config: OtaConfig): string {
    const hash = createHash('sha256')
      .update(JSON.stringify(config))
      .digest('hex')
      .slice(0, 16);
    return `W/"${config.configVersion}-${hash}"`;
  }

  private validate(patch: OtaConfigPatch): void {
    if (
      patch.minSupportedAppVersion !== undefined &&
      !SEMVER.test(patch.minSupportedAppVersion)
    ) {
      throw new BadRequestError('minSupportedAppVersion must be x.y.z');
    }
    if (
      patch.scanIntervalSeconds !== undefined &&
      (!Number.isInteger(patch.scanIntervalSeconds) ||
        patch.scanIntervalSeconds < 30 ||
        patch.scanIntervalSeconds > 86_400)
    ) {
      throw new BadRequestError('scanIntervalSeconds must be 30..86400');
    }
    if (
      patch.syncBatchSize !== undefined &&
      (!Number.isInteger(patch.syncBatchSize) ||
        patch.syncBatchSize < 1 ||
        patch.syncBatchSize > 200)
    ) {
      throw new BadRequestError('syncBatchSize must be 1..200');
    }
    if (
      patch.syncRetryMaxBackoffSeconds !== undefined &&
      (!Number.isInteger(patch.syncRetryMaxBackoffSeconds) ||
        patch.syncRetryMaxBackoffSeconds < 5 ||
        patch.syncRetryMaxBackoffSeconds > 3600)
    ) {
      throw new BadRequestError('syncRetryMaxBackoffSeconds must be 5..3600');
    }
  }

  /** REQ-OTA-003: admin write. configVersion is server-controlled. */
  async update(patch: OtaConfigPatch): Promise<OtaConfig> {
    this.validate(patch);
    const current = await this.effective();

    const next: OtaConfig = {
      configVersion: current.configVersion + 1,
      minSupportedAppVersion:
        patch.minSupportedAppVersion ?? current.minSupportedAppVersion,
      scanIntervalSeconds:
        patch.scanIntervalSeconds ?? current.scanIntervalSeconds,
      syncBatchSize: patch.syncBatchSize ?? current.syncBatchSize,
      syncRetryMaxBackoffSeconds:
        patch.syncRetryMaxBackoffSeconds ?? current.syncRetryMaxBackoffSeconds,
      featureFlags: patch.featureFlags ?? current.featureFlags,
      updatedAt: new Date().toISOString(),
    };

    await this.repo.putOtaConfig(next);
    return next;
  }
}
