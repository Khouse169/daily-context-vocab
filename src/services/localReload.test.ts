import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startLocalReload } from './localReload';

const mocks = vi.hoisted(() => ({
  alarmListener: vi.fn(),
  installedListener: vi.fn(),
  get: vi.fn(),
  create: vi.fn(),
  reload: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('wxt/browser', () => ({
  browser: {
    runtime: {
      getURL: (file: string) => `chrome-extension://test-extension${file}`,
      reload: mocks.reload,
      onInstalled: { addListener: mocks.installedListener },
    },
    alarms: { get: mocks.get, create: mocks.create, onAlarm: { addListener: mocks.alarmListener } },
  },
}));

const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 0)); };
const respond = (body: unknown) => mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => body });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.get.mockResolvedValue(undefined);
  mocks.create.mockResolvedValue(undefined);
  vi.stubGlobal('fetch', mocks.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('local Edge reload', () => {
  it('checks only its own packaged file and recreates the periodic alarm', async () => {
    respond({ buildId: 'current' });
    startLocalReload('current', () => true);
    await settle();
    expect(mocks.fetch).toHaveBeenCalledWith(
      expect.stringMatching(/^chrome-extension:\/\/test-extension\/local-build.json\?check=\d+$/),
      { cache: 'no-store' },
    );
    expect(mocks.create).toHaveBeenCalledWith('check-local-build', { periodInMinutes: 1 });
    expect(mocks.reload).not.toHaveBeenCalled();
  });

  it('reloads once after a different build is published', async () => {
    respond({ buildId: 'next' });
    startLocalReload('current', () => true);
    await settle();
    mocks.alarmListener.mock.calls[0]![0]({ name: 'check-local-build' });
    await settle();
    expect(mocks.reload).toHaveBeenCalledTimes(1);
  });

  it('defers reload while a study pack is being generated', async () => {
    let ready = false;
    startLocalReload('current', () => ready);
    await settle();
    expect(mocks.fetch).not.toHaveBeenCalled();
    ready = true;
    respond({ buildId: 'next' });
    mocks.alarmListener.mock.calls[0]![0]({ name: 'check-local-build' });
    await settle();
    expect(mocks.reload).toHaveBeenCalledOnce();
  });

  it.each([{}, { buildId: '' }, { buildId: 1 }])('ignores invalid markers: %j', async (body) => {
    respond(body);
    startLocalReload('current', () => true);
    await settle();
    expect(mocks.reload).not.toHaveBeenCalled();
  });

  it('retries after missing files or transient file errors', async () => {
    mocks.fetch.mockRejectedValueOnce(new Error('file unavailable'));
    startLocalReload('current', () => true);
    await settle();
    expect(mocks.reload).not.toHaveBeenCalled();
    respond({ buildId: 'next' });
    mocks.alarmListener.mock.calls[0]![0]({ name: 'check-local-build' });
    await settle();
    expect(mocks.reload).toHaveBeenCalledOnce();
  });
});
