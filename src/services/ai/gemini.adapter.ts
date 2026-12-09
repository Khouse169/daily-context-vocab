import { z } from 'zod';
import { DEFAULT_MODELS, LIMITS, SYSTEM_PROMPT } from '../../core/constants';
import { AIProviderError, type AIProviderAdapter, type AIRequestSettings } from './provider.interface';
import { buildUserPrompt, parseAIContent, requestJson, trimSlash } from './shared';

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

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

export const geminiAdapter: AIProviderAdapter = {
  id: 'gemini',
  label: 'Google Gemini',
  defaultModel: DEFAULT_MODELS.gemini,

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
      { apiKey: settings.apiKey, timeoutMs: LIMITS.generateTimeoutMs, signal: options?.signal },
    );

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
    return parseAIContent(text);
  },

  async testConnection(settings, options) {
    await requestJson(
      endpoint(settings),
      { method: 'GET', headers: headers(settings.apiKey) },
      { apiKey: settings.apiKey, timeoutMs: LIMITS.testTimeoutMs, signal: options?.signal },
    );
    return `Connected to Gemini. Model "${settings.model}" is available.`;
  },
};
