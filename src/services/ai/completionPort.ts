/**
 * src/services/ai/completionPort.ts
 * REQ-AI-020: The AI Gateway port.
 *
 * INTERFACE ONLY at this layer. Nothing in the platform depends on a
 * concrete model. Swapping providers means writing one class.
 */

import { ServiceUnavailableError } from '../../domain/errors';

export interface CompletionRequest {
  readonly system: string;
  readonly user: string;
  readonly maxTokens: number;
}

export interface CompletionPort {
  readonly enabled: boolean;
  readonly modelId: string;
  complete(request: CompletionRequest): Promise<string>;
}

/**
 * REQ-AI-021: Honest capability gate. When no AI provider is configured
 * the platform says so with 503 rather than fabricating an answer.
 */
export class DisabledCompletionPort implements CompletionPort {
  public readonly enabled = false;
  public readonly modelId = 'disabled';

  async complete(): Promise<string> {
    throw new ServiceUnavailableError(
      'AI gateway is not configured on this deployment.',
    );
  }
}
