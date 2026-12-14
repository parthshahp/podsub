import { KnownVocabularySchema } from "@podsub/schemas";
import { subscribeToAnkiSync } from "./anki";
import {
  loadAnkiVocabularySource,
  subscribeToAnkiVocabularySource,
} from "./ankiVocabularySettings";

export const VOCABULARY_REFRESH_MS = 2 * 60_000;

const listeners = new Set<() => void>();
let source = loadAnkiVocabularySource();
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
  if (!source || pending || Date.now() < expiresAt) return;

  const startedAt = Date.now();
  const request = new AbortController();
  pending = request;
  try {
    const response = await fetch("/api/vocabulary/known-words", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(source),
      signal: request.signal,
    });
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

function invalidate() {
  pending?.abort();
  pending = undefined;
  expiresAt = 0;
}

const unsubscribeSync = subscribeToAnkiSync(() => {
  invalidate();
  if (listeners.size > 0) void refreshVocabulary();
});
const unsubscribeSettings = subscribeToAnkiVocabularySource(() => {
  const next = loadAnkiVocabularySource();
  if (JSON.stringify(source) === JSON.stringify(next)) return;

  source = next;
  invalidate();
  updateWords(null);
  if (listeners.size > 0) void refreshVocabulary();
});
import.meta.hot?.dispose(() => {
  unsubscribeSync();
  unsubscribeSettings();
});
