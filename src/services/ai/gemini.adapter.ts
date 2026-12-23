import { z } from 'zod';
import { DEFAULT_MODELS, LIMITS, SYSTEM_PROMPT } from '../../core/constants';
import type { AIModel } from '../../core/types';
import { AIProviderError, type AIProviderAdapter, type AIRequestSettings } from './provider.interface';
import { buildUserPrompt, parseAIContent, requestJson, trimSlash } from './shared';

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

const GeminiModel = z.object({
  name: z.string().regex(/^models\/[^/]+$/),
  displayName: z.string().optional(),
  supportedGenerationMethods: z.array(z.string()).optional(),
});

const GeminiModelList = z.object({
  models: z.array(GeminiModel).default([]),
  nextPageToken: z.string().optional(),
});

/** Gemini structured-output schema (OpenAPI subset). */
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    enrichedItems: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          itemId: { type: 'STRING' },
          english: { type: 'STRING' },
          vietnamese: { type: 'STRING' },
          partOfSpeech: { type: 'STRING' },
        },
        required: ['itemId', 'english', 'vietnamese', 'partOfSpeech'],
      },
    },
    contextualStory: {
      type: 'OBJECT',
      properties: {
        topic: { type: 'STRING' },
        englishText: { type: 'STRING' },
        vietnameseTranslation: { type: 'STRING' },
      },
      required: ['topic', 'englishText', 'vietnameseTranslation'],
    },
    clozeExercises: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          itemId: { type: 'STRING' },
          questionSentence: { type: 'STRING' },
          hint: { type: 'STRING' },
          answer: { type: 'STRING' },
        },
        required: ['itemId', 'questionSentence', 'hint', 'answer'],
      },
    },
  },
  required: ['enrichedItems', 'contextualStory', 'clozeExercises'],
  propertyOrdering: ['enrichedItems', 'contextualStory', 'clozeExercises'],
};

const GeminiResponse = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })).optional(),
          })
          .optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
});

function endpoint(settings: AIRequestSettings, suffix = ''): string {
  const base = trimSlash(settings.baseUrl?.trim() || DEFAULT_BASE_URL);
  const model = encodeURIComponent(settings.model.trim().replace(/^models\//, ''));
  return `${base}/models/${model}${suffix}`;
}

function headers(apiKey: string): HeadersInit {
  // Key goes in a header, never in the URL, so it can't end up in logs or history.
  return { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey };
}

function generatedText(json: unknown): string {
  const parsed = GeminiResponse.safeParse(json);
  if (!parsed.success) throw new AIProviderError('Unexpected response format from Gemini.');
  const blockReason = parsed.data.promptFeedback?.blockReason;
  if (blockReason) throw new AIProviderError(`Gemini blocked the request (${blockReason}).`);
  const candidate = parsed.data.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .filter((part) => !part.thought)
    .map((part) => part.text ?? '')
    .join('');
  if (!text.trim()) {
    const reason = candidate?.finishReason;
    throw new AIProviderError(
      reason === 'MAX_TOKENS'
        ? 'Gemini stopped before finishing (MAX_TOKENS). Try fewer items.'
        : `Gemini returned an empty response${reason ? ` (${reason})` : ''}.`,
    );
  }
  return text;
}

export const geminiAdapter: AIProviderAdapter = {
  id: 'gemini',
  label: 'Google Gemini',
  defaultModel: DEFAULT_MODELS.gemini,

  async listModels(settings, options) {
    const base = trimSlash(settings.baseUrl?.trim() || DEFAULT_BASE_URL);
    const models = new Map<string, AIModel>();
    const seenTokens = new Set<string>();
    // One timeout covers all pages, rather than restarting for each page.
    const signal = AbortSignal.any([
      AbortSignal.timeout(LIMITS.testTimeoutMs),
      ...(options?.signal ? [options.signal] : []),
    ]);
    let pageToken: string | undefined;
    do {
      const url = new URL(`${base}/models`);
      url.searchParams.set('pageSize', '1000');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const json = await requestJson(
        url.toString(),
        { method: 'GET', headers: headers(settings.apiKey) },
        { apiKey: settings.apiKey, timeoutMs: LIMITS.testTimeoutMs, signal },
      );
      const parsed = GeminiModelList.safeParse(json);
      if (!parsed.success) throw new AIProviderError('Unexpected model list format from Gemini.');
      for (const model of parsed.data.models) {
        if (!model.supportedGenerationMethods?.includes('generateContent')) continue;
        const id = model.name.replace(/^models\//, '');
        models.set(id, { id, label: model.displayName || id });
      }
      pageToken = parsed.data.nextPageToken;
      if (pageToken && seenTokens.has(pageToken)) {
        throw new AIProviderError('Gemini returned a repeated model-list page. Try refreshing.');
      }
      if (pageToken) seenTokens.add(pageToken);
    } while (pageToken);
    return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
  },

  async generateDailyContent(items, settings, options) {
    const body = {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: buildUserPrompt(items, settings.preferredStoryTopic) }] }],
      generationConfig: {
        temperature: 0.7,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    };
    const json = await requestJson(
      endpoint(settings, ':generateContent'),
      { method: 'POST', headers: headers(settings.apiKey), body: JSON.stringify(body) },
      { apiKey: settings.apiKey, timeoutMs: LIMITS.generateTimeoutMs, signal: options?.signal, retries: 2 },
    );
    return parseAIContent(generatedText(json));
  },

  async testConnection(settings, options) {
    const json = await requestJson(
      endpoint(settings, ':generateContent'),
      {
        method: 'POST',
        headers: headers(settings.apiKey),
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Return a JSON object with status set to ok.' }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: { status: { type: 'STRING', enum: ['ok'] } },
              required: ['status'],
            },
          },
        }),
      },
      { apiKey: settings.apiKey, timeoutMs: LIMITS.testTimeoutMs, signal: options?.signal },
    );
    let content: unknown;
    const text = generatedText(json);
    try { content = JSON.parse(text); } catch { /* Validation below produces a safe error. */ }
    if (!z.object({ status: z.literal('ok') }).safeParse(content).success) {
      throw new AIProviderError('Gemini did not generate the expected test JSON. Try another text model.');
    }
    return `Model "${settings.model}" generated JSON successfully. Availability can still change with demand and quota.`;
  },
};
