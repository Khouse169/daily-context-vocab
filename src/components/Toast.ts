// Plain DOM (no React) so the script injected into web pages stays small.
// Everything lives in a closed Shadow DOM: page CSS can't leak in, our CSS can't leak out.
// Only textContent is used, never innerHTML.

import { LIMITS } from '../core/constants';

export type ToastTone = 'success' | 'info' | 'error';

const HOST_ID = 'dcv-toast-host';

const TONE_COLORS: Record<ToastTone, string> = {
  success: '#15803d',
  info: '#1d4ed8',
  error: '#b91c1c',
};

const STYLE = `
  :host { all: initial; }
  .toast {
    position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;
    max-width: 320px; padding: 10px 14px; border-radius: 10px;
    font: 500 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
    color: #fff; box-shadow: 0 8px 24px rgba(0,0,0,.25);
    opacity: 0; transform: translateY(8px);
    transition: opacity .15s ease, transform .15s ease;
    pointer-events: none;
  }
  .toast.show { opacity: 1; transform: translateY(0); }
  .detail { display: block; margin-top: 2px; font-weight: 400; opacity: .85; font-size: 12px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

/** Shows a non-blocking toast in the bottom-right corner for 1.5s. */
export function showToast(message: string, tone: ToastTone = 'success', detail?: string): void {
  document.getElementById(HOST_ID)?.remove();

  const host = document.createElement('div');
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = STYLE;

  const box = document.createElement('div');
  box.className = 'toast';
  box.setAttribute('role', 'status');
  box.style.background = TONE_COLORS[tone];
  box.textContent = message;
  if (detail) {
    const small = document.createElement('span');
    small.className = 'detail';
    small.textContent = detail;
    box.append(small);
  }

  root.append(style, box);
  (document.body ?? document.documentElement).append(host);
  requestAnimationFrame(() => box.classList.add('show'));

  setTimeout(() => {
    box.classList.remove('show');
    setTimeout(() => host.remove(), 200);
  }, LIMITS.toastDurationMs);
}
