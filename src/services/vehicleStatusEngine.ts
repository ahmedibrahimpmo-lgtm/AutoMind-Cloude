/**
 * src/services/vehicleStatusEngine.ts
 * REQ-STATUS-010..012: Server-side Vehicle Status Engine.
 *
 * Mirrors the on-device engine but from the platform's vantage point.
 * The phone knows its own Bluetooth link; only the cloud knows whether
 * the vehicle has actually reported in.
 *
 * Every value is DERIVED from stored facts. Nothing here is invented.
 */

import type { AutoMindRepository } from '../repositories/types';
import type { VehicleRepository } from '../repositories/platform';
import type {
  ServerSyncHealth,
  VehicleOnlineState,
  VehicleStatusView,
} from '../domain/vehicle';
import { worstSeverity } from '../domain/types';

export class VehicleStatusEngine {
  constructor(
    private readonly diagnostics: AutoMindRepository,
    private readonly vehicles: VehicleRepository,
    /** A vehicle is ONLINE if it pinged within this window. */
    private readonly onlineWindowMs: number = 5 * 60_000,
    /** Sync is STALE if the newest diagnostic is older than this. */
    private readonly staleAfterMs: number = 24 * 60 * 60_000,
  ) {}

  async heartbeat(vehicleToken: string): Promise<string> {
    const at = new Date().toISOString();
    await this.vehicles.touchHeartbeat(vehicleToken, at);
    return at;
  }

  private onlineState(lastSeenAt: string | null, now: number): VehicleOnlineState {
    if (lastSeenAt === null) return 'NEVER_CONNECTED';
    const seen = Date.parse(lastSeenAt);
    if (Number.isNaN(seen)) return 'NEVER_CONNECTED';
    return now - seen <= this.onlineWindowMs ? 'ONLINE' : 'OFFLINE';
  }

  private syncHealth(lastDiagnosticAt: string | null, now: number): ServerSyncHealth {
    if (lastDiagnosticAt === null) return 'UNKNOWN';
    const at = Date.parse(lastDiagnosticAt);
    if (Number.isNaN(at)) return 'UNKNOWN';
    return now - at <= this.staleAfterMs ? 'HEALTHY' : 'STALE';
  }

  async status(vehicleToken: string): Promise<VehicleStatusView> {
    const now = Date.now();

    const [lastSeenAt, latest, analytics] = await Promise.all([
      this.vehicles.getHeartbeat(vehicleToken),
      this.diagnostics.latestDiagnostic(vehicleToken),
      this.diagnostics.analytics(vehicleToken),
    ]);

    const lastDiagnosticAt = latest?.recordedAt ?? null;

    return {
      vehicleToken,
      onlineState: this.onlineState(lastSeenAt, now),
      lastSeenAt,
      lastDiagnosticAt,
      lastKnownSeverity: latest ? worstSeverity(latest.reports) : null,
      syncHealth: this.syncHealth(lastDiagnosticAt, now),
      analytics,
    };
  }
}
