// Domain models shared by background, content script and side panel.

export type ItemType = 'word' | 'phrase' | 'sentence';
export type MasteryStatus = 'new' | 'learning' | 'mastered';
/** 'quick' = free translation API at capture time; the next study pack replaces it. */
export type DefinitionSource = 'pending' | 'quick' | 'ai_batch' | 'user_edited';
export type ProviderId = 'gemini' | 'openai_compatible';

export interface SourceContext {
  sentence: string; // Surrounding sentence extracted from DOM
  url: string; // Sanitized page URL (query params/hashes stripped)
  pageTitle: string;
}

export interface Definitions {
  english?: string;
  vietnamese?: string;
  partOfSpeech?: string;
  ipa?: string;
  source: DefinitionSource;
  updatedAt?: number;
}

export interface VocabItem {
  id: string; // UUID v4
  dateKey: string; // Local date "YYYY-MM-DD"
  text: string;
  normalizedText: string;
  type: ItemType;
  sourceContext: SourceContext;
  definitions: Definitions;
  status: MasteryStatus;
  reviewCount: number;
  createdAt: number;
  lastReviewedAt?: number;
}

export interface ContextualStoryContent {
  topic: string;
  englishText: string; // Target terms wrapped as {{itemId::term}}
  vietnameseTranslation: string;
}

export interface ClozeExercise {
  itemId: string;
  questionSentence: string; // Contains "_____"
  hint: string;
  answer: string;
}

export interface DailyStudyPack {
  id: string; // `pack_${dateKey}`
  dateKey: string;
  itemIds: string[];
  generatedAt: number;
  modelUsed: string;
  content: {
    contextualStory: ContextualStoryContent;
    clozeExercises: ClozeExercise[];
  };
}

export interface UserSettings {
  provider: ProviderId;
  apiKey: string; // chrome.storage.local only. Never synced, logged or exported.
  baseUrl?: string;
  model: string;
  preferredStoryTopic?: string;
  includeSpacedRepetition: boolean;
  /** Translate each item right after capture with free APIs (MyMemory + Free Dictionary). */
  quickTranslate: boolean;
  lastBackupAt?: number;
}

// ---------- Backup ----------

export type ExportType = 'full_backup' | 'shared_deck';
export type ImportMode = 'skip' | 'merge' | 'replace';

export interface BackupPayload {
  schemaVersion: 1;
  app: 'daily-context-vocab';
  exportedAt: string; // ISO 8601
  exportType: ExportType;
  items: VocabItem[];
  studyPacks?: DailyStudyPack[];
}

export interface ImportResult {
  mode: ImportMode;
  itemsAdded: number;
  itemsUpdated: number;
  itemsSkipped: number;
  packsAdded: number;
  packsUpdated: number;
  packsSkipped: number;
}

// ---------- AI ----------

export interface AIEnrichedItem {
  itemId: string;
  english: string;
  vietnamese: string;
  partOfSpeech: string;
}

export interface AIResponsePayload {
  enrichedItems: AIEnrichedItem[];
  contextualStory: ContextualStoryContent;
  clozeExercises: ClozeExercise[];
}

/** What the AI layer receives for each item. `itemId` may be a short alias. */
export interface AIInputItem {
  itemId: string;
  text: string;
  type: ItemType;
  sourceSentence: string;
  needsDefinition: boolean;
}

// ---------- Runtime messages ----------

export interface CapturePayload {
  text: string;
  sentence: string;
  url: string;
  pageTitle: string;
}

export type CaptureStatus = 'saved' | 'saved_seen_before' | 'duplicate_today' | 'error';

export interface CaptureResponse {
  status: CaptureStatus;
  message: string;
}

export interface ConnectionDraft {
  provider: ProviderId;
  apiKey?: string; // Empty/undefined = use the stored key
  baseUrl?: string;
  model: string;
}

export type ModelListDraft = Omit<ConnectionDraft, 'model'>;
export type FindModelDraft = ModelListDraft & { currentModel?: string };

export interface AIModel {
  id: string;
  label: string;
}

export type ListModelsResponse =
  | { ok: true; models: AIModel[] }
  | { ok: false; message: string };

export type FindModelResponse =
  | { ok: true; model: AIModel; message: string }
  | { ok: false; message: string };

export type RuntimeMessage =
  | { type: 'CAPTURE_VOCAB'; payload: CapturePayload }
  | { type: 'GENERATE_PACK'; payload: { dateKey: string; force: boolean } }
  | { type: 'TEST_CONNECTION'; payload: ConnectionDraft }
  | { type: 'LIST_MODELS'; payload: ModelListDraft }
  | { type: 'FIND_WORKING_MODEL'; payload: FindModelDraft };

export type GeneratePackResponse =
  | { ok: true; pack: DailyStudyPack; fromCache: boolean }
  | { ok: false; error: string };

export interface TestConnectionResponse {
  ok: boolean;
  message: string;
}
