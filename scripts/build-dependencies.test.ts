import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Exercise the exact dependency WXT resolves, including its CommonJS entry point.
const fromWxt = createRequire(import.meta.resolve('wxt'));
const linkedomRoot = dirname(fromWxt.resolve('linkedom/package.json'));
const esm = await import(pathToFileURL(join(linkedomRoot, 'esm/index.js')).href) as typeof import('linkedom');
const cjs = fromWxt('linkedom') as typeof import('linkedom');
const sidepanel = readFileSync(new URL('../src/entrypoints/sidepanel/index.html', import.meta.url), 'utf8');

describe.each([
  ['ESM', esm.parseHTML],
  ['CommonJS', cjs.parseHTML],
] as const)('WXT HTML parser compatibility (%s)', (_mode, parseHTML) => {
  it('reads the actual side panel entry point and its metadata', () => {
    const { document } = parseHTML(sidepanel);
    expect(document.title).toBe('Daily Context Vocab');
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('meta[charset]')?.getAttribute('charset')).toBe('UTF-8');
    expect(document.querySelector('script[type=module]')?.getAttribute('src')).toBe('./main.tsx');
    expect(document.getElementById('root')).not.toBeNull();
  });

  it('preserves scripts, escaped text and attributes during WXT-style HTML rewriting', () => {
    const { document } = parseHTML(sidepanel);
    const moduleScript = document.querySelector('script[type=module]')!;
    moduleScript.setAttribute('src', 'http://localhost:3000/main.tsx');
    const inline = document.createElement('script');
    inline.textContent = 'window.ready = 1 < 2 && true;';
    document.head.appendChild(inline);
    const root = document.getElementById('root')!;
    root.innerHTML = '<p data-label="A &amp; B">Tiếng Anh &amp; Việt &lt;3</p>';
    const restored = parseHTML(document.toString()).document;
    expect(restored.querySelector('script[type=module]')?.getAttribute('src')).toBe('http://localhost:3000/main.tsx');
    expect(restored.head.querySelector('script')?.textContent).toBe(inline.textContent);
    expect(restored.querySelector('p')?.getAttribute('data-label')).toBe('A & B');
    expect(restored.querySelector('p')?.textContent).toBe('Tiếng Anh & Việt <3');
  });
});
