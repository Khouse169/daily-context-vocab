import { APP_ID, BACKUP_SCHEMA_VERSION, LIMITS } from '../core/constants';
import { BackupPayloadSchema, formatZodError } from '../core/schemas';
import type {
  BackupPayload,
  DailyStudyPack,
  ImportMode,
  ImportResult,
  VocabItem,
} from '../core/types';
import { db } from './db';
import { saveSettings } from './settings';
import { remapStoryIds } from './textProcessor';

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

// ---------- Export ----------

/** All items and study packs. Settings and the API key are never included. */
export async function createFullBackup(): Promise<BackupPayload> {
  const [items, studyPacks] = await db.transaction('r', db.vocabItems, db.studyPacks, () =>
    Promise.all([db.vocabItems.toArray(), db.studyPacks.toArray()]),
  );
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: APP_ID,
    exportedAt: new Date().toISOString(),
    exportType: 'full_backup',
    items,
    studyPacks,
  };
}

/** Resets learning progress so the recipient starts fresh. */
function toSharedItem(item: VocabItem): VocabItem {
  const { lastReviewedAt: _omit, ...rest } = item;
  return { ...rest, status: 'new', reviewCount: 0 };
}

/** Items from the chosen dates, with definitions and source context but no progress. */
export async function createSharedDeck(dateKeys: string[]): Promise<BackupPayload> {
  if (dateKeys.length === 0) throw new BackupError('Choose at least one day to share.');
  const items = await db.vocabItems.where('dateKey').anyOf(dateKeys).sortBy('createdAt');
  if (items.length === 0) throw new BackupError('The selected days have no items.');
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: APP_ID,
    exportedAt: new Date().toISOString(),
    exportType: 'shared_deck',
    items: items.map(toSharedItem),
  };
}

export async function markBackupCompleted(): Promise<void> {
  await saveSettings({ lastBackupAt: Date.now() });
}

export function backupFileName(payload: BackupPayload): string {
  const stamp = payload.exportedAt.slice(0, 10);
  const kind = payload.exportType === 'full_backup' ? 'backup' : 'deck';
  return `daily-context-vocab-${kind}-${stamp}.json`;
}

/** Triggers a browser download of the payload (side panel only). */
export function downloadJson(payload: BackupPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = backupFileName(payload);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Exports a full backup, downloads it and records the backup time. */
export async function exportFullBackup(): Promise<void> {
  const payload = await createFullBackup();
  downloadJson(payload);
  await markBackupCompleted();
}

// ---------- Import: parsing ----------

/** Reads and validates a backup file. Nothing touches IndexedDB here. */
export async function parseBackupFile(file: File): Promise<BackupPayload> {
  if (file.size > LIMITS.maxImportFileBytes) {
    const mb = Math.round(LIMITS.maxImportFileBytes / 1024 / 1024);
    throw new BackupError(`The file is larger than ${mb} MB.`);
  }
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new BackupError('The file is not valid JSON.');
  }
  const parsed = BackupPayloadSchema.safeParse(json);
  if (!parsed.success) {
    throw new BackupError(`This is not a valid backup file: ${formatZodError(parsed.error)}`);
  }
  return parsed.data;
}

export function defaultImportMode(payload: BackupPayload): ImportMode {
  return payload.exportType === 'shared_deck' ? 'skip' : 'merge';
}

// ---------- Import: writing ----------

const matchKey = (item: Pick<VocabItem, 'normalizedText' | 'dateKey'>) =>
  `${item.normalizedText}\u0000${item.dateKey}`;

/** Imported record wins in 'merge' only if it has newer definitions or more reviews. */
function isNewer(incoming: VocabItem, local: VocabItem): boolean {
  const incomingEdit = incoming.definitions.updatedAt ?? 0;
  const localEdit = local.definitions.updatedAt ?? 0;
  return incomingEdit > localEdit || incoming.reviewCount > local.reviewCount;
}

function mergeItem(local: VocabItem, incoming: VocabItem): VocabItem {
  const incomingEdit = incoming.definitions.updatedAt ?? 0;
  const localEdit = local.definitions.updatedAt ?? 0;
  const newerProgress = incoming.reviewCount > local.reviewCount;
  return {
    ...local,
    definitions: incomingEdit > localEdit ? incoming.definitions : local.definitions,
    status: newerProgress ? incoming.status : local.status,
    reviewCount: Math.max(local.reviewCount, incoming.reviewCount),
    lastReviewedAt: newerProgress ? incoming.lastReviewedAt : local.lastReviewedAt,
  };
}

