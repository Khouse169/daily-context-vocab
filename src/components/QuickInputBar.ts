// Minimal manual-entry bar shown when Alt+S is pressed with nothing selected.
// Closed Shadow DOM, plain DOM, textContent only.

const HOST_ID = 'dcv-quick-input-host';

const STYLE = `
  :host { all: initial; }
  form {
    position: fixed; left: 50%; top: 20px; transform: translateX(-50%);
    z-index: 2147483647; display: flex; gap: 8px; align-items: center;
    width: min(520px, calc(100vw - 32px)); padding: 10px; border-radius: 12px;
    background: #fff; color: #111827; box-shadow: 0 12px 32px rgba(0,0,0,.25);
    border: 1px solid #e5e7eb;
    font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  input {
    flex: 1; min-width: 0; padding: 8px 10px; border: 1px solid #d1d5db; border-radius: 8px;
    font: inherit; color: inherit; background: #fff; outline: none;
  }
  input:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37,99,235,.2); }
  button { padding: 8px 12px; border: 0; border-radius: 8px; font: 600 13px system-ui, sans-serif; cursor: pointer; }
  .save { background: #2563eb; color: #fff; }
  .close { background: #f3f4f6; color: #374151; }
`;

/** Opens the bar (or focuses it if already open). `onSubmit` receives the trimmed text. */
export function openQuickInputBar(onSubmit: (text: string) => void): void {
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    existing.focus();
    return;
  }

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.tabIndex = -1;
  const root = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = STYLE;

  const form = document.createElement('form');
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Type a word, phrase or sentence to save…';
  input.maxLength = 600;
  input.autocomplete = 'off';
  input.spellcheck = false;

  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'save';
  save.textContent = 'Save';

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close';
  close.textContent = 'Esc';
  close.title = 'Close';

  form.append(input, save, close);
  root.append(style, form);

  const remove = () => host.remove();

  // Keep keystrokes from reaching the page's own shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    form.addEventListener(type, (event) => {
      event.stopPropagation();
      if (type === 'keydown' && (event as KeyboardEvent).key === 'Escape') remove();
    });
  }
  close.addEventListener('click', remove);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    remove();
    onSubmit(text);
  });

  (document.body ?? document.documentElement).append(host);
  host.focus = () => input.focus();
  input.focus();
}
