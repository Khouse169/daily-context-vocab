import { useEffect, useState } from 'react';
import type { VocabItem } from '../../../core/types';
import { applyQuickDefinitions, deleteItem, updateUserDefinitions } from '../../../services/db';
import { quickDefine } from '../../../services/quickTranslate';
import { isSafeHttpUrl } from '../../../services/textProcessor';
import { btn, errorMessage, inputClass } from '../lib';
import { ConfirmDialog } from './ConfirmDialog';

interface Props {
  item: VocabItem;
  hideVietnamese: boolean;
  hideAll: boolean;
}

const STATUS_STYLE: Record<VocabItem['status'], string> = {
  new: 'bg-slate-100 text-slate-700',
  learning: 'bg-amber-100 text-amber-800',
  mastered: 'bg-green-100 text-green-800',
};

export function VocabCard({ item, hideVietnamese, hideAll }: Props) {
  const [revealed, setRevealed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [english, setEnglish] = useState(item.definitions.english ?? '');
  const [vietnamese, setVietnamese] = useState(item.definitions.vietnamese ?? '');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translateFailed, setTranslateFailed] = useState(false);

  const translateNow = async () => {
    setTranslating(true);
    setTranslateFailed(false);
    try {
      const defs = await quickDefine(item);
      if (!defs.vietnamese && !defs.english) setTranslateFailed(true);
      else await applyQuickDefinitions(item.id, defs);
    } catch {
      setTranslateFailed(true);
    } finally {
      setTranslating(false);
    }
  };

  // Global toggles reset any per-card reveal.
  useEffect(() => setRevealed(false), [hideVietnamese, hideAll]);

  const startEdit = () => {
    setEnglish(item.definitions.english ?? '');
    setVietnamese(item.definitions.vietnamese ?? '');
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    try {
      await updateUserDefinitions(item.id, { english, vietnamese });
      setEditing(false);
    } catch (e) {
      setError(errorMessage(e, 'Could not save.'));
    }
  };

  const { definitions: d, sourceContext: src } = item;
  const pending = d.source === 'pending';
  const hidden = !revealed && (hideAll || hideVietnamese);

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <header className="flex items-start gap-2">
        <h3 className="flex-1 font-semibold break-words">{item.text}</h3>
        <span className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${STATUS_STYLE[item.status]}`}>
          {item.status}
        </span>
      </header>
      <p className="mt-0.5 text-xs text-slate-500">
        {item.type}
        {d.partOfSpeech ? ` · ${d.partOfSpeech}` : ''}
        {d.ipa ? ` · ${d.ipa}` : ''}
        {d.source === 'user_edited' ? ' · edited' : ''}
        {d.source === 'quick' ? ' · quick translation' : ''}
      </p>

      {editing ? (
        <div className="mt-2 space-y-2">
          <textarea
            className={inputClass}
            rows={2}
            value={english}
            placeholder="English definition"
            onChange={(e) => setEnglish(e.target.value)}
          />
          <textarea
            className={inputClass}
            rows={2}
            value={vietnamese}
            placeholder="Nghĩa tiếng Việt"
            onChange={(e) => setVietnamese(e.target.value)}
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={btn.primary} onClick={() => void save()}>
              Save
            </button>
            <button type="button" className={btn.secondary} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : pending ? (
        <div className="mt-2 flex items-center gap-2">
          <p className="flex-1 text-sm text-slate-500 italic">
            {translateFailed
              ? 'Quick translation unavailable. Generate the study pack instead.'
              : 'No definition yet.'}
          </p>
          <button
            type="button"
            className={btn.secondary}
            disabled={translating}
            onClick={() => void translateNow()}
          >
            {translating ? 'Translating…' : 'Translate now'}
          </button>
        </div>
      ) : (
        <div className="mt-2 space-y-1 text-sm">
          {!(hideAll && !revealed) && d.english && <p>{d.english}</p>}
          {!hidden && d.vietnamese && <p className="text-slate-700">🇻🇳 {d.vietnamese}</p>}
          {hidden && (
            <button type="button" className={btn.ghost} onClick={() => setRevealed(true)}>
              Show {hideAll ? 'definitions' : 'Vietnamese'}
            </button>
          )}
        </div>
      )}

      {src.sentence && (
        <blockquote className="mt-2 border-l-2 border-slate-200 pl-2 text-xs text-slate-600">
          {src.sentence}
        </blockquote>
      )}

      <footer className="mt-2 flex items-center gap-1">
        {src.url && isSafeHttpUrl(src.url) ? (
          <a
            className="flex-1 truncate text-xs text-blue-600 hover:underline"
            href={src.url}
            target="_blank"
            rel="noopener noreferrer"
            title={src.url}
          >
            {src.pageTitle || src.url}
          </a>
        ) : (
          <span className="flex-1 truncate text-xs text-slate-400">{src.pageTitle}</span>
        )}
        {!editing && (
          <button type="button" className={btn.ghost} onClick={startEdit}>
            Edit
          </button>
        )}
        <button type="button" className={btn.ghost} onClick={() => setConfirmDelete(true)}>
          Delete
        </button>
      </footer>

      {confirmDelete && (
        <ConfirmDialog
          title="Delete this item?"
          confirmLabel="Delete"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void deleteItem(item.id).then(() => setConfirmDelete(false))}
        >
          “{item.text}” will be removed. This cannot be undone.
        </ConfirmDialog>
      )}
    </article>
  );
}
