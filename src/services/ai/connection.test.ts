import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../core/constants';
import { canUseStoredKey } from './connection';

const saved = { ...DEFAULT_SETTINGS, apiKey: 'test-only-key' };

describe('saved credential scope', () => {
  it('reuses a key only for the configured provider and endpoint', () => {
    expect(canUseStoredKey({ provider: 'gemini' }, saved)).toBe(true);
    expect(canUseStoredKey({ provider: 'openai_compatible' }, saved)).toBe(false);
    expect(canUseStoredKey({ provider: 'gemini', baseUrl: 'https://another.example/v1beta' }, saved)).toBe(false);
  });

  it('recognizes the explicitly entered default URL and trailing slash', () => {
    expect(canUseStoredKey({ provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/' }, saved)).toBe(true);
  });

  it('does not reuse a proxy key for the public API', () => {
    const proxy = { ...saved, baseUrl: 'https://proxy.example/v1beta' };
    expect(canUseStoredKey({ provider: 'gemini' }, proxy)).toBe(false);
    expect(canUseStoredKey({ provider: 'gemini', baseUrl: proxy.baseUrl }, proxy)).toBe(true);
  });

  it('rejects empty credentials or invalid targets', () => {
    expect(canUseStoredKey({ provider: 'gemini' }, { ...saved, apiKey: '' })).toBe(false);
    expect(canUseStoredKey({ provider: 'gemini', baseUrl: 'bad url' }, saved)).toBe(false);
  });
});
