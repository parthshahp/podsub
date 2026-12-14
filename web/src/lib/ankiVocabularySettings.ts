import { AnkiVocabularySourceSchema, type AnkiVocabularySource } from "@podsub/schemas";

const STORAGE_KEY = "ankiVocabularySource.v1";
const UNDERLINES_KEY = "vocabularyUnderlines.v1";
const changes = new EventTarget();

export function loadAnkiVocabularySource(): AnkiVocabularySource | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? AnkiVocabularySourceSchema.parse(JSON.parse(saved)) : null;
  } catch {
    return null;
  }
}

export function saveAnkiVocabularySource(source: AnkiVocabularySource) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(source));
  } catch {
    // Remembering the form choices is optional; the imported words are already saved.
  }
}

export function getVocabularyUnderlines() {
  try {
    return localStorage.getItem(UNDERLINES_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setVocabularyUnderlines(enabled: boolean) {
  try {
    localStorage.setItem(UNDERLINES_KEY, enabled ? "on" : "off");
  } catch {
    return false;
  }
  changes.dispatchEvent(new Event("change"));
  return true;
}

export function subscribeToVocabularyUnderlines(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === UNDERLINES_KEY || event.key === null) listener();
  };
  changes.addEventListener("change", listener);
  window.addEventListener("storage", onStorage);
  return () => {
    changes.removeEventListener("change", listener);
    window.removeEventListener("storage", onStorage);
  };
}
