/**
 * src/services/diagnosticPipeline.ts
 * REQ-RULES-003 / REQ-NOTIFY-004 / REQ-SYNC-021:
 *
 * Wraps DiagnosisService with post-analysis effects. DiagnosisService is
 * untouched and still usable standalone.
 *
 * Ordering guarantee: the diagnosis is committed and returned even if
 * every downstream effect fails. Rules, notifications, and the change
 * feed are best-effort side channels — never a reason to deny a driver
 * their fault report.
 */

import type { AcpMessage } from '../protocol/acp';
import type { DiagnoseResponse } from '../domain/types';
import type { RuleAction } from '../domain/rules';
import type { NotificationPriority } from '../domain/notification';
import type { AutoMindRepository } from '../repositories/types';
import type { AuthService } from './authService';
import type { DiagnosisService } from './diagnosisService';
import type { NotificationService } from './notificationService';
import type { RulesEngine } from './rulesEngine';
import type { SyncEngineService } from './syncEngineService';
import type { VehicleProfileService } from './vehicleProfileService';
import { statusOfReports, type CohortService } from './cohortService';
import type { FleetSnapshotService } from './fleetSnapshotService';
import { HealthScoreService } from './healthScoreService';
import type { VehicleRepository } from '../repositories/platform';

/** Anything that can turn an envelope into a diagnosis. */
export interface DiagnosisRunner {
  analyze(msg: AcpMessage): Promise<DiagnoseResponse>;
}

const HISTORY_DEPTH = 20;

export class DiagnosticPipeline implements DiagnosisRunner {
  /** Pure and stateless: scores each scan for the cohort aggregates. */
  private readonly scorer = new HealthScoreService();

  constructor(
    private readonly diagnosis: DiagnosisService,
    private readonly rules: RulesEngine,
    private readonly notifications: NotificationService,
    private readonly sync: SyncEngineService,
    private readonly auth: AuthService,
    private readonly repo: AutoMindRepository,
    /** REQ-PROFILE-003: token -> vehicle -> profile -> DTC pack chain. */
    private readonly profiles: VehicleProfileService,
    /** REQ-COHORT-004: fleet aggregates, updated per diagnostic. */
    private readonly cohorts?: CohortService,
    private readonly vehicles?: VehicleRepository,
    /** REQ-FLEETDASH-003: the per-vehicle summary the dashboard reads. */
    private readonly snapshots?: FleetSnapshotService,
  ) {}

  async analyze(msg: AcpMessage): Promise<DiagnoseResponse> {
    // The phone never sends make/model. The cloud already knows the car.
    const profile = await this.profiles.forToken(msg.vehicle.token);
    const result = await this.diagnosis.analyze(msg, profile);

    // Effects must never surface as a diagnosis failure.
    try {
      await this.runEffects(msg, result);
    } catch (err) {
      console.error(
        '[pipeline] post-analysis effects failed:',
        (err as Error).message,
      );
    }

    return result;
  }

  private async runEffects(
    msg: AcpMessage,
    result: DiagnoseResponse,
  ): Promise<void> {
    const vehicleToken = msg.vehicle.token;

    const [analytics, history] = await Promise.all([
      this.repo.analytics(vehicleToken),
      this.repo.listDiagnostics(vehicleToken, HISTORY_DEPTH),
    ]);

    const actions = this.rules.evaluate({
      vehicleToken,
      reports: result.reports,
      analytics,
      recentCodes: history.flatMap((d) => d.codes),
    });

    // REQ-SYNC-021: every analysis is a change the device can pull.
    await this.sync.record(vehicleToken, 'DIAGNOSTIC', {
      correlationId: result.correlationId,
      codes: msg.payload.dtcCodes,
      faultCount: result.reports.length,
      ruleIds: actions.map((a) => a.ruleId),
      rootCauses: result.analysis?.rootCauses.map((r) => r.code) ?? [],
      offlineModules: result.analysis?.offlineModules ?? [],
    });

    // REQ-COHORT-004: feed the cohort aggregates. Registered vehicles only
    // (an unregistered token has no make/model/year, hence no cohort).
    if (this.cohorts && this.vehicles) {
      try {
        const tokenRecord = await this.vehicles.resolveVehicleToken(vehicleToken);
        if (tokenRecord && tokenRecord.revokedAt === null) {
          const vehicle = await this.vehicles.getVehicle(tokenRecord.vehicleId);
          if (vehicle) {
            const criticalCount = result.reports.filter(
              (rep) => rep.severity === 'CRITICAL' && rep.severityKnown !== false,
            ).length;
            // Fault-only health and status of THIS scan; maintenance is
            // excluded so every scan is scored on the same footing.
            const scan = this.scorer.compute(result.reports, [], null);
            for (const cohortId of this.cohorts.idsFor(vehicle)) {
              await this.cohorts.recordDiagnostic(
                cohortId,
                msg.payload.dtcCodes,
                criticalCount,
                {
                  healthScore: scan.score,
                  healthBand: scan.band,
                  status: statusOfReports(result.reports),
                },
              );
            }
          }
        }
      } catch (err) {
        console.error('[pipeline] cohort update failed:', (err as Error).message);
      }
    }

    if (this.snapshots) {
      try {
        await this.snapshots.onScan(vehicleToken, result.reports);
      } catch (err) {
        console.error('[pipeline] snapshot update failed:', (err as Error).message);
      }
    }

    if (actions.length === 0) return;

    const chronic = actions.filter((a) => a.type === 'FLAG_CHRONIC');
    if (chronic.length > 0) {
      await this.sync.record(vehicleToken, 'STATUS', {
        flag: 'CHRONIC',
        ruleIds: chronic.map((a) => a.ruleId),
        details: chronic.map((a) => a.data),
      });
    }

    await this.deliverNotifications(vehicleToken, actions, result.correlationId);
  }

  /**
   * REQ-NOTIFY-004: several rules can fire on one scan. Sending one push
   * per rule would spam the driver, so notifiable actions are aggregated
   * into a single message per severity class.
   */
  private async deliverNotifications(
    vehicleToken: string,
    actions: readonly RuleAction[],
    correlationId: string,
  ): Promise<void> {
    const ownerUid = await this.auth.ownerOf(vehicleToken);
    if (ownerUid === null) {
      // Unregistered/legacy token: no owner to notify. Not an error.
      console.warn(
        `[pipeline] no owner for token ${vehicleToken}; skipping push.`,
      );
      return;
    }

    const notifiable = actions.filter(
      (a) => a.type === 'NOTIFY_OWNER' || a.type === 'RECOMMEND_SERVICE',
    );
    if (notifiable.length === 0) return;

    const priority: NotificationPriority = notifiable.some(
      (a) => a.priority === 'HIGH',
    )
      ? 'HIGH'
      : 'NORMAL';

    const first = notifiable[0];
    if (!first) return;

    const titleAr =
      notifiable.length === 1
        ? first.titleAr
        : `${notifiable.length} تنبيهات جديدة لسيارتك`;

    const bodyAr = notifiable.map((a) => a.bodyAr).join('\n');

    await this.notifications.notifyUser(ownerUid, vehicleToken, {
      titleAr,
      bodyAr,
      priority,
      data: {
        correlationId,
        vehicleToken,
        ruleIds: notifiable.map((a) => a.ruleId).join(','),
      },
    });
  }
}
