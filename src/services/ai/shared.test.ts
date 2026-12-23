import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestJson } from './shared';

const fetchMock = vi.fn<typeof fetch>();
const key = 'test-only-provider-key';
const options = { apiKey: key, timeoutMs: 120_000, retries: 2 };
const respond = (status: number, body: unknown, headers?: HeadersInit) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers }));
const request = (signal?: AbortSignal) => requestJson(
  'https://example.test/generate', { method: 'POST', body: '{}' }, { ...options, signal },
);

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('transient provider failures', () => {
  it('retries a 503 with backoff, using the same overall deadline', async () => {
    respond(503, { error: { message: 'High demand' } });
    respond(200, { ok: true });
    const result = request();
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![1]?.signal).toBe(fetchMock.mock.calls[1]![1]?.signal);
  });

  it('stops after two retries and keeps the key out of the final error', async () => {
    for (let attempt = 0; attempt < 3; attempt++) respond(503, { error: { message: `Rejected ${key}` } });
    const result = request().catch((error: Error) => error);
    await vi.runAllTimersAsync();
    const error = await result as Error;
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(error.message).toContain('HTTP 503');
    expect(error.message).not.toContain(key);
  });

  it.each([400, 401, 403, 404, 429])('does not retry HTTP %i', async (status) => {
    respond(status, { error: { message: 'Rejected' } });
    await expect(request()).rejects.toThrow(`HTTP ${status}`);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not retry ambiguous network failures', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(request()).rejects.toThrow('Network error');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('respects a server Retry-After header', async () => {
    respond(503, {}, { 'Retry-After': '4' });
    respond(200, { ok: true });
    const result = request();
    await vi.advanceTimersByTimeAsync(3999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ ok: true });
  });

  it('cancels during backoff without sending another request', async () => {
    respond(503, {});
    const controller = new AbortController();
    const result = request(controller.signal).catch((error: Error) => error);
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    expect((await result as Error).message).toBe('The request was cancelled.');
    await vi.runAllTimersAsync();
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
