import { browser } from 'wxt/browser';

const ALARM = 'check-local-build';

/** Reads only a packaged file. There is no network listener or remote update endpoint. */
export function startLocalReload(buildId: string, canReload: () => boolean): void {
  let checking = false;
  let reloading = false;
  const check = async () => {
    if (checking || reloading || !canReload()) return;
    checking = true;
    try {
      const response = await fetch(
        `${new URL('local-build.json', browser.runtime.getURL('/')).href}?check=${Date.now()}`,
        { cache: 'no-store' },
      );
      if (!response.ok) return;
      const marker: unknown = await response.json();
      if (
        marker && typeof marker === 'object' && 'buildId' in marker &&
        typeof marker.buildId === 'string' && marker.buildId.length > 0 &&
        marker.buildId !== buildId && canReload()
      ) {
        reloading = true;
        browser.runtime.reload();
      }
    } catch {
      // An incomplete deployment is retried on the next alarm.
    } finally {
      checking = false;
    }
  };
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) void check();
  });
  browser.runtime.onInstalled.addListener(() => {
    void browser.alarms.create(ALARM, { periodInMinutes: 1 });
  });
  // Recreate the alarm if the browser discarded it when restarting.
  void browser.alarms.get(ALARM).then((alarm) => {
    if (!alarm) void browser.alarms.create(ALARM, { periodInMinutes: 1 });
  });
  void check();
}
