import { z } from 'zod';
import { DEFAULT_MODELS, LIMITS, SYSTEM_PROMPT } from '../../core/constants';
import { AIProviderError, type AIProviderAdapter, type AIRequestSettings } from './provider.interface';
import { buildUserPrompt, parseAIContent, requestJson, trimSlash } from './shared';

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';

const OUTPUT_SHAPE = `Respond with a single JSON object of this exact shape:
{
  "enrichedItems": [{ "itemId": "string", "english": "string", "vietnamese": "string", "partOfSpeech": "string" }],
  "contextualStory": { "topic": "string", "englishText": "string", "vietnameseTranslation": "string" },
  "clozeExercises": [{ "itemId": "string", "questionSentence": "string", "hint": "string", "answer": "string" }]
}`;

const ChatCompletion = z.object({
  choices: z
    .array(
      z.object({
        message: z
          .object({ content: z.string().nullable().optional(), refusal: z.string().nullable().optional() })
          .optional(),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .min(1),
});

function base(settings: AIRequestSettings): string {
  return trimSlash(settings.baseUrl?.trim() || DEFAULT_BASE_URL);
}

function headers(apiKey: string): HeadersInit {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
}

/** Works with OpenAI and OpenAI-compatible servers (OpenRouter, Groq, LM Studio, Ollama, proxies...). */
export const openaiAdapter: AIProviderAdapter = {
  id: 'openai_compatible',
  label: 'OpenAI-compatible',
  defaultModel: DEFAULT_MODELS.openai_compatible,

  async generateDailyContent(items, settings, options) {
    const body = {
      model: settings.model.trim(),
      messages: [
        { role: 'system', content: `${SYSTEM_PROMPT}\n\n${OUTPUT_SHAPE}` },
        { role: 'user', content: buildUserPrompt(items, settings.preferredStoryTopic) },
      ],
      // json_object is supported more widely than json_schema; Zod validates the result.
      response_format: { type: 'json_object' },
    };
    const json = await requestJson(
      `${base(settings)}/chat/completions`,
      { method: 'POST', headers: headers(settings.apiKey), body: JSON.stringify(body) },
      { apiKey: settings.apiKey, timeoutMs: LIMITS.generateTimeoutMs, signal: options?.signal, retries: 2 },
    );

    const parsed = ChatCompletion.safeParse(json);
    if (!parsed.success) throw new AIProviderError('Unexpected response format from the API.');
    const choice = parsed.data.choices[0];
    if (choice?.message?.refusal) throw new AIProviderError(`The model refused: ${choice.message.refusal}`);
    const content = choice?.message?.content ?? '';
    if (!content.trim()) {
      throw new AIProviderError(
        choice?.finish_reason === 'length'
          ? 'The model stopped before finishing (length). Try fewer items.'
          : 'The model returned an empty response.',
      );
    }
    return parseAIContent(content);
  },

  async testConnection(settings, options) {
    // A 1-token completion verifies key, endpoint and model together.
    await requestJson(
      `${base(settings)}/chat/completions`,
      {
        method: 'POST',
        headers: headers(settings.apiKey),
        body: JSON.stringify({
          model: settings.model.trim(),
          messages: [{ role: 'user', content: 'Reply with OK.' }],
          max_completion_tokens: 16,
        }),
      },
      { apiKey: settings.apiKey, timeoutMs: LIMITS.testTimeoutMs, signal: options?.signal },
    );
    return `Connected. Model "${settings.model}" responded.`;
  },
};
