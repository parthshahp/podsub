/**
 * Dictionary lookup over CC-CEDICT buckets:
 * exact match → greedy longest-prefix → single character.
 */

import { DICTIONARY_DIRECTORY, dictionaryBucket } from "./dictionaryBuckets";

export type DictEntry = {
  traditional: string;
  pinyin: string;
  definitions: string[];
};

export type WordMatch = {
  word: string;
  entries: DictEntry[];
};

export type DictData = {
  entries: [traditional: string, pinyin: string, defs: string][];
  simp: Record<string, number[]>;
  trad: Record<string, number[]>;
};

export const isHanText = (text: string): boolean => /\p{Script=Han}/u.test(text);

export class Dictionary {
  private data: DictData;
  private cache = new Map<string, WordMatch | null>();
  private readonly maxWordLength: number;

  constructor(data: DictData) {
    this.data = data;
    let max = 1;
    for (const index of [data.simp, data.trad]) {
      for (const headword of Object.keys(index)) max = Math.max(max, [...headword].length);
    }
    this.maxWordLength = max;
  }

  /** Exact lookup by simplified or traditional headword. */
  lookupExact(word: string): WordMatch | null {
    if (this.cache.has(word)) return this.cache.get(word)!;
    let match: WordMatch | null = null;
    const indices = this.data.simp[word] ?? this.data.trad[word];
    if (indices?.length) {
      match = { word, entries: indices.map((i) => this.entryAt(i)) };
    }
    this.cache.set(word, match);
    return match;
  }

  /** Greedy longest match starting at `start`, longest substring first. */
  longestMatch(text: string, start: number): WordMatch | null {
    const chars = Array.from(text.slice(start));
    const limit = Math.min(chars.length, this.maxWordLength);
    for (let length = limit; length >= 1; length--) {
      const candidate = chars.slice(0, length).join("");
      const match = this.lookupExact(candidate);
      if (match) return match;
    }
    return null;
  }

  private entryAt(index: number): DictEntry {
    // `index` comes from `simp`/`trad`, which only ever hold indices into `entries`.
    const [traditional, pinyin, defs] = this.data.entries[index]!;
    return { traditional, pinyin, definitions: defs.split("/") };
  }
}

const buckets = new Map<number, Promise<Dictionary>>();
const MAX_CACHED_BUCKETS = 32;

/** Fetch only the bucket containing the tapped word and its fallback prefixes. */
export function loadDictionary(word: string): Promise<Dictionary> {
  const bucket = dictionaryBucket(word);
  const cached = buckets.get(bucket);
  if (cached) {
    buckets.delete(bucket);
    buckets.set(bucket, cached);
    return cached;
  }

  const request = fetch(`/${DICTIONARY_DIRECTORY}/${bucket}.json`)
    .then((res) => {
      if (!res.ok) throw new Error(`Failed to load dictionary: ${res.status}`);
      return res.json() as Promise<DictData>;
    })
    .then((data) => new Dictionary(data))
    .catch((error: unknown) => {
      if (buckets.get(bucket) === request) buckets.delete(bucket);
      throw error;
    });
  buckets.set(bucket, request);
  if (buckets.size > MAX_CACHED_BUCKETS) {
    const oldest = buckets.keys().next();
    if (!oldest.done) buckets.delete(oldest.value);
  }
  return request;
}

/** Exact segment → longest-prefix backoff → single character. */
export function resolveSegment(
  dict: Dictionary,
  text: string,
  start: number,
  segment: string,
): WordMatch | null {
  // First character of `segment`; undefined only for an empty segment (never
  // produced by Intl.Segmenter), where the chain below has nothing left to try.
  const head = [...segment][0];
  return (
    dict.lookupExact(segment) ??
    dict.longestMatch(text, start) ??
    (head === undefined ? null : dict.lookupExact(head))
  );
}
