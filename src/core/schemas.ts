import { z } from 'zod';
import { APP_ID, BACKUP_SCHEMA_VERSION, LIMITS } from './constants';
import type {
  AIResponsePayload,
  BackupPayload,
  DailyStudyPack,
  RuntimeMessage,
  UserSettings,
  VocabItem,
} from './types';

const id = z.string().trim().min(1).max(128);
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date');
const timestamp = z.number().int().nonnegative();

// ---------- Entities (storage reads + backup files) ----------

export const VocabItemSchema: z.ZodType<VocabItem> = z.object({
  id,
  dateKey,
  text: z.string().trim().min(1).max(LIMITS.maxItemTextLength),
  normalizedText: z.string().trim().min(1).max(LIMITS.maxItemTextLength),
  type: z.enum(['word', 'phrase', 'sentence']),
  sourceContext: z.object({
    sentence: z.string().max(2_000),
    url: z.string().max(2_048),
    pageTitle: z.string().max(1_000),
  }),
  definitions: z.object({
    english: z.string().max(2_000).optional(),
    vietnamese: z.string().max(2_000).optional(),
    partOfSpeech: z.string().max(100).optional(),
    ipa: z.string().max(200).optional(),
    source: z.enum(['pending', 'quick', 'ai_batch', 'user_edited']),
    updatedAt: timestamp.optional(),
  }),
  status: z.enum(['new', 'learning', 'mastered']),
  reviewCount: z.number().int().nonnegative().max(1_000_000),
  createdAt: timestamp,
  lastReviewedAt: timestamp.optional(),
});

const ClozeExerciseSchema = z.object({
  itemId: id,
  questionSentence: z.string().trim().min(1).max(1_000),
  hint: z.string().trim().max(500),
  answer: z.string().trim().min(1).max(LIMITS.maxItemTextLength),
});

const ContextualStorySchema = z.object({
  topic: z.string().trim().max(200),
  englishText: z.string().trim().min(1).max(10_000),
  vietnameseTranslation: z.string().trim().max(10_000),
});

export const DailyStudyPackSchema: z.ZodType<DailyStudyPack> = z.object({
  id: z.string().regex(/^pack_\d{4}-\d{2}-\d{2}$/),
  dateKey,
  itemIds: z.array(id).max(100),
  generatedAt: timestamp,
  modelUsed: z.string().max(200),
  content: z.object({
    contextualStory: ContextualStorySchema,
    clozeExercises: z.array(ClozeExerciseSchema).max(100),
  }),
});

export const BackupPayloadSchema: z.ZodType<BackupPayload> = z.object({
  schemaVersion: z.literal(BACKUP_SCHEMA_VERSION, {
    error: `Unsupported backup version (this app reads schemaVersion ${BACKUP_SCHEMA_VERSION}).`,
  }),
  app: z.literal(APP_ID, { error: 'This file was not exported by Daily Context Vocab.' }),
  exportedAt: z.string().max(64),
  exportType: z.enum(['full_backup', 'shared_deck']),
  items: z.array(VocabItemSchema).max(LIMITS.maxImportItems),
  studyPacks: z.array(DailyStudyPackSchema).max(LIMITS.maxImportItems).optional(),
});

// ---------- Settings ----------

export function isAllowedBaseUrl(value: string): boolean {
  try {
    const u = new URL(value);
    if (u.protocol === 'https:') return true;
    // Plain http only for local proxies / local model servers.
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

const baseUrl = z
  .string()
  .trim()
  .max(500)
  .refine(isAllowedBaseUrl, 'Base URL must be https:// (http:// is allowed only for localhost)');

export const UserSettingsSchema: z.ZodType<UserSettings> = z.object({
  provider: z.enum(['gemini', 'openai_compatible']),
  apiKey: z.string().trim().max(500),
  baseUrl: baseUrl.optional(),
  model: z.string().trim().min(1, 'Model is required').max(200),
  preferredStoryTopic: z.string().trim().max(200).optional(),
  includeSpacedRepetition: z.boolean(),
  quickTranslate: z.boolean(),
  lastBackupAt: timestamp.optional(),
});

// ---------- LLM output ----------

const text = (max: number) => z.string().trim().min(1).max(max);

export const AIResponseSchema: z.ZodType<AIResponsePayload, unknown> = z.object({
  enrichedItems: z
    .array(
      z.object({
        itemId: id,
        english: text(1_000),
        vietnamese: text(1_000),
        partOfSpeech: z.string().trim().max(100).default(''),
      }),
    )
    .max(100)
    .default([]),
  contextualStory: z.object({
    topic: z.string().trim().max(200).default(''),
    englishText: text(10_000),
    vietnameseTranslation: z.string().trim().max(10_000).default(''),
  }),
  clozeExercises: z
    .array(
      z.object({
        itemId: id,
        questionSentence: text(1_000),
        hint: z.string().trim().max(500).default(''),
        answer: text(LIMITS.maxItemTextLength),
      }),
    )
    .max(100)
    .default([]),
});

// ---------- Runtime messages ----------

export const CapturePayloadSchema = z.object({
  text: z.string().max(5_000),
  sentence: z.string().max(5_000),
  url: z.string().max(10_000),
  pageTitle: z.string().max(2_000),
});

export const RuntimeMessageSchema: z.ZodType<RuntimeMessage> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CAPTURE_VOCAB'), payload: CapturePayloadSchema }),
  z.object({
    type: z.literal('GENERATE_PACK'),
    payload: z.object({ dateKey, force: z.boolean() }),
  }),
  z.object({
    type: z.literal('LIST_MODELS'),
    payload: z.object({
      provider: z.enum(['gemini', 'openai_compatible']),
      apiKey: z.string().trim().max(500).optional(),
      baseUrl: baseUrl.optional(),
    }),
  }),
  z.object({
    type: z.literal('FIND_WORKING_MODEL'),
    payload: z.object({
      provider: z.literal('gemini'),
      apiKey: z.string().trim().max(500).optional(),
      baseUrl: baseUrl.optional(),
      currentModel: z.string().trim().max(200).optional(),
    }),
  }),
  z.object({
    type: z.literal('TEST_CONNECTION'),
    payload: z.object({
      provider: z.enum(['gemini', 'openai_compatible']),
      apiKey: z.string().trim().max(500).optional(),
      baseUrl: z.string().trim().max(500).optional(),
      model: z.string().trim().min(1).max(200),
    }),
  }),
]);

export const CaptureResponseSchema = z.object({
  status: z.enum(['saved', 'saved_seen_before', 'duplicate_today', 'error']),
  message: z.string(),
});

/** Short, user-facing description of the first few validation problems. */
export function formatZodError(error: z.ZodError, maxIssues = 3): string {
  const lines = error.issues.slice(0, maxIssues).map((issue) => {
    const path = issue.path.length ? issue.path.join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
  const more = error.issues.length > maxIssues ? ` (+${error.issues.length - maxIssues} more)` : '';
  return lines.join('; ') + more;
}
