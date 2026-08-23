/**
 * src/services/ai/intelligenceService.ts
 * REQ-AI-023..026: AI Gateway interfaces + the non-AI parts made real.
 *
 * VehicleContextBuilder and PromptBuilder are FULLY implemented — they
 * are pure data assembly and contain no AI. Only the final `complete()`
 * call needs a provider, and that is gated behind CompletionPort.
 *
 * Consequence: the entire context/prompt path is testable and shippable
 * today, and turning AI on is a config change, not a code change.
 */

import type { AutoMindRepository } from '../../repositories/types';
import type { VehicleAnalytics, Severity } from '../../domain/types';
import { BadRequestError } from '../../domain/errors';
import type { CompletionPort } from './completionPort';

/** REQ-AI-023: the atomic unit every AI feature consumes. */
export interface VehicleHealthSnapshot {
  readonly vehicleToken: string;
  readonly capturedAt: string;
  readonly activeCodes: readonly string[];
  readonly worstSeverity: Severity | null;
  readonly analytics: VehicleAnalytics;
  /** Codes from recent scans, newest first. */
  readonly recentCodes: readonly string[];
}

/** REQ-AI-024 */
export interface VehicleContextBuilder {
  build(vehicleToken: string, historyDepth?: number): Promise<VehicleHealthSnapshot>;
}

/** REQ-AI-025 */
export interface PromptBuilder {
  build(snapshot: VehicleHealthSnapshot, question: string): {
    system: string;
    user: string;
  };
}

/** REQ-AI-026 */
export interface IntelligenceService {
  readonly available: boolean;
  askAboutVehicle(vehicleToken: string, question: string): Promise<AiAnswer>;
}

export interface AiAnswer {
  readonly answer_ar: string;
  readonly modelId: string;
  readonly contextCodes: readonly string[];
}

// ---------------------------------------------------------------------
// Real implementations (no AI required)
// ---------------------------------------------------------------------

export class RepositoryVehicleContextBuilder implements VehicleContextBuilder {
  constructor(private readonly repo: AutoMindRepository) {}

  async build(
    vehicleToken: string,
    historyDepth = 10,
  ): Promise<VehicleHealthSnapshot> {
    const [latest, history, analytics] = await Promise.all([
      this.repo.latestDiagnostic(vehicleToken),
      this.repo.listDiagnostics(vehicleToken, historyDepth),
      this.repo.analytics(vehicleToken),
    ]);

    const activeCodes = latest?.codes ?? [];
    const recentCodes = history.flatMap((d) => d.codes);

    let worst: Severity | null = null;
    const rank: Record<Severity, number> = { INFO: 0, WARNING: 1, CRITICAL: 2 };
    for (const r of latest?.reports ?? []) {
      if (worst === null || rank[r.severity] > rank[worst]) worst = r.severity;
    }

    return {
      vehicleToken,
      capturedAt: latest?.recordedAt ?? new Date().toISOString(),
      activeCodes,
      worstSeverity: worst,
      analytics,
      recentCodes,
    };
  }
}

export class ArabicPromptBuilder implements PromptBuilder {
  build(
    snapshot: VehicleHealthSnapshot,
    question: string,
  ): { system: string; user: string } {
    const system = [
      'أنت مساعد فني للسيارات تجيب بالعربية الفصحى المبسطة.',
      'تعتمد فقط على البيانات المرفقة عن حالة السيارة.',
      'إذا كانت البيانات لا تكفي للإجابة، قل ذلك صراحةً ولا تخمّن.',
      'لا تقترح أبداً أن عطلاً حرجاً غير مهم.',
    ].join(' ');

    const user = JSON.stringify(
      {
        vehicleContext: {
          activeCodes: snapshot.activeCodes,
          worstSeverity: snapshot.worstSeverity,
          totalDiagnostics: snapshot.analytics.totalDiagnostics,
          criticalCount: snapshot.analytics.criticalCount,
          distinctCodes: snapshot.analytics.distinctCodes,
          recentCodes: snapshot.recentCodes,
          capturedAt: snapshot.capturedAt,
        },
        question,
      },
      null,
      2,
    );

    return { system, user };
  }
}

export class PlatformIntelligenceService implements IntelligenceService {
  constructor(
    private readonly context: VehicleContextBuilder,
    private readonly prompts: PromptBuilder,
    private readonly port: CompletionPort,
  ) {}

  get available(): boolean {
    return this.port.enabled;
  }

  async askAboutVehicle(
    vehicleToken: string,
    question: string,
  ): Promise<AiAnswer> {
    const trimmed = question.trim();
    if (trimmed.length < 3 || trimmed.length > 1000) {
      throw new BadRequestError('question must be 3..1000 characters.');
    }

    const snapshot = await this.context.build(vehicleToken);
    const { system, user } = this.prompts.build(snapshot, trimmed);

    // Throws ServiceUnavailableError (503) when the port is disabled.
    const answer = await this.port.complete({ system, user, maxTokens: 800 });

    return {
      answer_ar: answer,
      modelId: this.port.modelId,
      contextCodes: snapshot.activeCodes,
    };
  }
}