/** Points a pack's item references at local ids; drops references to unknown items. */
function remapPack(pack: DailyStudyPack, idMap: Map<string, string>): DailyStudyPack {
  const map = (id: string) => idMap.get(id) ?? null;
  return {
    ...pack,
    itemIds: pack.itemIds.flatMap((id) => (idMap.has(id) ? [idMap.get(id)!] : [])),
    content: {
      contextualStory: {
        ...pack.content.contextualStory,
        englishText: remapStoryIds(pack.content.contextualStory.englishText, map),
      },
      clozeExercises: pack.content.clozeExercises.flatMap((exercise) =>
        idMap.has(exercise.itemId) ? [{ ...exercise, itemId: idMap.get(exercise.itemId)! }] : [],
      ),
    },
  };
}

/**
 * Imports a validated payload in one read-write transaction.
 * - skip: keep local records, add only new ones.
 * - merge: add new ones, update matches that are newer.
 * - replace: wipe both tables and restore the file. The UI must confirm first.
 */
export async function importBackup(payload: BackupPayload, mode: ImportMode): Promise<ImportResult> {
  const shared = payload.exportType === 'shared_deck';
  const result: ImportResult = {
    mode,
    itemsAdded: 0,
    itemsUpdated: 0,
    itemsSkipped: 0,
    packsAdded: 0,
    packsUpdated: 0,
    packsSkipped: 0,
  };

  await db.transaction('rw', db.vocabItems, db.studyPacks, async () => {
    if (mode === 'replace') {
      await db.vocabItems.clear();
      await db.studyPacks.clear();
    }

    const localItems = mode === 'replace' ? [] : await db.vocabItems.toArray();
    const byId = new Map(localItems.map((item) => [item.id, item]));
    const byKey = new Map(localItems.map((item) => [matchKey(item), item]));

    const toPut: VocabItem[] = [];
    // Imported id -> id the item has locally after import (used to remap packs).
    const idMap = new Map<string, string>();

    for (const raw of payload.items) {
      const incoming = shared ? toSharedItem(raw) : raw;
      const local = byId.get(incoming.id) ?? byKey.get(matchKey(incoming));

      if (!local) {
        // Also dedupes repeated entries inside the file itself.
        byId.set(incoming.id, incoming);
        byKey.set(matchKey(incoming), incoming);
        idMap.set(incoming.id, incoming.id);
        toPut.push(incoming);
        result.itemsAdded++;
        continue;
      }

      idMap.set(incoming.id, local.id);
      if (mode === 'merge' && !shared && isNewer(incoming, local)) {
        const merged = mergeItem(local, incoming);
        byId.set(local.id, merged);
        toPut.push(merged);
        result.itemsUpdated++;
      } else {
        result.itemsSkipped++;
      }
    }
    if (toPut.length) await db.vocabItems.bulkPut(toPut);

    if (shared || !payload.studyPacks?.length) return;

    for (const rawPack of payload.studyPacks) {
      const pack = remapPack(rawPack, idMap);
      const local = mode === 'replace' ? undefined : await db.studyPacks.get(pack.id);
      if (!local) {
        await db.studyPacks.put(pack);
        result.packsAdded++;
      } else if (mode === 'merge' && pack.generatedAt > local.generatedAt) {
        await db.studyPacks.put(pack);
        result.packsUpdated++;
      } else {
        result.packsSkipped++;
      }
    }
  });

  return result;
}

export function describeImportResult(r: ImportResult): string {
  const parts = [`${r.itemsAdded} added`];
  if (r.itemsUpdated) parts.push(`${r.itemsUpdated} updated`);
  if (r.itemsSkipped) parts.push(`${r.itemsSkipped} skipped`);
  const packs = r.packsAdded + r.packsUpdated;
  if (packs) parts.push(`${packs} study pack${packs === 1 ? '' : 's'} restored`);
  return `Import finished: ${parts.join(', ')}.`;
}
