import Dexie, { type EntityTable } from 'dexie';
import { DB_NAME, LIMITS } from '../core/constants';
import type { AIEnrichedItem, DailyStudyPack, VocabItem } from '../core/types';

/**
 * SCHEMA VERSIONING RULES
 * - Never edit a version block after it has shipped.
 * - To add a table or index, add `this.version(n + 1).stores({...}).upgrade(tx => ...)`
 *   below the last block. Dexie migrates existing user databases in place.
 */
class VocabDatabase extends Dexie {
  vocabItems!: EntityTable<VocabItem, 'id'>;
  studyPacks!: EntityTable<DailyStudyPack, 'id'>;

  constructor() {
    super(DB_NAME);
    this.version(1).stores({
      vocabItems: 'id, dateKey, normalizedText, status, createdAt, [normalizedText+dateKey]',
      studyPacks: 'id, dateKey',
    });
  }
}

export const db = new VocabDatabase();

export const packIdFor = (dateKey: string) => `pack_${dateKey}`;

// ---------- Capture ----------

export type SaveResult = 'saved' | 'saved_seen_before' | 'duplicate_today';

/** Saves a captured item unless the same text was already saved on the same day. */
export function saveCapturedItem(item: VocabItem): Promise<SaveResult> {
  return db.transaction('rw', db.vocabItems, async (): Promise<SaveResult> => {
    const sameDay = await db.vocabItems
      .where('[normalizedText+dateKey]')
      .equals([item.normalizedText, item.dateKey])
      .first();
    if (sameDay) return 'duplicate_today';
    const seenBefore = await db.vocabItems.where('normalizedText').equals(item.normalizedText).count();
    await db.vocabItems.add(item);
    return seenBefore > 0 ? 'saved_seen_before' : 'saved';
  });
}

// ---------- Queries ----------

export async function getItemsByDate(dateKey: string): Promise<VocabItem[]> {
  return db.vocabItems.where('dateKey').equals(dateKey).sortBy('createdAt');
}

export async function getItemsByIds(ids: string[]): Promise<VocabItem[]> {
  const rows = await db.vocabItems.bulkGet(ids);
  return rows.filter((row): row is VocabItem => row !== undefined);
}

export interface DateSummary {
  dateKey: string;
  count: number;
}

export async function listDateSummaries(): Promise<DateSummary[]> {
  const counts = new Map<string, number>();
  await db.vocabItems.orderBy('dateKey').eachKey((key) => {
    const k = String(key);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  });
  return [...counts.entries()]
    .map(([dateKey, count]) => ({ dateKey, count }))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}

export function countItems(): Promise<number> {
  return db.vocabItems.count();
}

export async function getPack(dateKey: string): Promise<DailyStudyPack | null> {
  return (await db.studyPacks.get(packIdFor(dateKey))) ?? null;
}

/** Random 'learning' items from dates before `dateKey`, for spaced repetition. */
export async function getLearningItemsBefore(
  dateKey: string,
  limit: number,
  excludeNormalized: Set<string>,
): Promise<VocabItem[]> {
  const candidates = await db.vocabItems
    .where('status')
    .equals('learning')
    .filter((item) => item.dateKey < dateKey && !excludeNormalized.has(item.normalizedText))
    .toArray();
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }
  // One entry per term.
  const seen = new Set<string>();
  return candidates
    .filter((item) => !seen.has(item.normalizedText) && seen.add(item.normalizedText))
    .slice(0, limit);
}

/** True until the AI (or the user) has written a definition. */
export function needsAIDefinition(item: VocabItem): boolean {
  return item.definitions.source === 'pending' || item.definitions.source === 'quick';
}

