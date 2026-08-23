/**
 * src/services/vehicleStateService.ts
 *
 * REQ-CLOUD-014: Serves GET /v1/vehicles/{token}/state.
 * This is what the phone shows in Scenario 3 (no Bluetooth link, but
 * internet is up): "Vehicle not connected. Showing latest synchronized
 * information."
 *
 * A vehicle that has never uploaded returns an empty report list with
 * status ok — that is not an error, it is the "never connected" state.
 */

import type {
  VehicleStateResponse,
  VehicleAnalytics,
} from '../domain/types';
import { worstSeverity } from '../domain/types';
import type { AutoMindRepository } from '../repositories/types';

export class VehicleStateService {
  constructor(private readonly repo: AutoMindRepository) {}

  async latest(vehicleToken: string): Promise<VehicleStateResponse> {
    const [record, analytics]: [
      Awaited<ReturnType<AutoMindRepository['latestDiagnostic']>>,
      VehicleAnalytics,
    ] = await Promise.all([
      this.repo.latestDiagnostic(vehicleToken),
      this.repo.analytics(vehicleToken),
    ]);

    if (!record) {
      return {
        status: 'ok',
        vehicleToken,
        lastUpdatedAt: null,
        lastKnownSeverity: null,
        reports: [],
        analytics,
      };
    }

    return {
      status: 'ok',
      vehicleToken,
      lastUpdatedAt: record.recordedAt,
      lastKnownSeverity: worstSeverity(record.reports),
      reports: record.reports,
      analytics,
    };
  }
}
