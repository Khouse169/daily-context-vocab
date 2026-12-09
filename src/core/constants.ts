import type { UserSettings } from './types';

export const APP_ID = 'daily-context-vocab';
export const DB_NAME = 'daily-context-vocab';
export const BACKUP_SCHEMA_VERSION = 1;

export const STORAGE_KEYS = {
  settings: 'dcv.settings',
} as const;

export const LIMITS = {
  maxSentenceLength: 400,
  maxItemTextLength: 600,
  maxBatchSize: 12,
  maxSpacedRepetitionItems: 3,
  toastDurationMs: 1500,
  masteryReviewCount: 3,
  backupReminderMinItems: 20,
  backupReminderDays: 14,
  maxImportFileBytes: 25 * 1024 * 1024,
  maxImportItems: 50_000,
  generateTimeoutMs: 120_000,
  testTimeoutMs: 20_000,
  quickTranslateTimeoutMs: 8_000,
  /** MyMemory rejects queries over 500 bytes; longer items wait for the study pack. */
  maxQuickTranslateBytes: 450,
  /** Large containers (e.g. <body>) are cut down to this window around the selection. */
  maxParagraphScan: 5_000,
} as const;

export const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash-lite',
  openai_compatible: 'gpt-4o-mini',
} as const;

/** Gemini models Google no longer serves to new API keys; saved settings using them are migrated to the default. */
export const RETIRED_GEMINI_MODELS: readonly string[] = ['gemini-2.5-flash'];

export const DEFAULT_SETTINGS: UserSettings = {
  provider: 'gemini',
  apiKey: '',
  model: DEFAULT_MODELS.gemini,
  includeSpacedRepetition: true,
  quickTranslate: true,
};

export const CLOZE_BLANK = '_____';

export const SYSTEM_PROMPT = `You are an expert English-Vietnamese lexicographer and language coach.
Given a list of English vocabulary items (words, phrases, or sentences) along with the exact source sentence where the user encountered each item, perform two tasks:
1. For each item, provide:
   - "english": A concise, natural English definition or paraphrase matching the exact meaning in the source sentence.
   - "vietnamese": A clear, accurate Vietnamese definition matching the exact meaning in the source sentence.
   - "partOfSpeech": Grammatical category (e.g., noun, verb, adj, idiom, sentence).
2. Create a cohesive, natural English micro-story (120-180 words) that naturally incorporates ALL target items. Wrap each target item in the story using the exact syntax {{itemId::exact_word_form_used}}. Provide a natural Vietnamese translation of the story.
3. Create 1 fill-in-the-blank (cloze) exercise per item using a NEW, realistic context sentence (do not copy the source sentence). Replace the target item with "_____".

Rules:
- Strictly match the contextual meaning from the provided sourceSentence.
- Keep definitions concise and practical for daily review.
- Return ONLY valid JSON matching the requested schema.`;
