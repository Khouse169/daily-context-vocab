import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// See https://wxt.dev/api/config.html
export default defineConfig({
  outDir: process.env.DCV_BUILD_ROOT || '.output',
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Daily Context Vocab',
    description:
      'Save English words, phrases and sentences with Alt+S, get instant Vietnamese translations, then turn them into daily AI study packs. Your vocabulary is stored on your device.',
    // Minimal permissions. `commands` is declared through the `commands` manifest key
    // (it is not a permission string). `scripting` + `activeTab` let us inject the capture
    // script only into the tab where the user pressed the shortcut, instead of running a
    // content script on every site (<all_urls>).
    permissions: [
      'storage', 'sidePanel', 'activeTab', 'scripting',
      ...(process.env.WXT_LOCAL_RELOAD === 'true' ? ['alarms'] : []),
    ],
    // Free, keyless translation used right after capture (can be turned off in Settings).
    // Only the saved word/phrase is sent, never the page URL or sentence.
    host_permissions: [
      'https://generativelanguage.googleapis.com/*',
      'https://api.mymemory.translated.net/*',
      'https://api.dictionaryapi.dev/*',
    ],
    action: {
      default_title: 'Open Daily Context Vocab',
    },
    commands: {
      'capture-vocab': {
        suggested_key: { default: 'Alt+S', mac: 'Alt+S' },
        description: 'Save the selected text (or open the quick input bar)',
      },
    },
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'none'; base-uri 'none';",
    },
  },
  vite: () => ({
    plugins: [tailwindcss()],
    build: { sourcemap: false },
  }),
});
