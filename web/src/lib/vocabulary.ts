import {
  KnownVocabularySchema,
  VocabularyImportResultSchema,
  type AnkiVocabularySource,
} from "@podsub/schemas";

export const VOCABULARY_REFRESH_MS = 2 * 60_000;

export type VocabularySnapshot = {
  words: ReadonlySet<string>;
  unknownWords: ReadonlySet<string>;
  hasImportedWords: boolean;
};

const listeners = new Set<() => void>();
let vocabulary: VocabularySnapshot | null = null;
let pending: AbortController | undefined;
let lastRefresh = -Infinity;
let wordWrites: Promise<void> = Promise.resolve();

export function subscribeToVocabulary(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getVocabulary() {
  return vocabulary;
}

export async function refreshVocabulary() {
  if (pending || Date.now() - lastRefresh < VOCABULARY_REFRESH_MS) return;

  const startedAt = Date.now();
  const request = new AbortController();
  pending = request;
  try {
    const response = await fetch("/api/vocabulary/known-words", { signal: request.signal });
    if (!response.ok) return;
    const { words, unknownWords, hasImportedWords } = KnownVocabularySchema.parse(
      await response.json(),
    );
    if (request.signal.aborted) return;
    lastRefresh = startedAt;
    const previous = vocabulary;
    if (
      previous?.hasImportedWords === hasImportedWords &&
      previous.words.size === words.length &&
      words.every((word) => previous.words.has(word)) &&
      previous.unknownWords.size === unknownWords.length &&
      unknownWords.every((word) => previous.unknownWords.has(word))
    )
      return;
    vocabulary = { words: new Set(words), unknownWords: new Set(unknownWords), hasImportedWords };
    for (const listener of listeners) listener();
  } catch {
    // Keep the last successful snapshot until the server is reachable again.
  } finally {
    if (pending === request) pending = undefined;
  }
}

function reloadVocabulary() {
  pending?.abort();
  pending = undefined;
  lastRefresh = -Infinity;
  if (listeners.size > 0) void refreshVocabulary();
}

export async function importVocabulary(source: AnkiVocabularySource) {
  const response = await fetch("/api/vocabulary/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(source),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      typeof body?.error === "string" ? body.error : "Couldn’t import Anki vocabulary.",
    );
  }
  const { count } = VocabularyImportResultSchema.parse(await response.json());
  reloadVocabulary();
  return count;
}

export function markVocabularyWord(word: string, known: boolean) {
  // Preserve shortcut order even when multiple saves are made in quick succession.
  const write = wordWrites.then(async () => {
    const response = await fetch("/api/vocabulary/word", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ word, known }),
    });
    if (!response.ok) throw new Error("Couldn’t save vocabulary word.");
    reloadVocabulary();
  });
  wordWrites = write.catch(() => {});
  return write;
}
