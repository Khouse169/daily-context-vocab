import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { geminiAdapter } from './gemini.adapter';

const settings = { apiKey: 'test-key-not-a-real-secret', model: 'models/future-text-model' };
const fetchMock = vi.fn<typeof fetch>();
const model = (id: string, methods = ['generateContent']) => ({
  name: `models/${id}`,
  displayName: `Display ${id}`,
  supportedGenerationMethods: methods,
});
const respond = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('Gemini model discovery', () => {
  it('finds future model names across pages and excludes embedding-only models', async () => {
    respond({ models: [model('future-z'), model('embedding', ['embedContent'])], nextPageToken: 'page /2+' });
    respond({ models: [model('future-a'), model('future-z')] });

    expect(await geminiAdapter.listModels!(settings)).toEqual([
      { id: 'future-a', label: 'Display future-a' },
      { id: 'future-z', label: 'Display future-z' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = new URL(String(fetchMock.mock.calls[0]![0]));
    const second = new URL(String(fetchMock.mock.calls[1]![0]));
    expect(first.pathname).toBe('/v1beta/models');
    expect(first.searchParams.has('key')).toBe(false);
    expect(first.searchParams.get('pageSize')).toBe('1000');
    expect(second.searchParams.get('pageToken')).toBe('page /2+');
    const init = fetchMock.mock.calls[0]![1];
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe(settings.apiKey);
  });

  it('uses the configured base URL and falls back to the model ID for its label', async () => {
    respond({ models: [{ name: 'models/custom-model', supportedGenerationMethods: ['generateContent'] }] });
    expect(await geminiAdapter.listModels!({ ...settings, baseUrl: 'http://localhost:9000/v1beta///' }))
      .toEqual([{ id: 'custom-model', label: 'custom-model' }]);
    expect(String(fetchMock.mock.calls[0]![0])).toBe('http://localhost:9000/v1beta/models?pageSize=1000');
  });

  it('accepts an empty catalog without inventing a fallback model', async () => {
    respond({});
    expect(await geminiAdapter.listModels!(settings)).toEqual([]);
  });

  it('reports a malformed catalog', async () => {
    respond({ models: [{ name: 123 }] });
    await expect(geminiAdapter.listModels!(settings)).rejects.toThrow('Unexpected model list');
  });

  it('stops when pagination repeats a token', async () => {
    respond({ models: [], nextPageToken: 'repeated' });
    respond({ models: [], nextPageToken: 'repeated' });
    await expect(geminiAdapter.listModels!(settings)).rejects.toThrow('repeated model-list page');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([403, 404, 429])('shows HTTP %i errors while redacting the API key', async (status) => {
    respond({ error: { message: `Rejected ${settings.apiKey}` } }, status);
    const error = await geminiAdapter.listModels!(settings).catch((reason: Error) => reason);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(`HTTP ${status}`);
    expect((error as Error).message).not.toContain(settings.apiKey);
  });
});

describe('Gemini model selection', () => {
  it('tests the exact selected model, including a models/ prefix', async () => {
    respond({ candidates: [{ content: { parts: [{ text: '{"status":"ok"}' }] } }] });
    await expect(geminiAdapter.testConnection(settings)).resolves.toContain('generated JSON successfully');
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/future-text-model:generateContent',
    );
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('POST');
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(body.generationConfig.responseMimeType).toBe('application/json');
  });

  it('reports overload during a real generation test even if the model is listed', async () => {
    respond({ error: { message: 'High demand' } }, 503);
    await expect(geminiAdapter.testConnection(settings)).rejects.toThrow('HTTP 503');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not accept model metadata as proof that generation works', async () => {
    respond(model('future-text-model'));
    await expect(geminiAdapter.testConnection(settings)).rejects.toThrow('empty response');
  });

  it('rejects generated JSON that does not match the test schema', async () => {
    respond({ candidates: [{ content: { parts: [{ text: '{"wrong":true}' }] } }] });
    await expect(geminiAdapter.testConnection(settings)).rejects.toThrow('expected test JSON');
  });

  it('sends generation to the selected model without silently falling back on a 404', async () => {
    respond({ error: { message: 'Model was removed' } }, 404);
    await expect(geminiAdapter.generateDailyContent([], settings)).rejects.toThrow('HTTP 404');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/future-text-model:generateContent',
    );
  });
});
