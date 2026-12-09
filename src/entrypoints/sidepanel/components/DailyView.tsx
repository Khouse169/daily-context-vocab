import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { formatDateLabel, shiftDateKey, toDateKey } from '../../../core/dates';
import type { UserSettings } from '../../../core/types';
import {
  deleteDay,
  getItemsByDate,
  getItemsByIds,
  getPack,
  listDateSummaries,
} from '../../../services/db';
import { btn, inputClass, requestGeneratePack } from '../lib';
import { ClozeQuiz } from './ClozeQuiz';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextualStory } from './ContextualStory';
import { VocabCard } from './VocabCard';

interface Props {
  settings: UserSettings;
  onOpenSettings: () => void;
}

export function DailyView({ settings, onOpenSettings }: Props) {
  const today = toDateKey();
  const [dateKey, setDateKey] = useState(today);
  const [hideVietnamese, setHideVietnamese] = useState(false);
  const [hideAll, setHideAll] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDeleteDay, setConfirmDeleteDay] = useState(false);

  const items = useLiveQuery(() => getItemsByDate(dateKey), [dateKey]);
  const pack = useLiveQuery(() => getPack(dateKey), [dateKey]);
  const summaries = useLiveQuery(listDateSummaries, [], []);
  // The pack may include spaced-repetition items from earlier days.
  const packItems = useLiveQuery(
    () => (pack ? getItemsByIds(pack.itemIds) : Promise.resolve([])),
    [pack],
    [],
  );
  const itemsById = useMemo(
    () => new Map([...(items ?? []), ...packItems].map((item) => [item.id, item])),
    [items, packItems],
  );

  const uncovered = pack ? (items ?? []).filter((i) => !pack.itemIds.includes(i.id)).length : 0;

  const go = (next: string) => {
    if (!next || next > today) return;
    setDateKey(next);
    setMessage(null);
  };

  const generate = async (force: boolean) => {
    setGenerating(true);
    setMessage(null);
    const result = await requestGeneratePack(dateKey, force);
    setGenerating(false);
    if (!result.ok) setMessage({ ok: false, text: result.error });
    else if (result.fromCache) setMessage({ ok: true, text: 'This study pack is already up to date.' });
  };

  const loading = items === undefined || pack === undefined;

  return (
    <div className="space-y-3 p-3">
      <nav className="flex items-center gap-1">
        <button type="button" className={btn.ghost} onClick={() => go(shiftDateKey(dateKey, -1))}>
          ←
        </button>
        <span className="flex-1 text-center text-sm font-semibold">{formatDateLabel(dateKey, today)}</span>
        <button
          type="button"
          className={btn.ghost}
          disabled={dateKey >= today}
          onClick={() => go(shiftDateKey(dateKey, 1))}
        >
          →
        </button>
      </nav>

      <div className="flex gap-2">
        <input
          type="date"
          className={inputClass}
          value={dateKey}
          max={today}
          onChange={(e) => go(e.target.value)}
          aria-label="Pick a date"
        />
        {summaries.length > 0 && (
          <select
            className={inputClass}
            value={summaries.some((s) => s.dateKey === dateKey) ? dateKey : ''}
            onChange={(e) => go(e.target.value)}
            aria-label="Days with items"
          >
            <option value="">Days with items…</option>
            {summaries.map((s) => (
              <option key={s.dateKey} value={s.dateKey}>
                {formatDateLabel(s.dateKey, today)} ({s.count})
              </option>
            ))}
          </select>
        )}
      </div>

      {dateKey !== today && (
        <button type="button" className={btn.ghost} onClick={() => go(today)}>
          Jump to Today
        </button>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
          Nothing saved {dateKey === today ? 'today' : 'on this day'}. Select text on a page and press{' '}
          <kbd className="rounded bg-slate-200 px-1">Alt+S</kbd>.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {settings.apiKey ? (
              <button
                type="button"
                className={btn.primary}
                disabled={generating}
                onClick={() => void generate(!!pack && uncovered === 0)}
              >
                {generating
                  ? 'Generating…'
                  : !pack
                    ? 'Generate Study Pack'
                    : uncovered > 0
                      ? `Update pack (+${uncovered})`
                      : 'Regenerate'}
              </button>
            ) : (
              <button type="button" className={btn.secondary} onClick={onOpenSettings}>
                Add API key to generate
              </button>
            )}
            <label className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={hideVietnamese}
                onChange={(e) => setHideVietnamese(e.target.checked)}
              />
              Hide Vietnamese
            </label>
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={hideAll} onChange={(e) => setHideAll(e.target.checked)} />
              Hide All Definitions
            </label>
          </div>

          {message && (
            <p className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`} role="status">
              {message.text}
            </p>
          )}

          {pack && (
            <>
              <ContextualStory story={pack.content.contextualStory} itemsById={itemsById} />
              <ClozeQuiz key={pack.generatedAt} exercises={pack.content.clozeExercises} />
              <p className="text-[11px] text-slate-400">
                {pack.modelUsed} · {new Date(pack.generatedAt).toLocaleString()}
              </p>
            </>
          )}

          <section className="space-y-2">
            <h2 className="text-sm font-semibold">
              {items.length} item{items.length === 1 ? '' : 's'}
            </h2>
            {items.map((item) => (
              <VocabCard key={item.id} item={item} hideVietnamese={hideVietnamese} hideAll={hideAll} />
            ))}
          </section>

          <button type="button" className={btn.ghost} onClick={() => setConfirmDeleteDay(true)}>
            Delete this day
          </button>
        </>
      )}

      {confirmDeleteDay && (
        <ConfirmDialog
          title="Delete this day?"
          confirmLabel="Delete day"
          danger
          onCancel={() => setConfirmDeleteDay(false)}
          onConfirm={() => void deleteDay(dateKey).then(() => setConfirmDeleteDay(false))}
        >
          All {items?.length ?? 0} items and the study pack for {formatDateLabel(dateKey, today)} will
          be removed. This cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}
