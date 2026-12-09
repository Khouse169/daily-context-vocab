// Free, keyless lookups used right after capture. Only the item text is sent,
// never the source sentence or URL. Failures are silent: the study pack fills gaps later.

import { z } from 'zod';
import { LIMITS } from '../core/constants';
import type { VocabItem } from '../core/types';

export interface QuickDefinitions {
  english?: string;
  vietnamese?: string;
  partOfSpeech?: string;
  ipa?: string;
}

const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';
const DICTIONARY_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(LIMITS.quickTranslateTimeoutMs) });
  if (!response.ok) return null;
  return response.json();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const MyMemoryResponse = z.object({
  responseData: z.object({ translatedText: z.string() }),
  responseStatus: z.union([z.number(), z.string()]),
  quotaFinished: z.boolean().nullish(),
});

/** English -> Vietnamese via MyMemory. Returns undefined on any failure or quota warning. */
export async function translateToVietnamese(text: string): Promise<string | undefined> {
  if (new TextEncoder().encode(text).length > LIMITS.maxQuickTranslateBytes) return undefined;
  const url = `${MYMEMORY_URL}?${new URLSearchParams({ q: text, langpair: 'en|vi' })}`;
  const parsed = MyMemoryResponse.safeParse(await getJson(url));
  if (!parsed.success || Number(parsed.data.responseStatus) !== 200 || parsed.data.quotaFinished) {
    return undefined;
  }
  const translated = decodeEntities(parsed.data.responseData.translatedText).trim();
  // Quota/error notices come back as "translations" in upper case.
  if (!translated || /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID/i.test(translated)) return undefined;
  if (translated.toLowerCase() === text.toLowerCase()) return undefined;
  return translated.slice(0, 1_000);
}

const DictionaryResponse = z.array(
  z.object({
    phonetic: z.string().optional(),
    phonetics: z.array(z.object({ text: z.string().optional() })).optional(),
    meanings: z.array(
      z.object({
        partOfSpeech: z.string().optional(),
        definitions: z.array(z.object({ definition: z.string() })),
      }),
    ),
  }),
);

/** English definition, part of speech and IPA for single words via Free Dictionary API. */
export async function lookupEnglish(word: string): Promise<QuickDefinitions> {
  const parsed = DictionaryResponse.safeParse(await getJson(DICTIONARY_URL + encodeURIComponent(word)));
  if (!parsed.success) return {};
  const entry = parsed.data[0];
  const meaning = entry?.meanings.find((m) => m.definitions.length > 0);
  const ipa = entry?.phonetic || entry?.phonetics?.find((p) => p.text)?.text;
  return {
    english: meaning?.definitions[0]?.definition.slice(0, 1_000),
    partOfSpeech: meaning?.partOfSpeech?.slice(0, 100),
    ipa: ipa?.slice(0, 200),
  };
}

/** Runs both lookups in parallel; each one may fail independently. */
export async function quickDefine(item: Pick<VocabItem, 'text' | 'type'>): Promise<QuickDefinitions> {
  const [vietnamese, english] = await Promise.all([
    translateToVietnamese(item.text).catch(() => undefined),
    item.type === 'word' ? lookupEnglish(item.text).catch(() => ({})) : Promise.resolve({}),
  ]);
  return { ...english, vietnamese };
}
