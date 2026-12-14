import { AnkiVocabularySourceSchema, type AnkiVocabularySource } from "@podsub/schemas";

const STORAGE_KEY = "ankiVocabularySource.v1";
const changes = new EventTarget();

export function loadAnkiVocabularySource(): AnkiVocabularySource | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? AnkiVocabularySourceSchema.parse(JSON.parse(saved)) : null;
  } catch {
    return null;
  }
}

export function saveAnkiVocabularySource(source: AnkiVocabularySource | null) {
  try {
    if (source) localStorage.setItem(STORAGE_KEY, JSON.stringify(source));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    return false;
  }
  changes.dispatchEvent(new Event("change"));
  return true;
}

export function subscribeToAnkiVocabularySource(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener();
  };
  changes.addEventListener("change", listener);
  window.addEventListener("storage", onStorage);
  return () => {
    changes.removeEventListener("change", listener);
    window.removeEventListener("storage", onStorage);
  };
}
