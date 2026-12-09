import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { LIMITS } from '../core/constants';
import { CaptureResponseSchema } from '../core/schemas';
import type { CapturePayload, RuntimeMessage } from '../core/types';
import { openQuickInputBar } from '../components/QuickInputBar';
import { showToast, type ToastTone } from '../components/Toast';
import { extractSentence } from '../services/textProcessor';

const SENSITIVE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const BLOCK =
  'p, li, dd, dt, td, th, blockquote, figcaption, h1, h2, h3, h4, h5, h6, pre, article, section, div';

function elementOf(node: Node | null): Element | null {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

/** True if the selection or focus is inside a form field or editable region. */
function isInSensitiveField(selection: Selection | null): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLElement && (active.matches(SENSITIVE) || active.isContentEditable)) {
    return true;
  }
  for (const node of [selection?.anchorNode ?? null, selection?.focusNode ?? null]) {
    const el = elementOf(node);
    if (el && (el.closest(SENSITIVE) || (el instanceof HTMLElement && el.isContentEditable))) {
      return true;
    }
  }
  return false;
}

/** Text of the nearest block around the selection, plus the selection's offset inside it. */
function paragraphAround(range: Range): { text: string; offset: number } {
  const block = elementOf(range.startContainer)?.closest(BLOCK) ?? document.body;

  const before = document.createRange();
  before.selectNodeContents(block);
  before.setEnd(range.startContainer, range.startOffset);
  let offset = before.toString().length;

  const whole = document.createRange();
  whole.selectNodeContents(block);
  let text = whole.toString();

  // Big containers (e.g. <body>): keep only a window around the selection.
  if (text.length > LIMITS.maxParagraphScan) {
    const half = Math.floor(LIMITS.maxParagraphScan / 2);
    const start = Math.max(0, offset - half);
    text = text.slice(start, start + LIMITS.maxParagraphScan);
    offset -= start;
  }
  return { text, offset };
}

async function send(payload: CapturePayload): Promise<void> {
  const message: RuntimeMessage = { type: 'CAPTURE_VOCAB', payload };
  try {
    const parsed = CaptureResponseSchema.safeParse(await browser.runtime.sendMessage(message));
    if (!parsed.success) {
      showToast('Could not save', 'error');
      return;
    }
    const tone: ToastTone =
      parsed.data.status === 'error' ? 'error' : parsed.data.status === 'saved' ? 'success' : 'info';
    showToast(parsed.data.message, tone, payload.text);
  } catch {
    showToast('Extension was updated. Reload the page and try again.', 'error');
  }
}

function capture(): void {
  const selection = window.getSelection();

  // Never read text from form fields or editable areas.
  if (isInSensitiveField(selection)) {
    showToast('Text in form fields is not captured', 'info');
    return;
  }

  const text = selection?.toString().trim() ?? '';
  const page = { url: location.href, pageTitle: document.title };

  if (!text || !selection || selection.rangeCount === 0) {
    openQuickInputBar((typed) => void send({ text: typed, sentence: '', ...page }));
    return;
  }

  const { text: paragraph, offset } = paragraphAround(selection.getRangeAt(0));
  const raw = selection.toString();
  // Selection.toString() and Range.toString() can differ in whitespace; fall back to search.
  const exact = paragraph.slice(offset, offset + raw.length) === raw;
  const sentence = extractSentence(paragraph, text, exact ? offset : undefined);
  void send({ text, sentence, ...page });
}

/**
 * Not registered in the manifest. The background injects this file into the
 * active tab each time the shortcut is pressed (activeTab), and it captures once.
 */
export default defineContentScript({
  matches: [],
  registration: 'runtime',
  main() {
    capture();
  },
});
