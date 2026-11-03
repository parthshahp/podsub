import { loadDictionary, resolveSegment, type WordMatch } from "./dictionary";

export type DictionaryLookup = { word: string; lineText: string; start: number };
export type DictionaryRequest =
  | { type: "warm" }
  | ({ type: "lookup"; id: number } & DictionaryLookup);
export type DictionaryResponse =
  | { id: number; match: WordMatch | null }
  | { id: number; error: true };

self.onmessage = async ({ data }: MessageEvent<DictionaryRequest>) => {
  try {
    const dictionary = await loadDictionary();
    if (data.type === "lookup") {
      const match = resolveSegment(dictionary, data.lineText, data.start, data.word);
      self.postMessage({ id: data.id, match } satisfies DictionaryResponse);
    }
  } catch {
    if (data.type === "lookup")
      self.postMessage({ id: data.id, error: true } satisfies DictionaryResponse);
  }
};
