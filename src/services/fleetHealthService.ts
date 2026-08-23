/**
 * src/services/fleetHealthService.ts
 * REQ-FLEETHEALTH-002: The operator's triage rollup.
 *
 * Reuses the existing per-vehicle HealthScoreService — no new scoring
 * logic, so a fleet score means exactly what a driver's score means.
 * Produces a worst-first queue plus band/critical/overdue counts.
 *
 * Scale honesty: this scores each vehicle in the fleet on demand. For a
 * few hundred cars per fleet that is fine within a request. For very large
 * fleets the right shape is a periodically-materialized fleet summary
 * doc (a scheduled job writing FleetHealthSummary), read in O(1). The
 * service is structured so that swap is additive — the caller reads a
 * summary; only its construction moves to a job. Documented, not hidden.
 */

import type {
  FleetHealthSummary, FleetVehicleHealth,
} from '../domain/fleetHealth';
import type { HealthBand } from './healthScoreService';
import type { HealthScoreService } from './healthScoreService';
import type { MaintenanceService } from './maintenanceService';
import type { VehicleStatusEngine } from './vehicleStatusEngine';
import type { AutoMindRepository } from '../repositories/types';
import type {
  OrganizationRepository, VehicleRepository,
} from '../repositories/platform';

const WORST_LIMIT = 20;

const EMPTY_BANDS: Record<HealthBand, number> = {
  EXCELLENT: 0, GOOD: 0, NEEDS_ATTENTION: 0, CRITICAL: 0,
};

export class FleetHealthService {
  constructor(
    private readonly orgs: OrganizationRepository,
    private readonly vehicles: VehicleRepository,
    private readonly diagnostics: AutoMindRepository,
    private readonly status: VehicleStatusEngine,
    private readonly maintenance: MaintenanceService,
    private readonly scorer: HealthScoreService,
  ) {}

  async summarize(fleetId: string): Promise<FleetHealthSummary> {
    const fleet = await this.orgs.getFleet(fleetId);
    const members = await this.orgs.listFleetVehicles(fleetId);

    const bands: Record<HealthBand, number> = { ...EMPTY_BANDS };
    const rows: FleetVehicleHealth[] = [];
    let critical = 0;
    let overdue = 0;
    let scored = 0;

    for (const fv of members) {
      const vehicle = await this.vehicles.getVehicle(fv.vehicleId);
      if (!vehicle) continue;

      // Find a token to read runtime diagnostics (keyed by token).
      const tokens = await this.vehicles.listVehicleTokens(fv.vehicleId);
      const activeToken = tokens.find((t) => t.revokedAt === null) ?? tokens[0];

      let reports = activeToken
        ? (await this.diagnostics.latestDiagnostic(activeToken.token))?.reports ?? []
        : [];
      const statusView = activeToken
        ? await this.status.status(activeToken.token)
        : null;
      const due = await this.maintenance.upcoming(fv.vehicleId, null);

      const score = this.scorer.compute(reports, due, statusView);
      scored++;
      bands[score.band] += 1;

      const criticalFaults = reports.filter(
        (r) => r.severity === 'CRITICAL' && r.severityKnown !== false,
      ).length;
      const overdueCount = due.filter((d) => d.state === 'OVERDUE').length;
      if (criticalFaults > 0) critical++;
      if (overdueCount > 0) overdue++;

      rows.push({
        vehicleId: fv.vehicleId,
        label: `${vehicle.make} ${vehicle.model} ${vehicle.year}`,
        score: score.score,
        band: score.band,
        criticalFaults,
        overdueMaintenance: overdueCount,
        lastDiagnosticAt: activeToken
          ? (await this.diagnostics.latestDiagnostic(activeToken.token))?.recordedAt ?? null
          : null,
      });
    }

    rows.sort((a, b) => a.score - b.score); // worst first

    const notesAr: string[] = [];
    if (members.length === 0) {
      notesAr.push('لا توجد مركبات في هذا الأسطول بعد.');
    }
    if (scored < members.length) {
      notesAr.push(`${members.length - scored} مركبة بدون بيانات كافية للتقييم.`);
    }

    return {
      fleetId,
      fleetName: fleet?.name ?? fleetId,
      vehicleCount: members.length,
      scoredCount: scored,
      bands,
      criticalVehicles: critical,
      overdueVehicles: overdue,
      worstVehicles: rows.slice(0, WORST_LIMIT),
      notesAr,
    };
  }
}
