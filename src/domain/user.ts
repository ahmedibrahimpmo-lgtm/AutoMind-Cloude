/**
 * src/domain/user.ts
 * REQ-USER-001: User profile and registered push devices.
 */

import type { Role } from './principal';

export type DevicePlatform = 'android' | 'ios' | 'web';

export interface UserRecord {
  readonly uid: string;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly locale: string;
  readonly roles: readonly Role[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UserPatch {
  readonly displayName?: string;
  readonly phone?: string;
  readonly locale?: string;
}

export interface DeviceTokenRecord {
  /** FCM registration token. */
  readonly token: string;
  readonly platform: DevicePlatform;
  readonly registeredAt: string;
}
