import { LIMITS } from '../core/constants';
import { DailyStudyPackSchema, formatZodError } from '../core/schemas';
import type { AIEnrichedItem, AIInputItem, DailyStudyPack, VocabItem } from '../core/types';
import { AIProviderError } from './ai/provider.interface';
import { getAdapter } from './ai/registry';
import {
  applyStudyPack,
  getItemsByDate,
  getLearningItemsBefore,
  getPack,
  needsAIDefinition,
  packIdFor,
} from './db';
import { loadSettings } from './settings';
import { ensureClozeBlank, remapStoryIds, stripStoryTags } from './textProcessor';

export class StudyPackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StudyPackError';
  }
}

/**
 * Picks up to 12 items: today's pending items first, then items the current pack
 * doesn't cover yet, then the rest. Spaced-repetition items fill the remaining slots.
 */
async function assembleBatch(
  dateKey: string,
  dayItems: VocabItem[],
  existing: DailyStudyPack | null,
  includeSpacedRepetition: boolean,
): Promise<VocabItem[]> {
  const covered = new Set(existing?.itemIds ?? []);
  const rank = (item: VocabItem) =>
    needsAIDefinition(item) ? 0 : covered.has(item.id) ? 2 : 1;
  const primary = [...dayItems]
    .sort((a, b) => rank(a) - rank(b) || a.createdAt - b.createdAt)
    .slice(0, LIMITS.maxBatchSize);

  const room = Math.min(LIMITS.maxSpacedRepetitionItems, LIMITS.maxBatchSize - primary.length);
  if (!includeSpacedRepetition || room <= 0) return primary;
  const review = await getLearningItemsBefore(
    dateKey,
    room,
    new Set(primary.map((item) => item.normalizedText)),
  );
  return [...primary, ...review];
}

/**
 * Builds (or returns the cached) study pack for `dateKey`.
 * One LLM call does both definition enrichment and pack generation.
 */
export async function generateStudyPack(
  dateKey: string,
  { force = false, signal }: { force?: boolean; signal?: AbortSignal } = {},
): Promise<{ pack: DailyStudyPack; fromCache: boolean }> {
  const settings = await loadSettings();
  if (!settings.apiKey) throw new StudyPackError('Add your API key in Settings first.');

  const dayItems = await getItemsByDate(dateKey);
  if (dayItems.length === 0) throw new StudyPackError('No saved items for this day yet.');

  const existing = await getPack(dateKey);
  if (existing && !force) {
    const covered = new Set(existing.itemIds);
    if (dayItems.every((item) => covered.has(item.id))) return { pack: existing, fromCache: true };
  }

  const batch = await assembleBatch(dateKey, dayItems, existing, settings.includeSpacedRepetition);

  // Short aliases (i1, i2...) are far more reliable for LLMs to echo back than UUIDs.
  const aliasToId = new Map<string, string>();
  const input: AIInputItem[] = batch.map((item, index) => {
    const alias = `i${index + 1}`;
    aliasToId.set(alias, item.id);
    return {
      itemId: alias,
      text: item.text,
      type: item.type,
      sourceSentence: item.sourceContext.sentence,
      needsDefinition: needsAIDefinition(item),
    };
  });
  const resolve = (alias: string) => aliasToId.get(alias.trim()) ?? null;

  const adapter = getAdapter(settings.provider);
  const response = await adapter.generateDailyContent(
    input,
    {
      apiKey: settings.apiKey,
      model: settings.model,
      baseUrl: settings.baseUrl,
      preferredStoryTopic: settings.preferredStoryTopic,
    },
    { signal },
  );

  const enriched = new Map<string, AIEnrichedItem>();
  for (const entry of response.enrichedItems) {
    const itemId = resolve(entry.itemId);
    if (itemId) enriched.set(itemId, { ...entry, itemId });
  }

  const seenCloze = new Set<string>();
  const clozeExercises = response.clozeExercises.flatMap((exercise) => {
    const itemId = resolve(exercise.itemId);
    if (!itemId || seenCloze.has(itemId)) return [];
    const questionSentence = ensureClozeBlank(exercise.questionSentence, exercise.answer);
    if (!questionSentence) return [];
    seenCloze.add(itemId);
    return [{ ...exercise, itemId, questionSentence }];
  });

  const pack: DailyStudyPack = {
    id: packIdFor(dateKey),
    dateKey,
    itemIds: batch.map((item) => item.id),
    generatedAt: Date.now(),
    modelUsed: `${adapter.label}: ${settings.model}`,
    content: {
      contextualStory: {
        topic: response.contextualStory.topic,
        englishText: remapStoryIds(response.contextualStory.englishText, resolve),
        vietnameseTranslation: stripStoryTags(response.contextualStory.vietnameseTranslation),
      },
      clozeExercises,
    },
  };

  const valid = DailyStudyPackSchema.safeParse(pack);
  if (!valid.success) {
    throw new AIProviderError(`Generated pack is invalid (${formatZodError(valid.error)}). Try again.`);
  }
  await applyStudyPack(valid.data, enriched);
  return { pack: valid.data, fromCache: false };
}
