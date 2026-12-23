import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../core/constants';
import { loadSettings, saveSettings } from './settings';

const storage = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: storage } } }));

beforeEach(() => vi.clearAllMocks());

describe('saved model choices', () => {
  it.each(['gemini-2.5-flash', 'models/gemini-2.5-flash', 'future-model'])
    ('preserves %s when loading and saving other settings', async (model) => {
      const saved = { ...DEFAULT_SETTINGS, model, apiKey: 'saved-api-key' };
      storage.get.mockResolvedValue({ [STORAGE_KEYS.settings]: saved });
      expect((await loadSettings()).model).toBe(model);
      expect(await saveSettings({ preferredStoryTopic: 'travel' })).toEqual({
        ...saved, preferredStoryTopic: 'travel',
      });
      expect(storage.set).toHaveBeenCalledWith({
        [STORAGE_KEYS.settings]: { ...saved, preferredStoryTopic: 'travel' },
      });
    });

  it('saves a new model and reads it back unchanged', async () => {
    storage.get.mockResolvedValue({ [STORAGE_KEYS.settings]: DEFAULT_SETTINGS });
    storage.set.mockImplementation(async (value) => storage.get.mockResolvedValue(value));
    await saveSettings({ model: 'future-custom-model' });
    expect((await loadSettings()).model).toBe('future-custom-model');
  });
});
