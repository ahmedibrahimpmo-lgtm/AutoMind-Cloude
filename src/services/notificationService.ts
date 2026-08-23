/**
 * src/services/notificationService.ts
 * REQ-NOTIFY-003: Persist-then-deliver.
 *
 * The notification record is written BEFORE delivery is attempted, so a
 * push that fails is still visible in the user's in-app inbox. This
 * mirrors the offline-first ordering used on the device.
 *
 * Invalid device tokens reported by the transport are purged immediately.
 */

import { randomUUID } from 'node:crypto';

import type {
  DeliveryResult,
  NotificationPayload,
  NotificationRecord,
} from '../domain/notification';
import type { NotificationRepository } from '../repositories/platform';
import { NotFoundError } from '../domain/errors';
import type { NotificationTransport } from './notificationTransport';
import type { UserService } from './userService';

export const MAX_NOTIFICATION_PAGE = 100;

export class NotificationService {
  constructor(
    private readonly repo: NotificationRepository,
    private readonly users: UserService,
    private readonly transport: NotificationTransport,
  ) {}

  get transportName(): string {
    return this.transport.name;
  }

  /**
   * Delivers to every device owned by `uid`. Returns the stored record
   * plus honest delivery counts.
   */
  async notifyUser(
    uid: string,
    vehicleToken: string | null,
    payload: NotificationPayload,
  ): Promise<{ record: NotificationRecord; delivery: DeliveryResult }> {
    const record: NotificationRecord = {
      id: randomUUID(),
      uid,
      vehicleToken,
      titleAr: payload.titleAr,
      bodyAr: payload.bodyAr,
      priority: payload.priority,
      createdAt: new Date().toISOString(),
      readAt: null,
      data: payload.data,
    };

    // 1. Durable first.
    await this.repo.saveNotification(record);

    // 2. Then push. A transport failure never loses the record.
    const tokens = await this.users.deviceTokens(uid);
    let delivery: DeliveryResult = {
      attempted: 0,
      delivered: 0,
      invalidTokens: [],
    };

    try {
      delivery = await this.transport.send(tokens, payload);
    } catch (err) {
      console.error(
        `[notify] transport ${this.transport.name} failed for ${uid}:`,
        (err as Error).message,
      );
    }

    // 3. Purge tokens the provider rejected permanently.
    for (const dead of delivery.invalidTokens) {
      await this.users.unregisterDevice(uid, dead);
    }

    return { record, delivery };
  }

  async list(uid: string, limit: number): Promise<NotificationRecord[]> {
    const capped = Math.min(Math.max(limit, 1), MAX_NOTIFICATION_PAGE);
    return this.repo.listNotifications(uid, capped);
  }

  async markRead(uid: string, id: string): Promise<void> {
    try {
      await this.repo.markNotificationRead(uid, id, new Date().toISOString());
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      throw err;
    }
  }
}
