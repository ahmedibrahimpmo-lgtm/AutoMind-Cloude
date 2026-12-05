/**
 * src/routes/health.ts
 * REQ-HEALTH-002: The driver-facing summary endpoint.
 *
 *   GET  /v1/vehicles/:token/health?currentKm=
 *   POST /v1/vehicles/:token/today   (REQ-DAILY-003: + readiness, strain, plans)
 *
 * Assembles everything the platform knows about one car:
 *   latest faults + CAN analysis + maintenance dues + cohort comparison
 *   -> deterministic health score -> prioritized Arabic advice.
 *
 * Degrades honestly: an unregistered legacy token gets score+faults but
 * no maintenance and no cohort (there is no make/model/year to compare
 * against), and the response says exactly that.
 */

import { Router, type Request } from 'express';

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
import type { TripRecord } from '../domain/trip';
import {
  healthLevel,
  type DailyScoreService,
  type LiveReadings,
} from '../services/dailyScoreService';
import type { ImprovementService } from '../services/improvementService';
import { HighlightsService } from '../services/highlightsService';
import type { Highlight } from '../domain/reading';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Live readings from the phone; anything malformed is a 400, anything absent is null. */
function parseLive(raw: unknown): LiveReadings {
  const v = isRecord(raw) ? raw : {};
  const num = (field: string, lo: number, hi: number): number | null => {
    const n = v[field];
    if (n === undefined || n === null) return null;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) {
      throw new BadRequestError(`"live.${field}" must be a number from ${lo} to ${hi}.`);
    }
    return n;
  };
  return {
    batteryVolts: num('batteryVolts', 0, 30),
    rpm: num('rpm', 0, 16_000),
    coolantC: num('coolantC', -40, 215),
    restVolts: num('restVolts', 0, 30),
  };
}

export interface HealthRouteDeps {
  readonly auth: AuthService;
  readonly diagnostics: AutoMindRepository;
  readonly platform: PlatformRepository;
  readonly status: VehicleStatusEngine;
  readonly maintenance: MaintenanceService;
  readonly cohorts: CohortService;
  readonly scorer: HealthScoreService;
  readonly advisor: DriverAdvisorService;
  readonly daily: DailyScoreService;
  readonly improvements: ImprovementService;
  /** REQ-HIGHLIGHT-002; defaults to the standard rules. */
  readonly highlights?: HighlightsService;
}

export function buildHealthRouter(deps: HealthRouteDeps): Router {
  const r = Router();
  const highlighter = deps.highlights ?? new HighlightsService();

  /**
   * REQ-HIGHLIGHT-001: keeps this check (live readings + score) and finds
   * the trends over the last 30 days. Best-effort: a storage hiccup never
   * costs the driver the day's scores.
   */
  async function recordAndHighlight(
    token: string,
    live: LiveReadings,
    healthScore: number | null,
    trips: readonly TripRecord[],
  ): Promise<Highlight[]> {
    const now = Date.now();
    try {
      await deps.platform.saveReading({
        readingId: `${token}-${Math.floor(now / 600_000)}`,
        vehicleToken: token,
        at: new Date(now).toISOString(),
        batteryVolts: live.batteryVolts,
        restVolts: live.restVolts,
        rpm: live.rpm,
        coolantC: live.coolantC,
        healthScore,
      });
    } catch {
      // keep going: the highlights below still use the stored history
    }
    try {
      const readings = await deps.platform.listReadings(
        token,
        new Date(now - 30 * 86_400_000).toISOString(),
        300,
      );
      return highlighter.build({ readings, trips, now });
    } catch {
      return [];
    }
  }

  /** Everything the platform knows about one car, scored. */
  async function assemble(req: Request, token: string, currentKm: number | null) {
    const p = requirePrincipal(req);
    const access = await deps.auth.assertVehicleAccess(p, token);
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
    let recentTrips: TripRecord[] = [];

    if (access.record) {
      recentTrips = await deps.platform.listTrips(token, 50);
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
        cohort = await deps.cohorts.compareBest(vehicle, analytics, own);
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

    return {
      view: {
        status: 'ok' as const,
        vehicleToken: token,
        health: score,
        summary,
        cohort,
        maintenance,
        activeFaults: reports,
        lastDiagnosticAt: latest?.recordedAt ?? null,
        notesAr,
      },
      reports,
      maintenance,
      score,
      recentTrips,
    };
  }

  function parseKm(raw: unknown): number | null {
    if (raw === undefined || raw === null || raw === '') return null;
    const km = typeof raw === 'number' ? raw : Number.parseFloat(String(raw));
    if (Number.isNaN(km) || km < 0) {
      throw new BadRequestError('"currentKm" must be a non-negative number.');
    }
    return km;
  }

  function tokenOf(req: Request): string {
    const token = (req.params.token ?? '').trim();
    if (!token) throw new BadRequestError('Missing vehicle token.');
    return token;
  }

  r.get(
    '/v1/vehicles/:token/health',
    asyncRoute(async (req, res) => {
      const token = tokenOf(req);
      const { view } = await assemble(req, token, parseKm(req.query.currentKm));
      res.json(view);
    }),
  );

  /**
   * REQ-DAILY-003: POST /v1/vehicles/:token/today
   * Body (all optional): { currentKm, live: { batteryVolts, rpm, coolantC, restVolts } }
   * Returns the health view plus Trip Readiness, Driving Strain, the
   * one-line verdict and the ordered improvement plans.
   */
  r.post(
    '/v1/vehicles/:token/today',
    asyncRoute(async (req, res) => {
      const token = tokenOf(req);
      const body = isRecord(req.body) ? req.body : {};
      const live = parseLive(body.live);
      const a = await assemble(req, token, parseKm(body.currentKm));

      const readiness = deps.daily.readiness(a.reports, a.maintenance, live);
      const strain = deps.daily.strain(a.recentTrips);
      const { plans, healthAfterFixes } = deps.improvements.build(
        a.score,
        a.reports,
        a.maintenance,
        readiness,
        strain,
      );
      const top = plans.find((p) => p.level !== 'GOOD');
      const verdict = deps.daily.verdict(
        a.score,
        readiness,
        strain,
        top ? { ar: top.titleAr, en: top.titleEn, eg: top.titleEg } : null,
      );

      const highlights = await recordAndHighlight(
        token,
        live,
        a.score.score,
        a.recentTrips,
      );

      res.json({
        ...a.view,
        today: {
          highlights,
          verdict,
          health: {
            score: a.score.score,
            level: healthLevel(a.score.score),
            afterFixes: healthAfterFixes,
          },
          readiness,
          strain,
          improvements: plans,
        },
      });
    }),
  );

  return r;
}
