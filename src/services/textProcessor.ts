import { CLOZE_BLANK, LIMITS } from '../core/constants';
import type { CapturePayload, ItemType, VocabItem } from '../core/types';

const EDGE_JUNK = /^[\s"'“”‘’«»()[\]{}<>,;:]+|[\s"'“”‘’«»()[\]{}<>,;:]+$/g;
const TERMINAL_PUNCTUATION = /[.!?…]["'”’)]*$/;

export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Trims whitespace, wrapping quotes/brackets and stray commas from a selection. */
export function cleanCapturedText(raw: string): string {
  let text = collapseWhitespace(raw).replace(EDGE_JUNK, '');
  // A single word selected together with its trailing period ("ubiquitous.") is still a word.
  if (!/\s/.test(text)) text = text.replace(/[.!?…]+$/, '');
  return text.slice(0, LIMITS.maxItemTextLength).trim();
}

/** Lowercase, trimmed key used for deduplication. */
export function normalizeText(text: string): string {
  return cleanCapturedText(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');
}

export function countTokens(text: string): number {
  const t = collapseWhitespace(text);
  return t ? t.split(' ').length : 0;
}

/**
 * word: 1 token; phrase: 2–6 tokens without terminal punctuation;
 * sentence: more than 6 tokens or ends with . ! ?
 */
export function classifyItem(text: string): ItemType {
  const tokens = countTokens(text);
  if (tokens <= 1) return 'word';
  if (tokens > 6 || TERMINAL_PUNCTUATION.test(text.trim())) return 'sentence';
  return 'phrase';
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + '…';
}

/** Cuts `text` to `max` chars while keeping `focus` visible. */
function truncateAround(text: string, focus: string, max: number): string {
  if (text.length <= max) return text;
  const at = text.toLowerCase().indexOf(focus.toLowerCase());
  if (at < 0 || focus.length >= max) return truncate(text, max);
  const room = max - focus.length - 2; // two ellipses
  let start = Math.max(0, at - Math.floor(room / 2));
  const end = Math.min(text.length, start + max - 2);
  start = Math.max(0, end - (max - 2));
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}

/**
 * Finds the sentence(s) in `paragraph` that contain the selection.
 * `selectionOffset` is the selection's start index inside `paragraph` (if known).
 */
export function extractSentence(
  paragraph: string,
  selectionText: string,
  selectionOffset?: number,
): string {
  const max = LIMITS.maxSentenceLength;
  const selection = collapseWhitespace(selectionText);
  if (!paragraph.trim()) return truncate(selection, max);

  let start = selectionOffset ?? -1;
  if (start < 0 || start > paragraph.length) start = paragraph.indexOf(selectionText);
  if (start < 0) start = paragraph.toLowerCase().indexOf(selection.toLowerCase());
  if (start < 0) return truncate(selection, max);
  const end = start + Math.max(selectionText.length, 1);

  let sentence = '';
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
    const parts: string[] = [];
    for (const seg of segmenter.segment(paragraph)) {
      const segEnd = seg.index + seg.segment.length;
      if (segEnd > start && seg.index < end) parts.push(seg.segment);
    }
    sentence = collapseWhitespace(parts.join(''));
  } else {
    // Fallback: split on terminal punctuation.
    const before = paragraph.slice(0, start);
    const sStart = Math.max(before.lastIndexOf('. '), before.lastIndexOf('! '), before.lastIndexOf('? '));
    const after = paragraph.slice(end).search(/[.!?](\s|$)/);
    sentence = collapseWhitespace(
      paragraph.slice(sStart < 0 ? 0 : sStart + 2, after < 0 ? undefined : end + after + 1),
    );
  }
  return truncateAround(sentence || selection, selection, max);
}

/** Strips query string and hash so session tokens are never stored. */
export function sanitizeUrl(raw: string): string {
  const stripped = raw.split('?')[0]?.split('#')[0] ?? '';
  try {
    const url = new URL(stripped);
    if (!['http:', 'https:', 'file:'].includes(url.protocol)) return '';
    return url.href.slice(0, 2_048);
  } catch {
    return '';
  }
}

export function isSafeHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export function createVocabItem(
  payload: CapturePayload,
  dateKey: string,
  now: number = Date.now(),
): VocabItem | null {
  const text = cleanCapturedText(payload.text);
  if (!text) return null;
  return {
    id: crypto.randomUUID(),
    dateKey,
    text,
    normalizedText: normalizeText(text),
    type: classifyItem(text),
    sourceContext: {
      sentence: truncate(collapseWhitespace(payload.sentence), LIMITS.maxSentenceLength),
      url: sanitizeUrl(payload.url),
      pageTitle: truncate(collapseWhitespace(payload.pageTitle), 300),
    },
    definitions: { source: 'pending' },
    status: 'new',
    reviewCount: 0,
    createdAt: now,
  };
}

// ---------- Story markup ({{itemId::term}}) ----------

export type StorySegment =
  | { kind: 'text'; text: string }
  | { kind: 'term'; itemId: string; term: string };

const STORY_TAG = /\{\{\s*([^{}:]+?)\s*::\s*([^{}]+?)\s*\}\}/g;

/** Splits story markup into plain text and term segments. Output is rendered as text nodes only. */
export function parseStoryMarkup(markup: string): StorySegment[] {
  const segments: StorySegment[] = [];
  let last = 0;
  for (const match of markup.matchAll(STORY_TAG)) {
    const index = match.index ?? 0;
    if (index > last) segments.push({ kind: 'text', text: markup.slice(last, index) });
    segments.push({ kind: 'term', itemId: match[1] ?? '', term: match[2] ?? '' });
    last = index + match[0].length;
  }
  if (last < markup.length) segments.push({ kind: 'text', text: markup.slice(last) });
  return segments;
}

/**
 * Rewrites the id inside every tag. `mapId` returns the new id, or null to drop
 * the tag and keep only the term as plain text.
 */
export function remapStoryIds(markup: string, mapId: (id: string) => string | null): string {
  return markup.replace(STORY_TAG, (_all, rawId: string, term: string) => {
    const next = mapId(rawId.trim());
    return next ? `{{${next}::${term}}}` : term;
  });
}

/** Removes all tags, keeping the terms (used for plain-text fields). */
export function stripStoryTags(markup: string): string {
  return remapStoryIds(markup, () => null);
}

// ---------- Cloze ----------

function normalizeAnswer(value: string): string {
  return value
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/^[\s"'.,!?;:]+|[\s"'.,!?;:]+$/g, '')
    .replace(/\s+/g, ' ');
}

/** Case-insensitive comparison that ignores surrounding punctuation and extra spaces. */
export function answersMatch(input: string, expected: string): boolean {
  const a = normalizeAnswer(input);
  return a.length > 0 && a === normalizeAnswer(expected);
}

/** Makes sure a cloze sentence has a blank; inserts one in place of the answer if needed. */
export function ensureClozeBlank(sentence: string, answer: string): string | null {
  if (/_{3,}/.test(sentence)) return sentence.replace(/_{3,}/, CLOZE_BLANK);
  const at = sentence.toLowerCase().indexOf(answer.toLowerCase());
  if (at < 0) return null;
  return sentence.slice(0, at) + CLOZE_BLANK + sentence.slice(at + answer.length);
}
