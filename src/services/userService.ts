/**
 * src/services/userService.ts
 * REQ-USER-002: Profile lifecycle. Users are created lazily on first
 * authenticated request (Firebase mode) so there is no signup endpoint
 * to keep in sync with the identity provider.
 */

import type { Role } from '../domain/principal';
import type { UserRecord, UserPatch, DeviceTokenRecord } from '../domain/user';
import type { UserRepository } from '../repositories/platform';
import { BadRequestError, NotFoundError } from '../domain/errors';

const VALID_PLATFORMS = ['android', 'ios', 'web'] as const;

export class UserService {
  constructor(private readonly repo: UserRepository) {}

  /** Idempotent. Returns the persisted record, creating it if absent. */
  async ensureUser(uid: string): Promise<UserRecord> {
    const existing = await this.repo.getUser(uid);
    if (existing) return existing;

    const now = new Date().toISOString();
    const created: UserRecord = {
      uid,
      displayName: null,
      email: null,
      phone: null,
      locale: 'ar-EG',
      roles: ['user'],
      createdAt: now,
      updatedAt: now,
    };
    await this.repo.createUser(created);
    return created;
  }

  async getProfile(uid: string): Promise<UserRecord> {
    const user = await this.repo.getUser(uid);
    if (!user) throw new NotFoundError(`User ${uid} not found.`);
    return user;
  }

  async updateProfile(uid: string, patch: UserPatch): Promise<UserRecord> {
    if (patch.displayName !== undefined && patch.displayName.length > 120) {
      throw new BadRequestError('displayName too long (max 120).');
    }
    if (patch.locale !== undefined && !/^[a-z]{2}(-[A-Z]{2})?$/.test(patch.locale)) {
      throw new BadRequestError('locale must look like "ar" or "ar-EG".');
    }
    await this.ensureUser(uid);
    return this.repo.updateUser(uid, patch);
  }

  async setRoles(uid: string, roles: readonly Role[]): Promise<void> {
    await this.ensureUser(uid);
    await this.repo.setRoles(uid, roles);
  }

  async registerDevice(
    uid: string,
    token: string,
    platform: string,
  ): Promise<DeviceTokenRecord> {
    if (token.trim().length < 10) {
      throw new BadRequestError('Device token looks invalid.');
    }
    if (!(VALID_PLATFORMS as readonly string[]).includes(platform)) {
      throw new BadRequestError(
        `platform must be one of ${VALID_PLATFORMS.join(' | ')}`,
      );
    }
    await this.ensureUser(uid);
    const record: DeviceTokenRecord = {
      token: token.trim(),
      platform: platform as DeviceTokenRecord['platform'],
      registeredAt: new Date().toISOString(),
    };
    await this.repo.addDeviceToken(uid, record);
    return record;
  }

  async unregisterDevice(uid: string, token: string): Promise<void> {
    await this.repo.removeDeviceToken(uid, token);
  }

  async deviceTokens(uid: string): Promise<string[]> {
    const devices = await this.repo.listDeviceTokens(uid);
    return devices.map((d) => d.token);
  }
}
