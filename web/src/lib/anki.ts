// AnkiConnect client via the same-origin proxy (POST /api/anki).
// The browser never talks to Anki directly, so no CORS is involved; the
// server forwards to its configured ANKI_CONNECT_URL.

const VERSION = 6;
const collectionChanges = new EventTarget();
let pendingSync: Promise<null> | undefined;

/** Note payload for the addNotes action. */
export type AnkiNote = {
  deckName: string;
  modelName: string;
  /** Only mapped fields are included. */
  fields: Record<string, string>;
  /** Media files carried inline (base64). */
  audio?: Array<{ data: string; filename: string }>;
  /** Inline images; reference via `<img src=filename>`. */
  picture?: Array<{ data: string; filename: string }>;
  options?: { allowDuplicate?: boolean };
};

export async function invoke<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/anki", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, version: VERSION, params }),
    });
  } catch {
    throw new Error("Could not reach the Anki proxy. Is the podsub server running?");
  }
  if (res.status === 502) {
    throw new Error(
      "Could not reach AnkiConnect. Is Anki running with the AnkiConnect add-on installed?",
    );
  }
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    const message =
      detail && typeof detail.error === "string" ? detail.error : `HTTP ${res.status}`;
    throw new Error(`Anki request failed: ${message}`);
  }

  const body = (await res.json()) as { result: T; error: string | null };
  if (body.error) throw new Error(body.error);
  return body.result;
}

export const getVersion = () => invoke<number>("version");

export const getDeckNames = () => invoke<string[]>("deckNames");

export const getModelNames = () => invoke<string[]>("modelNames");

export const getModelFieldNames = (modelName: string) =>
  invoke<string[]>("modelFieldNames", { modelName });

/** Count cards created since Anki's day rollover, across all decks. */
export async function getCardsAddedToday(): Promise<number> {
  const cards = await invoke<number[]>("findCards", { query: "added:1" });
  return cards.length;
}

export function subscribeToCollectionChanges(listener: () => void): () => void {
  collectionChanges.addEventListener("change", listener);
  return () => collectionChanges.removeEventListener("change", listener);
}

export function subscribeToAnkiSync(listener: () => void): () => void {
  collectionChanges.addEventListener("sync", listener);
  return () => collectionChanges.removeEventListener("sync", listener);
}

/** Returns one note id per input, or null for notes that failed to add. */
export async function addNotes(notes: AnkiNote[]): Promise<Array<number | null>> {
  const results = await invoke<Array<number | null>>("addNotes", { notes });
  if (results.some((id) => id !== null)) collectionChanges.dispatchEvent(new Event("change"));
  return results;
}

/** Sync the local collection with AnkiWeb. Resolves null on success. */
export function syncAnkiWeb(): Promise<null> {
  return (pendingSync ??= invoke<null>("sync")
    .then((result) => {
      collectionChanges.dispatchEvent(new Event("change"));
      collectionChanges.dispatchEvent(new Event("sync"));
      return result;
    })
    .finally(() => {
      pendingSync = undefined;
    }));
}
