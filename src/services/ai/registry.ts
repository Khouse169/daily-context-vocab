import type { ProviderId } from '../../core/types';
import { geminiAdapter } from './gemini.adapter';
import { openaiAdapter } from './openai.adapter';
import type { AIProviderAdapter } from './provider.interface';

const ADAPTERS: Record<ProviderId, AIProviderAdapter> = {
  gemini: geminiAdapter,
  openai_compatible: openaiAdapter,
};

export function getAdapter(provider: ProviderId): AIProviderAdapter {
  return ADAPTERS[provider];
}
