import type { AnkiVocabularySource } from "@podsub/schemas";
import { readReviewedWords } from "./anki-source.js";

const CACHE_MS = 60_000;
const MAX_CACHED_SOURCES = 16;
const MAX_CONCURRENT_LOADS = 4;

export function createVocabulary(loadWords: (source: AnkiVocabularySource) => Promise<string[]>) {
  const cache = new Map<string, { result: Promise<string[]>; expiresAt: number }>();
  let loading = 0;

  return {
    async getWords(source: AnkiVocabularySource) {
      const key = JSON.stringify([
        source.deck,
        source.noteType,
        source.field,
        source.sentenceField,
      ]);
      const cached = cache.get(key);
      if (cached && Date.now() < cached.expiresAt) {
        cache.delete(key);
        cache.set(key, cached);
        return cached.result;
      }

      if (loading >= MAX_CONCURRENT_LOADS) throw new Error("Too many Anki vocabulary requests");
      loading++;
      const entry = { result: loadWords(source), expiresAt: Infinity };
      cache.delete(key);
      cache.set(key, entry);
      for (const [oldest, value] of cache) {
        if (cache.size <= MAX_CACHED_SOURCES) break;
        if (value.expiresAt !== Infinity) cache.delete(oldest);
      }
      try {
        const words = await entry.result;
        entry.expiresAt = Date.now() + CACHE_MS;
        return words;
      } catch (error) {
        if (cache.get(key) === entry) cache.delete(key);
        throw error;
      } finally {
        loading--;
      }
    },
    invalidate() {
      cache.clear();
    },
  };
}

export const vocabulary = createVocabulary(readReviewedWords);
