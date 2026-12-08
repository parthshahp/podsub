import { loadDictionary, resolveSegment, type WordMatch } from "./dictionary";

export type DictionaryLookup = { word: string; lineText: string; start: number };
export type DictionaryRequest = { id: number } & DictionaryLookup;
export type DictionaryResponse =
  | { id: number; match: WordMatch | null }
  | { id: number; error: true };

self.onmessage = async ({ data }: MessageEvent<DictionaryRequest>) => {
  try {
    const dictionary = await loadDictionary(data.word);
    const match = resolveSegment(dictionary, data.lineText, data.start, data.word);
    self.postMessage({ id: data.id, match } satisfies DictionaryResponse);
  } catch {
    self.postMessage({ id: data.id, error: true } satisfies DictionaryResponse);
  }
};
