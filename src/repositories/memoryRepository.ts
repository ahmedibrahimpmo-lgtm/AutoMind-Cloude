/**
 * src/repositories/memoryRepository.ts
 *
 * REQ-CLOUD-013: A real, fully-functional adapter backed by process
 * memory. This is NOT mock data and NOT a stub — it implements every
 * method with correct semantics (idempotency, counters, ordering).
 *
 * Purpose: lets you run the complete phone -> gateway -> analysis ->
 * phone loop on a laptop before a Firebase project exists.
 *
 * config.ts REFUSES to boot this driver when NODE_ENV=production,
 * because process memory is not durable storage.
 */

import type {
  DiagnosticRecord,
  TimelineEvent,
  VehicleAnalytics,
} from '../domain/types';
import { EMPTY_ANALYTICS, type AutoMindRepository } from './types';

interface VehicleBucket {
  diagnostics: DiagnosticRecord[];
  timeline: TimelineEvent[];
  analytics: VehicleAnalytics;
}

export class MemoryRepository implements AutoMindRepository {
  private readonly ledger = new Map<string, string>();
  private readonly vehicles = new Map<string, VehicleBucket>();

  private bucket(token: string): VehicleBucket {
    let b = this.vehicles.get(token);
    if (!b) {
      b = { diagnostics: [], timeline: [], analytics: { ...EMPTY_ANALYTICS } };
      this.vehicles.set(token, b);
    }
    return b;
  }

  async ping(): Promise<void> {
    /* always healthy */
  }

  async hasProcessed(idempotencyKey: string): Promise<boolean> {
    return this.ledger.has(idempotencyKey);
  }

  async markProcessed(
    idempotencyKey: string,
    correlationId: string,
  ): Promise<void> {
    this.ledger.set(idempotencyKey, correlationId);
  }

  async saveDiagnostic(record: DiagnosticRecord): Promise<void> {
    const b = this.bucket(record.vehicleToken);
    b.diagnostics.push(record);
    b.diagnostics.sort((x, y) => y.recordedAt.localeCompare(x.recordedAt));

    const a = b.analytics;
    const distinct = new Set([...a.distinctCodes, ...record.codes]);

    let critical = a.criticalCount;
    let warning = a.warningCount;
    let info = a.infoCount;
    for (const r of record.reports) {
      if (r.severity === 'CRITICAL') critical++;
      else if (r.severity === 'WARNING') warning++;
      else info++;
    }

    b.analytics = {
      totalDiagnostics: a.totalDiagnostics + 1,
      totalFaults: a.totalFaults + record.reports.length,
      criticalCount: critical,
      warningCount: warning,
      infoCount: info,
      distinctCodes: Array.from(distinct).sort(),
    };
  }

  async appendTimeline(
    vehicleToken: string,
    event: TimelineEvent,
  ): Promise<void> {
    this.bucket(vehicleToken).timeline.push(event);
  }

  async latestDiagnostic(
    vehicleToken: string,
  ): Promise<DiagnosticRecord | null> {
    const b = this.vehicles.get(vehicleToken);
    return b?.diagnostics[0] ?? null;
  }

  async listDiagnostics(
    vehicleToken: string,
    limit: number,
  ): Promise<DiagnosticRecord[]> {
    const b = this.vehicles.get(vehicleToken);
    if (!b) return [];
    return b.diagnostics.slice(0, limit);
  }

  async analytics(vehicleToken: string): Promise<VehicleAnalytics> {
    return this.vehicles.get(vehicleToken)?.analytics ?? EMPTY_ANALYTICS;
  }
}
