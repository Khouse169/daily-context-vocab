import { useEffect, useState } from 'react';
import { DEFAULT_MODELS } from '../../../core/constants';
import { isAllowedBaseUrl } from '../../../core/schemas';
import type { AIModel, ProviderId, UserSettings } from '../../../core/types';
import { exportFullBackup } from '../../../services/backupService';
import { clearAllData } from '../../../services/db';
import { maskApiKey, saveSettings } from '../../../services/settings';
import { canUseStoredKey } from '../../../services/ai/connection';
import { btn, errorMessage, inputClass, requestFindWorkingModel, requestListModels, requestTestConnection } from '../lib';
import { ConfirmDialog } from './ConfirmDialog';

interface Props {
  settings: UserSettings;
  /** Onboarding hides the "Back" button and the danger zone. */
  onboarding?: boolean;
  onDone: () => void;
}

const PROVIDERS: { id: ProviderId; label: string }[] = [
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'openai_compatible', label: 'OpenAI-compatible' },
];

type Status = { ok: boolean; message: string } | null;

export function SettingsView({ settings, onboarding = false, onDone }: Props) {
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [apiKey, setApiKey] = useState(''); // empty = keep the stored key
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl ?? '');
  const [model, setModel] = useState(settings.model);
  const [topic, setTopic] = useState(settings.preferredStoryTopic ?? '');
  const [spaced, setSpaced] = useState(settings.includeSpacedRepetition);
  const [quick, setQuick] = useState(settings.quickTranslate);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState<'test' | 'save' | 'find' | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [models, setModels] = useState<AIModel[] | null>(null);
  const [modelListError, setModelListError] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelRefresh, setModelRefresh] = useState(0);

  const trimmedBase = baseUrl.trim();
  const hasStoredKey = canUseStoredKey({ provider, baseUrl: trimmedBase || undefined }, settings);
  const baseUrlError =
    trimmedBase && !isAllowedBaseUrl(trimmedBase)
      ? 'Use https:// (http:// only for localhost).'
      : null;

  // Reload for the current credentials. Ignore responses from an earlier key/provider.
  useEffect(() => {
    setModels(null);
    setModelListError(null);
    setLoadingModels(false);
    if (provider !== 'gemini' || !(apiKey.trim() || hasStoredKey) || baseUrlError) return;
    let active = true;
    setLoadingModels(true);
    const timer = setTimeout(() => {
      void requestListModels({
        provider,
        apiKey: apiKey.trim() || undefined,
        baseUrl: trimmedBase || undefined,
      }).then((result) => {
        if (!active) return;
        if (result.ok) setModels(result.models);
        else setModelListError(result.message);
        setLoadingModels(false);
      });
    }, 600);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [provider, apiKey, settings.apiKey, trimmedBase, baseUrlError, modelRefresh, hasStoredKey]);

  const changeProvider = (next: ProviderId) => {
    // Swap the model only if the user hadn't customised it.
    if (model === DEFAULT_MODELS[provider]) setModel(DEFAULT_MODELS[next]);
    setProvider(next);
    setApiKey('');
    setStatus(null);
  };

  const findModel = async () => {
    setBusy('find');
    setStatus(null);
    try {
      const result = await requestFindWorkingModel({
        provider,
        apiKey: apiKey.trim() || undefined,
        baseUrl: trimmedBase || undefined,
        currentModel: model.trim() || undefined,
      });
      if (result.ok) setModel(result.model.id);
      setStatus({ ok: result.ok, message: result.message });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    setStatus(null);
    const result = await requestTestConnection({
      provider,
      apiKey: apiKey.trim() || undefined,
      baseUrl: trimmedBase || undefined,
      model: model.trim(),
    });
    setStatus(result);
    setBusy(null);
  };

  const save = async () => {
    setBusy('save');
    setStatus(null);
    try {
      await saveSettings({
        provider,
        apiKey: apiKey.trim() || (hasStoredKey ? settings.apiKey : ''),
        baseUrl: trimmedBase || undefined,
        model: model.trim(),
        preferredStoryTopic: topic.trim() || undefined,
        includeSpacedRepetition: spaced,
        quickTranslate: quick,
      });
      setApiKey('');
      onDone();
    } catch (error) {
      setStatus({ ok: false, message: errorMessage(error, 'Could not save settings.') });
    } finally {
      setBusy(null);
    }
  };

  const clearEverything = async () => {
    setClearing(true);
    try {
      await clearAllData();
      setConfirmClear(false);
      setStatus({ ok: true, message: 'All vocabulary and study packs were deleted.' });
    } catch (error) {
      setStatus({ ok: false, message: errorMessage(error, 'Could not delete data.') });
    } finally {
      setClearing(false);
    }
  };

  const canSave = (apiKey.trim() || hasStoredKey) && model.trim() && !baseUrlError;
  const showBaseUrl = provider === 'openai_compatible' || trimmedBase.length > 0;
  const normalizedModel = model.trim().replace(/^models\//, '');
  const listedModel = models?.some((entry) => entry.id === normalizedModel) ?? false;

  return (
    <div className="space-y-4 p-4">
      {onboarding ? (
        <div>
          <h1 className="text-lg font-semibold">Welcome to Daily Context Vocab</h1>
          <p className="mt-1 text-sm text-slate-600">
            Select text on any page and press <kbd className="rounded bg-slate-200 px-1">Alt+S</kbd>{' '}
            to save it. Add an API key to turn each day's items into a story and quiz. Your key and
            data stay in this browser.
          </p>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold">Settings</h1>
          <button type="button" className={btn.ghost} onClick={onDone}>
            ← Back
          </button>
        </div>
      )}

      <label className="block space-y-1">
        <span className="text-sm font-medium">Provider</span>
        <select
          className={inputClass}
          value={provider}
          disabled={busy !== null}
          onChange={(e) => changeProvider(e.target.value as ProviderId)}
        >
          {PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-sm font-medium">API key</span>
        <input
          className={inputClass}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          disabled={busy !== null}
          placeholder={hasStoredKey ? `Saved: ${maskApiKey(settings.apiKey)}` : 'Paste your API key'}
          onChange={(e) => setApiKey(e.target.value)}
        />
        {hasStoredKey && (
          <span className="block text-xs text-slate-500">Leave blank to keep the saved key.</span>
        )}
      </label>

      {showBaseUrl && (
        <label className="block space-y-1">
          <span className="text-sm font-medium">Base URL</span>
          <input
            className={inputClass}
            type="url"
            value={baseUrl}
            disabled={busy !== null}
            placeholder="https://api.openai.com/v1"
            onChange={(e) => setBaseUrl(e.target.value)}
          />
          {baseUrlError && <span className="block text-xs text-red-600">{baseUrlError}</span>}
        </label>
      )}

      <div className="space-y-2">
        {provider === 'gemini' && (
          <>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Available Gemini models</span>
              <select
                className={inputClass}
                value={listedModel ? normalizedModel : ''}
                disabled={loadingModels || !models?.length || busy !== null}
                onChange={(e) => {
                  if (e.target.value) setModel(e.target.value);
                  setStatus(null);
                }}
              >
                <option value="">{loadingModels ? 'Loading models...' : 'Choose a model'}</option>
                {models?.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label} ({entry.id})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={btn.secondary}
              disabled={loadingModels || busy !== null || !(apiKey.trim() || hasStoredKey) || !!baseUrlError}
              onClick={() => setModelRefresh((value) => value + 1)}
            >
              {loadingModels ? 'Loading models...' : 'Refresh models'}
            </button>
            <button
              type="button"
              className={btn.secondary}
              disabled={busy !== null || !(apiKey.trim() || hasStoredKey) || !!baseUrlError}
              onClick={() => void findModel()}
            >
              {busy === 'find' ? 'Testing available models...' : 'Find working model'}
            </button>
            <p className="text-xs text-slate-500">
              Tests up to 3 listed Flash text models with a small generation request. Uses API quota; allow up to 75 seconds.
            </p>
            {modelListError && <p className="text-xs text-red-600" role="status">{modelListError}</p>}
            {models?.length === 0 && (
              <p className="text-xs text-amber-700" role="status">
                Gemini returned no models supporting generateContent. You can still enter a model name below.
              </p>
            )}
            {models !== null && models.length > 0 && normalizedModel && !listedModel && (
              <p className="text-xs text-amber-700" role="status">
                The current model is not in the returned list. Choose another model or test the name below.
              </p>
            )}
            <p className="text-xs text-slate-500">
              Loaded from Gemini using your API key. Refresh to find new models. Availability and quota may vary.
            </p>
          </>
        )}
        <label className="block space-y-1">
          <span className="text-sm font-medium">
            {provider === 'gemini' ? 'Model name (editable)' : 'Model'}
          </span>
          <input
            className={inputClass}
            value={model}
            disabled={busy !== null}
            onChange={(e) => {
              setModel(e.target.value);
              setStatus(null);
            }}
            spellCheck={false}
          />
        </label>
        {provider === 'gemini' && (
          <p className="text-xs text-slate-500">
            Select a model above or enter its exact name. Save keeps your choice until you change it.
          </p>
        )}
      </div>

      <label className="block space-y-1">
        <span className="text-sm font-medium">Preferred story topic (optional)</span>
        <input
          className={inputClass}
          value={topic}
          placeholder="e.g. office life, travel, football"
          onChange={(e) => setTopic(e.target.value)}
        />
      </label>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={spaced} onChange={(e) => setSpaced(e.target.checked)} />
        Mix in up to 3 older "learning" items for review
      </label>

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={quick}
          onChange={(e) => setQuick(e.target.checked)}
        />
        <span>
          Translate instantly when saving (free, no key)
          <span className="block text-xs text-slate-500">
            Sends only the saved text to MyMemory and Free Dictionary API. The study pack later
            replaces it with a context-aware definition.
          </span>
        </span>
      </label>

      {status && (
        <p className={`text-sm ${status.ok ? 'text-green-700' : 'text-red-600'}`} role="status">
          {status.message}
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          className={btn.secondary}
          onClick={() => void test()}
          disabled={busy !== null || !model.trim() || !(apiKey.trim() || hasStoredKey) || !!baseUrlError}
        >
          {busy === 'test' ? 'Testing…' : 'Test Connection'}
        </button>
        <button
          type="button"
          className={btn.primary}
          onClick={() => void save()}
          disabled={busy !== null || !canSave}
        >
          {busy === 'save' ? 'Saving…' : onboarding ? 'Save and start' : 'Save'}
        </button>
        {onboarding && (
          <button type="button" className={btn.ghost} onClick={onDone}>
            Skip for now
          </button>
        )}
      </div>

      {!onboarding && (
        <section className="space-y-2 rounded-xl border border-red-200 p-3">
          <h2 className="text-sm font-semibold text-red-700">Danger zone</h2>
          <p className="text-xs text-slate-600">
            Deletes every saved item and study pack from this browser. Settings are kept.
          </p>
          <button type="button" className={btn.danger} onClick={() => setConfirmClear(true)}>
            Delete all data
          </button>
        </section>
      )}

      {confirmClear && (
        <ConfirmDialog
          title="Delete all data?"
          confirmLabel="Delete everything"
          danger
          busy={clearing}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => void clearEverything()}
          extra={
            <button
              type="button"
              className={btn.secondary}
              disabled={clearing}
              onClick={() => void exportFullBackup()}
            >
              Download Safety Backup First
            </button>
          }
        >
          This cannot be undone. Download a backup first if you might want this data later.
        </ConfirmDialog>
      )}
    </div>
  );
}
