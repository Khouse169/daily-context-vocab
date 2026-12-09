import { useMemo, useState } from 'react';
import type { ContextualStoryContent, VocabItem } from '../../../core/types';
import { parseStoryMarkup } from '../../../services/textProcessor';
import { btn } from '../lib';

interface Props {
  story: ContextualStoryContent;
  itemsById: Map<string, VocabItem>;
}

/**
 * Renders the {{itemId::term}} markup as React text nodes only (never innerHTML),
 * so whatever the model returns cannot inject markup.
 */
export function ContextualStory({ story, itemsById }: Props) {
  const segments = useMemo(() => parseStoryMarkup(story.englishText), [story.englishText]);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [showVi, setShowVi] = useState(false);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <header className="flex items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">
          Story{story.topic ? `: ${story.topic}` : ''}
        </h2>
        {story.vietnameseTranslation && (
          <button type="button" className={btn.ghost} onClick={() => setShowVi((v) => !v)}>
            {showVi ? 'Hide VI' : 'Show VI'}
          </button>
        )}
      </header>

      <p className="mt-2 text-sm leading-relaxed">
        {segments.map((seg, index) => {
          if (seg.kind === 'text') return <span key={index}>{seg.text}</span>;
          const item = itemsById.get(seg.itemId);
          if (!item) return <span key={index}>{seg.term}</span>;
          const open = openIndex === index;
          return (
            <span key={index} className="relative inline">
              <button
                type="button"
                className="rounded bg-blue-50 px-0.5 font-semibold text-blue-700 underline decoration-dotted hover:bg-blue-100"
                aria-expanded={open}
                onClick={() => setOpenIndex(open ? null : index)}
              >
                {seg.term}
              </button>
              {open && (
                <span
                  role="tooltip"
                  className="absolute top-full left-0 z-20 mt-1 block w-56 rounded-lg border border-slate-200 bg-white p-2 text-xs font-normal text-slate-700 shadow-lg"
                >
                  <span className="block font-semibold text-slate-900">{item.text}</span>
                  {item.definitions.english && (
                    <span className="mt-1 block">{item.definitions.english}</span>
                  )}
                  {item.definitions.vietnamese && (
                    <span className="mt-1 block">🇻🇳 {item.definitions.vietnamese}</span>
                  )}
                </span>
              )}
            </span>
          );
        })}
      </p>

      {showVi && (
        <p className="mt-3 border-t border-slate-100 pt-2 text-sm leading-relaxed text-slate-600">
          {story.vietnameseTranslation}
        </p>
      )}
    </section>
  );
}
