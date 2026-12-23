import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { toDateKey } from '../core/dates';
import { RuntimeMessageSchema } from '../core/schemas';
import type {
  CapturePayload,
  CaptureResponse,
  ConnectionDraft,
  GeneratePackResponse,
  FindModelDraft,
  FindModelResponse,
  ListModelsResponse,
  ModelListDraft,
  RuntimeMessage,
  TestConnectionResponse,
} from '../core/types';
import { AIProviderError } from '../services/ai/provider.interface';
import { getAdapter } from '../services/ai/registry';
import { canUseStoredKey } from '../services/ai/connection';
import { findWorkingGeminiModel } from '../services/ai/findWorkingModel';
import type { VocabItem } from '../core/types';
import {
  applyQuickDefinitions,
  findPreviousDefinitions,
  isQuotaError,
  saveCapturedItem,
} from '../services/db';
import { quickDefine } from '../services/quickTranslate';
import { loadSettings } from '../services/settings';
import { StudyPackError, generateStudyPack } from '../services/studyPack';
import { createVocabItem } from '../services/textProcessor';
import { startLocalReload } from '../services/localReload';

const CAPTURE_SCRIPT = '/content-scripts/content.js';

const CAPTURE_MESSAGES: Record<CaptureResponse['status'], string> = {
  saved: 'Saved',
  saved_seen_before: 'Saved (Seen previously)',
  duplicate_today: 'Already saved today',
  error: 'Could not save',
};

async function handleCapture(payload: CapturePayload): Promise<CaptureResponse> {
  const item = createVocabItem(payload, toDateKey());
  if (!item) return { status: 'error', message: 'Nothing to save' };
  try {
    const status = await saveCapturedItem(item);
    if (status !== 'duplicate_today') void fillQuickDefinitions(item);
    return { status, message: CAPTURE_MESSAGES[status] };
  } catch (error) {
    return {
      status: 'error',
      message: isQuotaError(error)
        ? 'Storage is full. Export a backup and delete old days.'
        : CAPTURE_MESSAGES.error,
    };
  }
}

/**
 * Runs after the toast is sent. Reuses definitions from an earlier save of the same
 * text when possible; otherwise asks the free translation APIs. Errors are ignored.
 */
async function fillQuickDefinitions(item: VocabItem): Promise<void> {
  try {
    const previous = await findPreviousDefinitions(item);
    if (previous) {
      const { source: _s, updatedAt: _u, ...defs } = previous;
      await applyQuickDefinitions(item.id, defs);
      return;
    }
    if (!(await loadSettings()).quickTranslate) return;
    await applyQuickDefinitions(item.id, await quickDefine(item));
  } catch {
    // The study pack will fill the definitions later.
  }
}

/** One generation per date at a time; repeated clicks share the same request. */
const inFlight = new Map<string, Promise<GeneratePackResponse>>();

function handleGenerate(dateKey: string, force: boolean): Promise<GeneratePackResponse> {
  const running = inFlight.get(dateKey);
  if (running) return running;
  const task = generateStudyPack(dateKey, { force })
    .then((r): GeneratePackResponse => ({ ok: true, pack: r.pack, fromCache: r.fromCache }))
    .catch((error: unknown): GeneratePackResponse => {
      if (error instanceof AIProviderError || error instanceof StudyPackError) {
        return { ok: false, error: error.message };
      }
      if (isQuotaError(error)) {
        return { ok: false, error: 'Storage is full. Export a backup and delete old days.' };
      }
      return { ok: false, error: 'Something went wrong while generating the study pack.' };
    })
    .finally(() => inFlight.delete(dateKey));
  inFlight.set(dateKey, task);
  return task;
}

async function handleTestConnection(draft: ConnectionDraft): Promise<TestConnectionResponse> {
  const stored = await loadSettings();
  const apiKey = draft.apiKey?.trim() || (canUseStoredKey(draft, stored) ? stored.apiKey : '');
  if (!apiKey) return { ok: false, message: 'Enter an API key first.' };
  try {
    const message = await getAdapter(draft.provider).testConnection({
      apiKey,
      model: draft.model,
      baseUrl: draft.baseUrl?.trim() || undefined,
    });
    return { ok: true, message };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof AIProviderError ? error.message : 'Connection test failed.',
    };
  }
}

async function handleListModels(draft: ModelListDraft): Promise<ListModelsResponse> {
  const stored = await loadSettings();
  const apiKey = draft.apiKey?.trim() || (canUseStoredKey(draft, stored) ? stored.apiKey : '');
  if (!apiKey) return { ok: false, message: 'Enter an API key first.' };
  const adapter = getAdapter(draft.provider);
  if (!adapter.listModels) return { ok: false, message: 'Enter the model name manually for this provider.' };
  try {
    const models = await adapter.listModels({ apiKey, baseUrl: draft.baseUrl });
    return { ok: true, models };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof AIProviderError ? error.message : 'Could not load models.',
    };
  }
}

async function handleFindModel(draft: FindModelDraft): Promise<FindModelResponse> {
  const stored = await loadSettings();
  const apiKey = draft.apiKey?.trim() || (canUseStoredKey(draft, stored) ? stored.apiKey : '');
  if (!apiKey) return { ok: false, message: 'Enter an API key for this provider and endpoint first.' };
  if (draft.provider !== 'gemini') return { ok: false, message: 'Automatic model discovery is available for Gemini.' };
  try {
    return await findWorkingGeminiModel({ apiKey, model: draft.currentModel ?? '', baseUrl: draft.baseUrl });
  } catch (error) {
    return { ok: false, message: error instanceof AIProviderError ? error.message : 'Could not test available models.' };
  }
}

function route(message: RuntimeMessage, fromTab: boolean): Promise<unknown> | null {
  switch (message.type) {
    case 'CAPTURE_VOCAB':
      return handleCapture(message.payload);
    case 'GENERATE_PACK':
      // Only extension pages (the side panel) may trigger API calls.
      return fromTab ? null : handleGenerate(message.payload.dateKey, message.payload.force);
    case 'TEST_CONNECTION':
      return fromTab ? null : handleTestConnection(message.payload);
    case 'LIST_MODELS':
      return fromTab ? null : handleListModels(message.payload);
    case 'FIND_WORKING_MODEL':
      return fromTab ? null : handleFindModel(message.payload);
  }
}

export default defineBackground(() => {
  // Captured web pages must not be able to read provider credentials.
  void browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  if (import.meta.env.WXT_LOCAL_RELOAD === 'true') {
    startLocalReload(import.meta.env.WXT_LOCAL_BUILD_ID, () => inFlight.size === 0);
  }
  browser.runtime.onInstalled.addListener(() => {
    void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command !== 'capture-vocab' || tab?.id === undefined) return;
    // The shortcut grants activeTab for this tab, so we can inject without host permissions.
    // Pages like chrome:// or the Web Store refuse injection; there is nothing to capture there.
    browser.scripting
      .executeScript({ target: { tabId: tab.id }, files: [CAPTURE_SCRIPT] })
      .catch(() => undefined);
  });

  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id) return false;
    const parsed = RuntimeMessageSchema.safeParse(raw);
    if (!parsed.success) return false;
    const task = route(parsed.data, sender.tab !== undefined);
    if (!task) return false;
    task.then(sendResponse, () => sendResponse(undefined));
    return true; // keep the channel open for the async response
  });
});
