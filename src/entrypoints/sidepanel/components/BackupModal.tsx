import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { formatDateLabel } from '../../../core/dates';
import type { BackupPayload, ImportMode } from '../../../core/types';
import {
  createSharedDeck,
  defaultImportMode,
  describeImportResult,
  downloadJson,
  exportFullBackup,
  importBackup,
  markBackupCompleted,
  parseBackupFile,
} from '../../../services/backupService';
import { listDateSummaries } from '../../../services/db';
import { btn, errorMessage } from '../lib';
import { ConfirmDialog } from './ConfirmDialog';

type Tab = 'export' | 'import';
type Status = { ok: boolean; text: string } | null;

const MODE_INFO: Record<ImportMode, { label: string; detail: string }> = {
  skip: { label: 'Skip existing', detail: 'Add only items you do not have yet.' },
  merge: { label: 'Merge', detail: 'Add new items and update yours where the file is newer.' },
  replace: { label: 'Replace all', detail: 'Delete everything here, then restore the file.' },
};

export function BackupModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('export');
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);

  // Export (shared deck)
  const summaries = useLiveQuery(listDateSummaries, [], []);
  const [selectedDays, setSelectedDays] = useState<Set<string>>(new Set());

  // Import
  const fileInput = useRef<HTMLInputElement>(null);
  const [payload, setPayload] = useState<BackupPayload | null>(null);
  const [fileName, setFileName] = useState('');
  const [mode, setMode] = useState<ImportMode>('merge');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [safetyDone, setSafetyDone] = useState(false);

  const run = async (task: () => Promise<string>, fallback: string) => {
    setBusy(true);
    setStatus(null);
    try {
      setStatus({ ok: true, text: await task() });
    } catch (error) {
      setStatus({ ok: false, text: errorMessage(error, fallback) });
    } finally {
      setBusy(false);
    }
  };

  const exportFull = () =>
    run(async () => {
      await exportFullBackup();
      return 'Full backup downloaded.';
    }, 'Could not export.');

  const exportDeck = () =>
    run(async () => {
      downloadJson(await createSharedDeck([...selectedDays]));
      return 'Shared deck downloaded (no progress included).';
    }, 'Could not export.');

  const toggleDay = (key: string) =>
    setSelectedDays((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const pickFile = async (file: File | undefined) => {
    setPayload(null);
    setStatus(null);
    setSafetyDone(false);
    if (!file) return;
    setFileName(file.name);
    try {
      const parsed = await parseBackupFile(file);
      setPayload(parsed);
      setMode(defaultImportMode(parsed));
    } catch (error) {
      setStatus({ ok: false, text: errorMessage(error, 'Could not read the file.') });
    }
  };

  const doImport = () => {
    if (!payload) return;
    void run(async () => {
      const result = await importBackup(payload, mode);
      // A full restore means local data now matches a known backup file.
      if (mode === 'replace' && payload.exportType === 'full_backup') await markBackupCompleted();
      setPayload(null);
      setConfirmReplace(false);
      if (fileInput.current) fileInput.current.value = '';
      return describeImportResult(result);
    }, 'Import failed. Nothing was changed.');
  };

  const safetyBackup = async () => {
    setBusy(true);
    try {
      await exportFullBackup();
      setSafetyDone(true);
    } catch (error) {
      setStatus({ ok: false, text: errorMessage(error, 'Could not export.') });
    } finally {
      setBusy(false);
    }
  };

  const tabClass = (t: Tab) =>
    `flex-1 border-b-2 py-1.5 text-sm font-medium ${
      tab === t ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500'
    }`;
  const allowedModes: ImportMode[] =
    payload?.exportType === 'shared_deck' ? ['skip'] : ['skip', 'merge', 'replace'];

  return (
    <div
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Backup and restore"
    >
      <div className="w-full max-w-md rounded-xl bg-white p-4 shadow-xl">
        <header className="flex items-center">
          <h2 className="flex-1 text-base font-semibold">Backup &amp; Restore</h2>
          <button type="button" className={btn.ghost} onClick={onClose} disabled={busy}>
            Close
          </button>
        </header>
        <div className="mt-2 flex">
          <button type="button" className={tabClass('export')} onClick={() => setTab('export')}>
            Export
          </button>
          <button type="button" className={tabClass('import')} onClick={() => setTab('import')}>
            Import
          </button>
        </div>

        {tab === 'export' ? (
          <div className="mt-3 space-y-4">
            <section className="space-y-1">
              <h3 className="text-sm font-semibold">Full backup</h3>
              <p className="text-xs text-slate-600">
                All items, progress and study packs. Your API key is never included.
              </p>
              <button type="button" className={btn.primary} disabled={busy} onClick={() => void exportFull()}>
                Download full backup
              </button>
            </section>
            <section className="space-y-1">
              <h3 className="text-sm font-semibold">Shared deck</h3>
              <p className="text-xs text-slate-600">
                Selected days with definitions, without your progress. Good for sharing.
              </p>
              {summaries.length === 0 ? (
                <p className="text-xs text-slate-400">No saved days yet.</p>
              ) : (
                <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-slate-200 p-2">
                  {summaries.map((s) => (
                    <li key={s.dateKey}>
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={selectedDays.has(s.dateKey)}
                          onChange={() => toggleDay(s.dateKey)}
                        />
                        {formatDateLabel(s.dateKey)} ({s.count})
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                className={btn.secondary}
                disabled={busy || selectedDays.size === 0}
                onClick={() => void exportDeck()}
              >
                Download deck ({selectedDays.size} day{selectedDays.size === 1 ? '' : 's'})
              </button>
            </section>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="block w-full text-sm"
              onChange={(e) => void pickFile(e.target.files?.[0])}
            />
            {payload && (
              <>
                <p className="text-xs text-slate-600">
                  {fileName}: {payload.exportType === 'full_backup' ? 'full backup' : 'shared deck'},{' '}
                  {payload.items.length} items
                  {payload.studyPacks?.length ? `, ${payload.studyPacks.length} study packs` : ''}.
                </p>
                <fieldset className="space-y-1">
                  {allowedModes.map((m) => (
                    <label key={m} className="flex items-start gap-2 text-sm">
                      <input
                        type="radio"
                        name="import-mode"
                        className="mt-1"
                        checked={mode === m}
                        onChange={() => setMode(m)}
                      />
                      <span>
                        <span className={`font-medium ${m === 'replace' ? 'text-red-700' : ''}`}>
                          {MODE_INFO[m].label}
                        </span>
                        <span className="block text-xs text-slate-500">{MODE_INFO[m].detail}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <button
                  type="button"
                  className={mode === 'replace' ? btn.danger : btn.primary}
                  disabled={busy}
                  onClick={() => (mode === 'replace' ? setConfirmReplace(true) : doImport())}
                >
                  {busy ? 'Importing…' : 'Import'}
                </button>
              </>
            )}
          </div>
        )}

        {status && (
          <p className={`mt-3 text-sm ${status.ok ? 'text-green-700' : 'text-red-600'}`} role="status">
            {status.text}
          </p>
        )}
      </div>

      {confirmReplace && (
        <ConfirmDialog
          title="Replace all data?"
          confirmLabel="Replace"
          danger
          busy={busy}
          onCancel={() => setConfirmReplace(false)}
          onConfirm={doImport}
          extra={
            <button
              type="button"
              className={btn.secondary}
              disabled={busy || safetyDone}
              onClick={() => void safetyBackup()}
            >
              {safetyDone ? 'Safety backup saved ✓' : 'Download Safety Backup First'}
            </button>
          }
        >
          Every item and study pack in this browser will be deleted and replaced with the file's
          contents. This cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}
