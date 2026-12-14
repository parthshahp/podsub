import { KnownVocabularySchema } from "@podsub/schemas";
import { subscribeToAnkiSync } from "./anki";

export const VOCABULARY_REFRESH_MS = 2 * 60_000;

const listeners = new Set<() => void>();
let knownWords: ReadonlySet<string> | null = null;
let expiresAt = 0;
let pending: AbortController | undefined;

export function subscribeToVocabulary(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getKnownWords() {
  return knownWords;
}

function updateWords(words: string[] | null) {
  const previous = knownWords;
  if (words === null && previous === null) return;
  if (words && previous?.size === words.length && words.every((word) => previous.has(word))) return;
  knownWords = words === null ? null : new Set(words);
  for (const listener of listeners) listener();
}

export async function refreshVocabulary() {
  if (pending || Date.now() < expiresAt) return;

  const startedAt = Date.now();
  const request = new AbortController();
  pending = request;
  try {
    const response = await fetch("/api/vocabulary/known-words", { signal: request.signal });
    if (!response.ok) throw new Error("Vocabulary is unavailable");
    const { words } = KnownVocabularySchema.parse(await response.json());
    if (request.signal.aborted) return;
    expiresAt = startedAt + VOCABULARY_REFRESH_MS;
    updateWords(words);
  } catch {
    if (!request.signal.aborted) updateWords(null);
  } finally {
    if (pending === request) pending = undefined;
  }
}

const unsubscribe = subscribeToAnkiSync(() => {
  pending?.abort();
  pending = undefined;
  expiresAt = 0;
  if (listeners.size > 0) void refreshVocabulary();
});
import.meta.hot?.dispose(unsubscribe);
