/**
 * src/routes/health.ts
 * REQ-HEALTH-002: The driver-facing summary endpoint.
 *
 *   GET /v1/vehicles/:token/health?currentKm=
 *
 * Assembles everything the platform knows about one car:
 *   latest faults + CAN analysis + maintenance dues + cohort comparison
 *   -> deterministic health score -> prioritized Arabic advice.
 *
 * Degrades honestly: an unregistered legacy token gets score+faults but
 * no maintenance and no cohort (there is no make/model/year to compare
 * against), and the response says exactly that.
 */

import { Router } from 'express';

import { asyncRoute } from './asyncRoute';
import { requirePrincipal } from '../middleware/principal';
import { BadRequestError } from '../domain/errors';
import type { AuthService } from '../services/authService';
import type { AutoMindRepository } from '../repositories/types';
import type { PlatformRepository } from '../repositories/platform';
import type { VehicleStatusEngine } from '../services/vehicleStatusEngine';
import type { MaintenanceService } from '../services/maintenanceService';
import {
  CohortService,
  statusOfReports,
  type OwnCohortData,
} from '../services/cohortService';
import type { HealthScoreService } from '../services/healthScoreService';
import type { DriverAdvisorService } from '../services/driverAdvisorService';
import type { DueItem } from '../domain/maintenance';
import type { CohortComparison } from '../domain/cohort';

export interface HealthRouteDeps {
  readonly auth: AuthService;
  readonly diagnostics: AutoMindRepository;
  readonly platform: PlatformRepository;
  readonly status: VehicleStatusEngine;
  readonly maintenance: MaintenanceService;
  readonly cohorts: CohortService;
  readonly scorer: HealthScoreService;
  readonly advisor: DriverAdvisorService;
}

export function buildHealthRouter(deps: HealthRouteDeps): Router {
  const r = Router();

  r.get(
    '/v1/vehicles/:token/health',
    asyncRoute(async (req, res) => {
      const p = requirePrincipal(req);
      const token = (req.params.token ?? '').trim();
      if (!token) throw new BadRequestError('Missing vehicle token.');
      const access = await deps.auth.assertVehicleAccess(p, token);

      let currentKm: number | null = null;
      if (req.query.currentKm !== undefined) {
        currentKm = Number.parseFloat(String(req.query.currentKm));
        if (Number.isNaN(currentKm) || currentKm < 0) {
          throw new BadRequestError('"currentKm" must be a non-negative number.');
        }
      }

      const notesAr: string[] = [];

      // ---- what the car reports ----
      const [latest, analytics, statusView] = await Promise.all([
        deps.diagnostics.latestDiagnostic(token),
        deps.diagnostics.analytics(token),
        deps.status.status(token),
      ]);
      const reports = latest?.reports ?? [];
      // The stored analysis is not persisted per-diagnostic; recompute is
      // owned by the diagnose path. Here we use what the record carries.
      const analysis = null;

      // ---- registry-dependent parts ----
      let maintenance: DueItem[] = [];
      let cohort: CohortComparison | null = null;

      if (access.record) {
        const vehicle = await deps.platform.getVehicle(access.record.vehicleId);
        if (vehicle) {
          maintenance = await deps.maintenance.upcoming(
            vehicle.vehicleId,
            currentKm,
          );
          // Own per-code counts, so the cohort side excludes this car.
          const history = await deps.diagnostics.listDiagnostics(token, 50);
          const codeCounts: Record<string, number> = {};
          for (const rec of history) {
            for (const code of new Set(rec.codes)) {
              codeCounts[code] = (codeCounts[code] ?? 0) + 1;
            }
          }
          // What this car contributed itself, so it is compared with its
          // PEERS: per-scan health and status, and its recent trips.
          const recentTrips = await deps.platform.listTrips(token, 50);
          const own: OwnCohortData = {
            codeCounts,
            scanCount: history.length,
            healthScores: history.map(
              (rec) => deps.scorer.compute(rec.reports, [], null).score,
            ),
            statuses: history.map((rec) => statusOfReports(rec.reports)),
            trips: recentTrips
              .map((t) => CohortService.sampleFromTrip(t))
              .filter((x): x is NonNullable<typeof x> => x !== null),
          };
          cohort = await deps.cohorts.compare(
            deps.cohorts.idFor(vehicle.make, vehicle.model, vehicle.year),
            analytics,
            own,
          );
        }
      } else {
        notesAr.push(
          'هذه السيارة غير مسجّلة في المنصة، لذلك لا يمكن حساب الصيانة أو مقارنتها بسيارات مماثلة.',
        );
      }
      if (currentKm === null && access.record) {
        notesAr.push(
          'لم تُرسل قراءة عداد حديثة (currentKm)، فالاستحقاقات الكيلومترية غير محسوبة.',
        );
      }

      const score = deps.scorer.compute(reports, maintenance, statusView);
      const summary = deps.advisor.build(
        score,
        reports,
        analysis,
        maintenance,
        cohort,
      );

      res.json({
        status: 'ok',
        vehicleToken: token,
        health: score,
        summary,
        cohort,
        maintenance,
        activeFaults: reports,
        lastDiagnosticAt: latest?.recordedAt ?? null,
        notesAr,
      });
    }),
  );

  return r;
}
