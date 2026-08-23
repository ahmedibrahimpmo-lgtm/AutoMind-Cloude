/**
 * src/services/diagnosisService.ts
 *
 * REQ-CLOUD-022: Centralized Intelligence orchestration.
 *   raw DTC codes -> knowledge base -> (structural fallback)
 *                 -> (optional AI enrichment) -> persist -> Arabic reports
 *
 * This is the "brain" the phone is thin for (GP-1).
 */

import { randomUUID, createHash } from 'node:crypto';

import type { AcpMessage } from '../protocol/acp';
import { ACP_VERSION } from '../protocol/acp';
import type {
  DiagnoseResponse,
  DiagnosisReport,
  DiagnosticRecord,
  TimelineEvent,
} from '../domain/types';
import { worstSeverity } from '../domain/types';
import type { AutoMindRepository } from '../repositories/types';
import type { AiGateway } from './aiGateway';
import type { DtcResolver, ResolvedDtc } from './dtcResolver';
import {
  displayTitle,
  displayDescription,
  effectiveSeverity,
  severityKnown,
} from '../knowledge/dtcPresentation';
import type { CanPathAnalyzer } from './canPathAnalyzer';
import {
  DEFAULT_PROFILE,
  type VehicleProfile,
} from '../knowledge/vehicleProfiles';

/** Stable idempotency key for an ACP envelope (REQ-SYNC-010). */
export function envelopeIdempotencyKey(msg: AcpMessage): string {
  const stable = [
    msg.vehicle.token,
    msg.messageType,
    msg.timestamp,
    [...msg.payload.dtcCodes].sort().join(','),
  ].join('|');
  return createHash('sha256').update(stable).digest('hex');
}

export class DiagnosisService {
  constructor(
    private readonly repo: AutoMindRepository,
    private readonly ai: AiGateway,
    /** REQ-PACK-007: vehicle-scoped pack chain. */
    private readonly resolver: DtcResolver,
    /** REQ-CAN-010: whole-bus analysis. */
    private readonly analyzer: CanPathAnalyzer,
  ) {}

  /**
   * Maps a resolved DTC into a display-ready report. Never throws.
   *
   * REQ-PACK-013: for an imported code with no Arabic and no severity, we
   * fall back to the English description and a placeholder severity, but we
   * FLAG both so the phone shows a disclaimer instead of a false diagnosis.
   * Severity is never fabricated: severityKnown=false says "we do not know".
   */
  private toReport(r: ResolvedDtc): DiagnosisReport {
    const def = r.definition;
    const usingArabic = def.descriptionAr !== null;
    const title = displayTitle(def, r.code);
    const description = displayDescription(def);

    return {
      code: r.code,
      title_ar: title,
      description_ar: description,
      severity: effectiveSeverity(def),
      recommendedAction_ar:
        def.recommendedActionAr ??
        'راجع فنياً مختصاً لتأكيد شدة العطل والإجراء المناسب.',
      inferred: r.inferred,
      system: def.system,
      module: def.module,
      packId: r.packId,
      severityKnown: severityKnown(def),
      reviewed: def.reviewStatus === 'reviewed',
      brandVerified: def.brandVerified,
      descriptionLang: usingArabic ? 'ar' : 'en',
    };
  }

  /**
   * Full analysis cycle. Idempotent: replaying the same envelope returns
   * a fresh analysis but does not double-count analytics.
   */
  async analyze(
    msg: AcpMessage,
    profile: VehicleProfile = DEFAULT_PROFILE,
  ): Promise<DiagnoseResponse> {
    const correlationId = randomUUID();
    const analyzedAt = new Date().toISOString();

    // 1. Deterministic resolution against this vehicle's pack chain.
    const resolved = msg.payload.dtcCodes.map((c) =>
      this.resolver.resolve(c, profile),
    );
    let reports: DiagnosisReport[] = resolved.map((r) => this.toReport(r));

    // 2. Whole-bus analysis: root cause vs symptom, module propagation.
    const analysis = this.analyzer.analyze(
      resolved,
      profile,
      this.resolver.availability(profile),
    );

    // 3. Optional prose enrichment. Severity is never touched.
    if (this.ai.enabled && reports.length > 0) {
      reports = await Promise.all(
        reports.map((r) => this.ai.enrich(r, msg.vehicle.token)),
      );
    }

    // 4. Persist exactly once (REQ-SYNC-010).
    const key = envelopeIdempotencyKey(msg);
    const alreadyStored = await this.repo.hasProcessed(key);

    if (!alreadyStored) {
      const record: DiagnosticRecord = {
        correlationId,
        vehicleToken: msg.vehicle.token,
        recordedAt: analyzedAt,
        capturedAt: msg.timestamp,
        codes: msg.payload.dtcCodes,
        reports,
      };
      await this.repo.saveDiagnostic(record);

      const event: TimelineEvent = {
        type: 'DIAGNOSTIC',
        occurredAt: analyzedAt,
        codes: msg.payload.dtcCodes,
        worstSeverity: worstSeverity(reports),
        correlationId,
      };
      await this.repo.appendTimeline(msg.vehicle.token, event);
      await this.repo.markProcessed(key, correlationId);
    }

    return {
      status: 'ok',
      correlationId,
      protocol: ACP_VERSION,
      analyzedAt,
      reports,
      analysis,
    };
  }
}
