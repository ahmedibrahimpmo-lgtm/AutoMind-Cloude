/**
 * src/services/aiGateway.ts
 *
 * REQ-AI-010: Optional enrichment of the deterministic knowledge-base
 * result. This is a REAL implementation, not a stub.
 *
 * Behavior contract:
 *   - AI_ENRICHMENT_ENABLED=false  -> enrich() returns input unchanged.
 *   - Enabled but the call fails   -> returns input unchanged, logs.
 *   - Enabled and succeeds         -> returns richer Arabic text.
 *
 * The knowledge base is ALWAYS the source of truth for `code`,
 * `severity`, and `system`. The model may only rewrite the prose
 * fields. It can never invent a fault or change how serious it is.
 * A hallucinating model must not be able to tell a driver that a
 * critical misfire is harmless.
 */

import type { AppConfig } from '../config';
import type { DiagnosisReport } from '../domain/types';

interface AnthropicContentBlock {
  type: string;
  text?: string;
}

interface AnthropicResponse {
  content?: AnthropicContentBlock[];
}

const SYSTEM_PROMPT = [
  'أنت خبير ميكانيكا سيارات تكتب بالعربية الفصحى المبسطة لسائق عادي في مصر.',
  'ستتلقى تشخيصاً مؤكداً من قاعدة معرفة موثوقة.',
  'مهمتك إعادة صياغة الشرح والتوصية بلغة أوضح وأكثر فائدة فقط.',
  'ممنوع منعاً باتاً: تغيير درجة الخطورة، أو اختراع أعطال إضافية،',
  'أو اقتراح أن عطلاً حرجاً غير مهم.',
  'أرجع JSON فقط بالشكل التالي دون أي نص إضافي أو علامات markdown:',
  '{"description_ar":"...","recommendedAction_ar":"..."}',
].join(' ');

export class AiGateway {
  constructor(private readonly config: AppConfig) {}

  get enabled(): boolean {
    return this.config.ai.enabled && this.config.ai.apiKey !== null;
  }

  /**
   * Enriches prose fields only. Returns the original report on any
   * failure — enrichment is a bonus, never a dependency.
   */
  async enrich(
    report: DiagnosisReport,
    vehicleToken: string,
  ): Promise<DiagnosisReport> {
    if (!this.enabled) return report;

    const userPrompt = JSON.stringify({
      code: report.code,
      severity: report.severity,
      title_ar: report.title_ar,
      description_ar: report.description_ar,
      recommendedAction_ar: report.recommendedAction_ar,
      vehicleToken,
    });

    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.config.ai.apiKey as string,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.config.ai.model,
          max_tokens: 700,
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content: userPrompt }],
        }),
        signal: AbortSignal.timeout(15_000),
      });

      if (!res.ok) {
        console.warn(
          `[AiGateway] enrichment skipped, HTTP ${res.status} for ${report.code}`,
        );
        return report;
      }

      const data = (await res.json()) as AnthropicResponse;
      const text = (data.content ?? [])
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text as string)
        .join('\n')
        .trim();

      if (!text) return report;

      const cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(cleaned) as {
        description_ar?: unknown;
        recommendedAction_ar?: unknown;
      };

      const description =
        typeof parsed.description_ar === 'string' &&
        parsed.description_ar.trim().length > 0
          ? parsed.description_ar.trim()
          : report.description_ar;

      const action =
        typeof parsed.recommendedAction_ar === 'string' &&
        parsed.recommendedAction_ar.trim().length > 0
          ? parsed.recommendedAction_ar.trim()
          : report.recommendedAction_ar;

      // severity / code / system are NEVER taken from the model.
      return {
        ...report,
        description_ar: description,
        recommendedAction_ar: action,
        enriched: true,
      };
    } catch (err) {
      console.warn(
        `[AiGateway] enrichment failed for ${report.code}:`,
        (err as Error).message,
      );
      return report;
    }
  }
}
