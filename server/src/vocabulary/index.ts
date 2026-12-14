import { readReviewedWords } from "./anki-source.js";

const CACHE_MS = 60_000;

export function createVocabulary(loadWords: () => Promise<string[] | null>) {
  let cached: { result: Promise<string[] | null>; expiresAt: number } | undefined;

  return {
    getWords() {
      if (cached && Date.now() < cached.expiresAt) return cached.result;

      const entry = { result: loadWords(), expiresAt: Infinity };
      cached = entry;
      void entry.result.then(
        () => {
          entry.expiresAt = Date.now() + CACHE_MS;
        },
        () => {
          if (cached === entry) cached = undefined;
        },
      );
      return entry.result;
    },
    invalidate() {
      cached = undefined;
    },
  };
}

export const vocabulary = createVocabulary(async () => {
  const deck = process.env.ANKI_VOCABULARY_DECK?.trim() ?? "";
  const noteType = process.env.ANKI_VOCABULARY_NOTE_TYPE?.trim() ?? "";
  const field = process.env.ANKI_VOCABULARY_FIELD?.trim() ?? "";
  const sentenceField = process.env.ANKI_VOCABULARY_SENTENCE_FIELD?.trim() || undefined;
  if (!deck && !noteType && !field && !sentenceField) return null;
  if (!deck || !noteType || !field) {
    throw new Error(
      "Set the Anki vocabulary deck, note type, and target field to enable underlines",
    );
  }
  return readReviewedWords({ deck, noteType, field, sentenceField });
});
