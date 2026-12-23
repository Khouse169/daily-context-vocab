import type { ConnectionDraft, UserSettings } from '../../core/types';

const DEFAULT_BASE_URLS = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  openai_compatible: 'https://api.openai.com/v1',
};

type Target = Pick<ConnectionDraft, 'provider' | 'baseUrl'>;

/** A saved credential belongs only to its configured provider and endpoint. */
export function canUseStoredKey(draft: Target, stored: UserSettings): boolean {
  if (draft.provider !== stored.provider || !stored.apiKey) return false;
  try {
    const endpoint = (target: Target) => new URL(
      target.baseUrl?.trim() || DEFAULT_BASE_URLS[target.provider],
    ).href.replace(/\/+$/, '');
    return endpoint(draft) === endpoint(stored);
  } catch {
    return false;
  }
}
