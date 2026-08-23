/**
 * src/domain/notification.ts
 * REQ-NOTIFY-001: Notification records and delivery payloads.
 */

export type NotificationPriority = 'HIGH' | 'NORMAL';

export interface NotificationRecord {
  readonly id: string;
  readonly uid: string;
  readonly vehicleToken: string | null;
  readonly titleAr: string;
  readonly bodyAr: string;
  readonly priority: NotificationPriority;
  readonly createdAt: string;
  readonly readAt: string | null;
  /** FCM data payload values must be strings. */
  readonly data: Readonly<Record<string, string>>;
}

/** What a transport actually delivers. */
export interface NotificationPayload {
  readonly titleAr: string;
  readonly bodyAr: string;
  readonly priority: NotificationPriority;
  readonly data: Readonly<Record<string, string>>;
}

export interface DeliveryResult {
  readonly attempted: number;
  readonly delivered: number;
  /** Tokens the provider reported as permanently invalid. */
  readonly invalidTokens: string[];
}
