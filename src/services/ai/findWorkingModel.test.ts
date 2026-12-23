import { beforeEach, describe, expect, it, vi } from 'vitest';
import { candidateModels, findWorkingGeminiModel } from './findWorkingModel';
import { AIProviderError } from './provider.interface';

const mocks = vi.hoisted(() => ({ listModels: vi.fn(), testConnection: vi.fn() }));
vi.mock('./gemini.adapter', () => ({ geminiAdapter: mocks }));
const entry = (id: string) => ({ id, label: id });
const current = 'gemini-99-flash-lite';
const next = 'gemini-100-flash-lite';
const settings = { apiKey: 'test-only-key', model: current };

beforeEach(() => vi.resetAllMocks());

describe('working Gemini model selection', () => {
  it('keeps the current listed text model first and excludes specialized models', () => {
    const candidates = candidateModels([
      entry(next), entry('gemini-101-flash-image'), entry('gemini-101-flash-tts'),
      entry('gemini-101-flash-live'), entry('gemini-101-pro'), entry(current),
    ], `models/${current}`);
    expect(candidates.map(({ id }) => id)).toEqual([current, next]);
  });

  it('prefers stable lite models over previews and limits generation tests to three', () => {
    const candidates = candidateModels([
      entry('gemini-999-flash-preview'), entry('gemini-97-flash-lite'), entry(next),
      entry('gemini-101-flash'), entry('gemini-98-flash-lite'),
    ], 'removed-model');
    expect(candidates.map(({ id }) => id)).toEqual([next, 'gemini-98-flash-lite', 'gemini-97-flash-lite']);
  });

  it('selects a model that actually generates JSON after another model is overloaded', async () => {
    mocks.listModels.mockResolvedValue([entry(current), entry(next)]);
    mocks.testConnection.mockRejectedValueOnce(new AIProviderError('Busy', 503)).mockResolvedValueOnce('Generated JSON');
    const result = await findWorkingGeminiModel(settings);
    expect(result).toMatchObject({ ok: true, model: entry(next) });
    expect(mocks.testConnection).toHaveBeenCalledTimes(2);
    expect(mocks.testConnection.mock.calls[1]![0]).toMatchObject({ ...settings, model: next });
    expect(settings.model).toBe(current);
  });

  it('does not run extra generation requests after the first success', async () => {
    mocks.listModels.mockResolvedValue([entry(current), entry(next)]);
    mocks.testConnection.mockResolvedValue('Generated JSON');
    expect(await findWorkingGeminiModel(settings)).toMatchObject({ ok: true, model: entry(current) });
    expect(mocks.testConnection).toHaveBeenCalledOnce();
  });

  it('keeps the selected model unchanged when all candidates fail', async () => {
    mocks.listModels.mockResolvedValue([entry(current), entry(next)]);
    mocks.testConnection.mockRejectedValue(new AIProviderError('Busy', 503));
    const result = await findWorkingGeminiModel(settings);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('HTTP 503') });
    expect(settings.model).toBe(current);
  });

  it.each([401, 403])('stops on HTTP %i rather than testing more models with rejected credentials', async (status) => {
    mocks.listModels.mockResolvedValue([entry(current), entry(next)]);
    mocks.testConnection.mockRejectedValue(new AIProviderError('Key rejected', status));
    await expect(findWorkingGeminiModel(settings)).rejects.toThrow('Key rejected');
    expect(mocks.testConnection).toHaveBeenCalledOnce();
  });
});
