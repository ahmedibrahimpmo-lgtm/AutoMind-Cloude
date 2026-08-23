/**
 * src/services/ai/anthropicCompletionPort.ts
 * REQ-AI-022: A real CompletionPort implementation.
 *
 * Note: services/aiGateway.ts (diagnosis prose enrichment) predates this
 * port and carries its own client. It can be migrated onto CompletionPort
 * later without any API change; both are guarded by the same env flags.
 */

import { ServiceUnavailableError } from '../../domain/errors';
import type { CompletionPort, CompletionRequest } from './completionPort';

interface AnthropicBlock {
  type: string;
  text?: string;
}

interface AnthropicResponse {
  content?: AnthropicBlock[];
}

export class AnthropicCompletionPort implements CompletionPort {
  public readonly enabled = true;

  constructor(
    private readonly apiKey: string,
    public readonly modelId: string,
    private readonly timeoutMs: number = 20_000,
  ) {}

  async complete(request: CompletionRequest): Promise<string> {
    let res: Response;
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.modelId,
          max_tokens: request.maxTokens,
          system: request.system,
          messages: [{ role: 'user', content: request.user }],
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ServiceUnavailableError(
        `AI provider unreachable: ${(err as Error).message}`,
      );
    }

    if (!res.ok) {
      throw new ServiceUnavailableError(
        `AI provider returned HTTP ${res.status}.`,
      );
    }

    const data = (await res.json()) as AnthropicResponse;
    const text = (data.content ?? [])
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text as string)
      .join('\n')
      .trim();

    if (!text) {
      throw new ServiceUnavailableError('AI provider returned no content.');
    }
    return text;
  }
}
