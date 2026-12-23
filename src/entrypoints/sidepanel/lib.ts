import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import type {
  ConnectionDraft,
  GeneratePackResponse,
  FindModelDraft,
  FindModelResponse,
  ListModelsResponse,
  ModelListDraft,
  RuntimeMessage,
  TestConnectionResponse,
  UserSettings,
} from '../../core/types';
import { loadSettings, subscribeSettings } from '../../services/settings';

/** Current settings, kept in sync with chrome.storage. `null` while loading. */
export function useSettings(): UserSettings | null {
  const [settings, setSettings] = useState<UserSettings | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void loadSettings().then((next) => {
        if (alive) setSettings(next);
      });
    };
    refresh();
    const unsubscribe = subscribeSettings(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  return settings;
}

async function send(message: RuntimeMessage): Promise<unknown> {
  return browser.runtime.sendMessage(message);
}

export async function requestGeneratePack(
  dateKey: string,
  force: boolean,
): Promise<GeneratePackResponse> {
  try {
    const response = await send({ type: 'GENERATE_PACK', payload: { dateKey, force } });
    if (response && typeof response === 'object' && 'ok' in response) {
      return response as GeneratePackResponse;
    }
  } catch {
    // Background not reachable; fall through.
  }
  return { ok: false, error: 'The extension did not respond. Try again.' };
}

export async function requestTestConnection(
  draft: ConnectionDraft,
): Promise<TestConnectionResponse> {
  try {
    const response = await send({ type: 'TEST_CONNECTION', payload: draft });
    if (response && typeof response === 'object' && 'ok' in response && 'message' in response) {
      return response as TestConnectionResponse;
    }
  } catch {
    // Background not reachable; fall through.
  }
  return { ok: false, message: 'The extension did not respond. Try again.' };
}

export async function requestListModels(draft: ModelListDraft): Promise<ListModelsResponse> {
  try {
    const response = await send({ type: 'LIST_MODELS', payload: draft });
    if (response && typeof response === 'object' && 'ok' in response) {
      return response as ListModelsResponse;
    }
  } catch {
    // Background not reachable; fall through.
  }
  return { ok: false, message: 'The extension did not respond. Try again.' };
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export async function requestFindWorkingModel(draft: FindModelDraft): Promise<FindModelResponse> {
  try {
    const response = await send({ type: 'FIND_WORKING_MODEL', payload: draft });
    if (response && typeof response === 'object' && 'ok' in response && 'message' in response) {
      return response as FindModelResponse;
    }
  } catch {
    // Background not reachable; fall through.
  }
  return { ok: false, message: 'The extension did not respond. Try again.' };
}

/** Shared Tailwind class strings. */
export const btn = {
  primary:
    'rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50',
  secondary:
    'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50',
  danger:
    'rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50',
  ghost: 'rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100',
};

export const inputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200';
