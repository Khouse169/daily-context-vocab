import type { AIInputItem, AIModel, AIResponsePayload, ProviderId } from '../../core/types';

/** Settings an adapter needs for one call. */
export interface AIRequestSettings {
  apiKey: string;
  model: string;
  baseUrl?: string;
  preferredStoryTopic?: string;
}

export interface AIRequestOptions {
  signal?: AbortSignal;
}

/**
 * Contract every LLM provider implements. Adding a provider = one new adapter file
 * + one line in `registry.ts`. No UI or DB changes.
 */
export interface AIProviderAdapter {
  readonly id: ProviderId;
  readonly label: string;
  readonly defaultModel: string;
  listModels?(
    settings: Omit<AIRequestSettings, 'model'>,
    options?: AIRequestOptions,
  ): Promise<AIModel[]>;
  generateDailyContent(
    items: AIInputItem[],
    settings: AIRequestSettings,
    options?: AIRequestOptions,
  ): Promise<AIResponsePayload>;
  /** Cheap request that verifies the key, endpoint and model. Returns a user-facing message. */
  testConnection(settings: AIRequestSettings, options?: AIRequestOptions): Promise<string>;
}

/** Error whose `message` is safe to show the user (API key already redacted). */
export class AIProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AIProviderError';
  }
}
