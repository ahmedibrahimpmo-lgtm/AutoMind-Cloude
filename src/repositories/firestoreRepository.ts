/**
 * src/repositories/firestoreRepository.ts
 *
 * REQ-CLOUD-002 / REQ-CLOUD-012: The ONLY file in the codebase that
 * imports firebase-admin. Everything upstream depends on the
 * AutoMindRepository interface, so Firebase can be replaced by writing
 * a sibling of this file and changing one line in the factory.
 *
 * Firestore layout:
 *   vehicles/{token}                        -> state doc
 *   vehicles/{token}/diagnostics/{corrId}   -> immutable history
 *   vehicles/{token}/timeline/{autoId}      -> append-only events
 *   syncLedger/{idempotencyKey}             -> exactly-once guard
 */

import * as admin from 'firebase-admin';

import type {
  DiagnosticRecord,
  TimelineEvent,
  VehicleAnalytics,
  Severity,
} from '../domain/types';
import { worstSeverity } from '../domain/types';
import { EMPTY_ANALYTICS, type AutoMindRepository } from './types';

export class FirestoreRepository implements AutoMindRepository {
  private readonly db: admin.firestore.Firestore;

  constructor() {
    if (admin.apps.length === 0) {
      admin.initializeApp();
    }
    this.db = admin.firestore();
  }

  private vehicleRef(token: string) {
    return this.db.collection('vehicles').doc(token);
  }

  async ping(): Promise<void> {
    // Cheap round-trip that fails loudly if credentials are wrong.
    await this.db.collection('syncLedger').limit(1).get();
  }

  async hasProcessed(idempotencyKey: string): Promise<boolean> {
    const snap = await this.db
      .collection('syncLedger')
      .doc(idempotencyKey)
      .get();
    return snap.exists;
  }

  async markProcessed(
    idempotencyKey: string,
    correlationId: string,
  ): Promise<void> {
    await this.db.collection('syncLedger').doc(idempotencyKey).set({
      correlationId,
      processedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  /**
   * REQ-CLOUD-012: one transaction updates vehicle state and analytics
   * counters atomically, so concurrent uploads from the retry queue can
   * never corrupt the totals.
   */
  async saveDiagnostic(record: DiagnosticRecord): Promise<void> {
    const vehicle = this.vehicleRef(record.vehicleToken);
    const diagnostic = vehicle
      .collection('diagnostics')
      .doc(record.correlationId);

    const severity = worstSeverity(record.reports);

    const counterField: Record<Severity, string> = {
      CRITICAL: 'analytics.criticalCount',
      WARNING: 'analytics.warningCount',
      INFO: 'analytics.infoCount',
    };

    await this.db.runTransaction(async (tx) => {
      const vehicleSnap = await tx.get(vehicle);

      const existingCodes: string[] =
        (vehicleSnap.get('analytics.distinctCodes') as string[]) ?? [];
      const mergedCodes = Array.from(
        new Set([...existingCodes, ...record.codes]),
      ).sort();

      tx.set(diagnostic, {
        correlationId: record.correlationId,
        vehicleToken: record.vehicleToken,
        recordedAt: record.recordedAt,
        capturedAt: record.capturedAt,
        codes: record.codes,
        reports: record.reports,
      });

      const increments: Record<string, unknown> = {
        vehicleToken: record.vehicleToken,
        lastUpdatedAt: record.recordedAt,
        lastKnownSeverity: severity,
        'analytics.totalDiagnostics':
          admin.firestore.FieldValue.increment(1),
        'analytics.totalFaults': admin.firestore.FieldValue.increment(
          record.reports.length,
        ),
        'analytics.distinctCodes': mergedCodes,
      };

      for (const report of record.reports) {
        const field = counterField[report.severity];
        increments[field] = admin.firestore.FieldValue.increment(1);
      }

      tx.set(vehicle, increments, { merge: true });
    });
  }

  async appendTimeline(
    vehicleToken: string,
    event: TimelineEvent,
  ): Promise<void> {
    await this.vehicleRef(vehicleToken).collection('timeline').add(event);
  }

  async latestDiagnostic(
    vehicleToken: string,
  ): Promise<DiagnosticRecord | null> {
    const snap = await this.vehicleRef(vehicleToken)
      .collection('diagnostics')
      .orderBy('recordedAt', 'desc')
      .limit(1)
      .get();

    const doc = snap.docs[0];
    if (!doc) return null;
    return doc.data() as DiagnosticRecord;
  }

  async listDiagnostics(
    vehicleToken: string,
    limit: number,
  ): Promise<DiagnosticRecord[]> {
    const snap = await this.vehicleRef(vehicleToken)
      .collection('diagnostics')
      .orderBy('recordedAt', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as DiagnosticRecord);
  }

  async analytics(vehicleToken: string): Promise<VehicleAnalytics> {
    const snap = await this.vehicleRef(vehicleToken).get();
    if (!snap.exists) return EMPTY_ANALYTICS;
    const a = snap.get('analytics') as Partial<VehicleAnalytics> | undefined;
    if (!a) return EMPTY_ANALYTICS;
    return {
      totalDiagnostics: a.totalDiagnostics ?? 0,
      totalFaults: a.totalFaults ?? 0,
      criticalCount: a.criticalCount ?? 0,
      warningCount: a.warningCount ?? 0,
      infoCount: a.infoCount ?? 0,
      distinctCodes: a.distinctCodes ?? [],
    };
  }
}
