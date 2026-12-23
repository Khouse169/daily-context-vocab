import type { AIModel, FindModelResponse } from '../../core/types';
import { geminiAdapter } from './gemini.adapter';
import { AIProviderError, type AIRequestOptions, type AIRequestSettings } from './provider.interface';

/** Only test listed Flash text models; never guess a model ID or change providers. */
export function candidateModels(models: AIModel[], currentModel: string): AIModel[] {
  const current = currentModel.trim().replace(/^models\//, '');
  const rank = (id: string) =>
    (/preview|experimental|(?:^|-)exp(?:-|$)/.test(id) ? 10 : 0) + (/lite/.test(id) ? 0 : 1);
  const candidates = models
    .filter(({ id }) => /gemini.*flash/i.test(id) && !/image|audio|tts|live|robotic|embedding/i.test(id))
    .sort((a, b) => {
      if (a.id === current) return -1;
      if (b.id === current) return 1;
      return rank(a.id) - rank(b.id) || b.id.localeCompare(a.id, undefined, { numeric: true });
    });
  return candidates.slice(0, 3);
}

export async function findWorkingGeminiModel(
  settings: AIRequestSettings,
  options?: AIRequestOptions,
): Promise<FindModelResponse> {
  const signal = AbortSignal.any([
    AbortSignal.timeout(75_000),
    ...(options?.signal ? [options.signal] : []),
  ]);
  const models = await geminiAdapter.listModels!(settings, { signal });
  const candidates = candidateModels(models, settings.model);
  if (!candidates.length) return { ok: false, message: 'No Flash text models were returned. Refresh models or enter a text model manually.' };
  const failures: string[] = [];
  for (const model of candidates) {
    if (signal.aborted) break;
    try {
      await geminiAdapter.testConnection({ ...settings, model: model.id }, { signal });
      return {
        ok: true, model,
        message: `Model "${model.id}" generated test JSON successfully. Save to keep this choice. Availability can change later.`,
      };
    } catch (error) {
      if (error instanceof AIProviderError && [401, 403].includes(error.status ?? 0)) throw error;
      failures.push(`${model.id}: ${error instanceof AIProviderError && error.status ? `HTTP ${error.status}` : 'generation test failed'}`);
    }
  }
  return {
    ok: false,
    message: `No working model found in this bounded test. ${failures.join('; ')}. Try again later; the current selection was kept.`,
  };
}