/** Definitions from an earlier save of the same text, so repeats need no network call. */
export async function findPreviousDefinitions(
  item: VocabItem,
): Promise<VocabItem['definitions'] | null> {
  const others = await db.vocabItems.where('normalizedText').equals(item.normalizedText).toArray();
  const best = others
    .filter((o) => o.id !== item.id && o.definitions.source !== 'pending' && o.definitions.vietnamese)
    .sort((a, b) => (b.definitions.updatedAt ?? 0) - (a.definitions.updatedAt ?? 0))[0];
  return best?.definitions ?? null;
}

// ---------- Mutations ----------

/**
 * Stores capture-time definitions only if the item is still 'pending'.
 * No `updatedAt`, so a backup merge never prefers these over real definitions.
 */
export function applyQuickDefinitions(
  id: string,
  defs: Omit<VocabItem['definitions'], 'source' | 'updatedAt'>,
): Promise<void> {
  return db.transaction('rw', db.vocabItems, async () => {
    const item = await db.vocabItems.get(id);
    if (!item || item.definitions.source !== 'pending') return;
    const clean = Object.fromEntries(Object.entries(defs).filter(([, v]) => v));
    if (Object.keys(clean).length === 0) return;
    await db.vocabItems.update(id, { definitions: { ...clean, source: 'quick' } });
  });
}

/**
 * Writes AI definitions (only for 'pending' or 'quick' items) and the study pack
 * in one transaction, so a failure leaves nothing half-written.
 */
export function applyStudyPack(
  pack: DailyStudyPack,
  enriched: Map<string, AIEnrichedItem>,
): Promise<void> {
  return db.transaction('rw', db.vocabItems, db.studyPacks, async () => {
    const now = Date.now();
    for (const [itemId, data] of enriched) {
      const item = await db.vocabItems.get(itemId);
      if (!item || !needsAIDefinition(item)) continue;
      await db.vocabItems.update(itemId, {
        definitions: {
          ...item.definitions,
          english: data.english,
          vietnamese: data.vietnamese,
          partOfSpeech: data.partOfSpeech || item.definitions.partOfSpeech,
          source: 'ai_batch',
          updatedAt: now,
        },
      });
    }
    await db.studyPacks.put(pack);
  });
}

export function updateUserDefinitions(
  id: string,
  patch: { english: string; vietnamese: string },
): Promise<void> {
  return db.transaction('rw', db.vocabItems, async () => {
    const item = await db.vocabItems.get(id);
    if (!item) return;
    await db.vocabItems.update(id, {
      definitions: {
        ...item.definitions,
        english: patch.english.trim() || undefined,
        vietnamese: patch.vietnamese.trim() || undefined,
        source: 'user_edited',
        updatedAt: Date.now(),
      },
    });
  });
}

/** Correct cloze answer: new -> learning -> mastered (reviewCount >= 3). */
export function recordCorrectAnswer(id: string): Promise<VocabItem | undefined> {
  return db.transaction('rw', db.vocabItems, async () => {
    const item = await db.vocabItems.get(id);
    if (!item) return undefined;
    const reviewCount = item.reviewCount + 1;
    const status = reviewCount >= LIMITS.masteryReviewCount ? 'mastered' : 'learning';
    const changes = { reviewCount, status, lastReviewedAt: Date.now() } as const;
    await db.vocabItems.update(id, changes);
    return { ...item, ...changes };
  });
}

export function deleteItem(id: string): Promise<void> {
  return db.vocabItems.delete(id);
}

export function deleteDay(dateKey: string): Promise<void> {
  return db.transaction('rw', db.vocabItems, db.studyPacks, async () => {
    await db.vocabItems.where('dateKey').equals(dateKey).delete();
    await db.studyPacks.delete(packIdFor(dateKey));
  });
}

export function clearAllData(): Promise<void> {
  return db.transaction('rw', db.vocabItems, db.studyPacks, async () => {
    await db.vocabItems.clear();
    await db.studyPacks.clear();
  });
}

export function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'QuotaExceededError') return true;
  const inner = (error as { inner?: unknown }).inner;
  return inner instanceof Error && inner.name === 'QuotaExceededError';
}
