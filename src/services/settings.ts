import { browser } from 'wxt/browser';
import { DEFAULT_MODELS, DEFAULT_SETTINGS, RETIRED_GEMINI_MODELS, STORAGE_KEYS } from '../core/constants';
import { UserSettingsSchema } from '../core/schemas';
import type { UserSettings } from '../core/types';

/** Reads settings from chrome.storage.local and validates them. Invalid fields fall back to defaults. */
export async function loadSettings(): Promise<UserSettings> {
  const stored = (await browser.storage.local.get(STORAGE_KEYS.settings))[STORAGE_KEYS.settings];
  const candidate: Record<string, unknown> = {
    ...DEFAULT_SETTINGS,
    ...(stored && typeof stored === 'object' ? stored : {}),
  };
  if (
    candidate.provider === 'gemini' &&
    typeof candidate.model === 'string' &&
    RETIRED_GEMINI_MODELS.includes(candidate.model.trim().replace(/^models\//, ''))
  ) {
    candidate.model = DEFAULT_MODELS.gemini;
  }
  const parsed = UserSettingsSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;

  // Drop only the broken fields instead of losing the whole object (e.g. the API key).
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string') {
      candidate[key] = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key];
    }
  }
  const retry = UserSettingsSchema.safeParse(candidate);
  return retry.success ? retry.data : { ...DEFAULT_SETTINGS };
}

/** Merges `patch` into the stored settings. Throws a ZodError if the result is invalid. */
export async function saveSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const next = UserSettingsSchema.parse({ ...(await loadSettings()), ...patch });
  await browser.storage.local.set({ [STORAGE_KEYS.settings]: next });
  return next;
}

export function subscribeSettings(callback: () => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && STORAGE_KEYS.settings in changes) callback();
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** "AIza...x9Qk" style mask for display. */
export function maskApiKey(key: string): string {
  if (!key) return '';
  if (key.length <= 10) return '•'.repeat(key.length);
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}
