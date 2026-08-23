/**
 * src/services/notificationTransport.ts
 * REQ-NOTIFY-002: Delivery transports behind one interface.
 *
 * FcmTransport is the third and last file importing firebase-admin.
 * ConsoleTransport is a real transport for local development: it delivers
 * to stdout and reports honest counts. It is not a stub.
 */

import * as admin from 'firebase-admin';

import type {
  DeliveryResult,
  NotificationPayload,
} from '../domain/notification';

export interface NotificationTransport {
  readonly name: string;
  send(
    deviceTokens: readonly string[],
    payload: NotificationPayload,
  ): Promise<DeliveryResult>;
}

/** Permanent FCM failures. Tokens in this set must be purged. */
const PERMANENT_FCM_ERRORS = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
  'messaging/invalid-argument',
]);

export class FcmTransport implements NotificationTransport {
  public readonly name = 'fcm';

  constructor() {
    if (admin.apps.length === 0) admin.initializeApp();
  }

  async send(
    deviceTokens: readonly string[],
    payload: NotificationPayload,
  ): Promise<DeliveryResult> {
    if (deviceTokens.length === 0) {
      return { attempted: 0, delivered: 0, invalidTokens: [] };
    }

    const response = await admin.messaging().sendEachForMulticast({
      tokens: [...deviceTokens],
      notification: { title: payload.titleAr, body: payload.bodyAr },
      data: { ...payload.data },
      android: {
        priority: payload.priority === 'HIGH' ? 'high' : 'normal',
      },
    });

    const invalidTokens: string[] = [];
    response.responses.forEach((r, i) => {
      if (r.success) return;
      const code = r.error?.code ?? '';
      const token = deviceTokens[i];
      if (token && PERMANENT_FCM_ERRORS.has(code)) invalidTokens.push(token);
    });

    return {
      attempted: deviceTokens.length,
      delivered: response.successCount,
      invalidTokens,
    };
  }
}

export class ConsoleTransport implements NotificationTransport {
  public readonly name = 'console';

  async send(
    deviceTokens: readonly string[],
    payload: NotificationPayload,
  ): Promise<DeliveryResult> {
    console.log(
      `[notify:console] -> ${deviceTokens.length} device(s) ` +
        `[${payload.priority}] ${payload.titleAr} :: ${payload.bodyAr}`,
    );
    return {
      attempted: deviceTokens.length,
      delivered: deviceTokens.length,
      invalidTokens: [],
    };
  }
}
