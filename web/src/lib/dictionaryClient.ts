import type { WordMatch } from "./dictionary";
import type { DictionaryLookup, DictionaryRequest, DictionaryResponse } from "./dictionary.worker";

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<
  number,
  { resolve: (match: WordMatch | null) => void; reject: (error: Error) => void }
>();

function getWorker() {
  if (worker) return worker;

  const instance = new Worker(new URL("./dictionary.worker.ts", import.meta.url), {
    type: "module",
  });
  instance.onmessage = ({ data }: MessageEvent<DictionaryResponse>) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if ("error" in data) request.reject(new Error("Dictionary failed to load"));
    else request.resolve(data.match);
  };
  const reset = () => {
    if (worker !== instance) return;
    worker = undefined;
    instance.terminate();
    const error = new Error("Dictionary worker failed");
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  instance.onerror = reset;
  instance.onmessageerror = reset;
  worker = instance;
  return instance;
}

export function lookupDefinition(lookup: DictionaryLookup): Promise<WordMatch | null> {
  return new Promise((resolve, reject) => {
    const instance = getWorker();
    const id = nextId++;
    instance.postMessage({ type: "lookup", id, ...lookup } satisfies DictionaryRequest);
    pending.set(id, { resolve, reject });
  });
}

/** Warm the dictionary after the player has had time to load, including on touch. */
export function prefetchDictionary(): () => void {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (worker || connection?.saveData || connection?.effectiveType?.endsWith("2g")) return () => {};

  let idle: number | undefined;
  const warm = () => {
    if (worker) return;
    try {
      getWorker().postMessage({ type: "warm" } satisfies DictionaryRequest);
    } catch {
      // The next explicit lookup can retry and report errors in the sheet.
    }
  };
  const timer = window.setTimeout(() => {
    if (typeof window.requestIdleCallback === "function") {
      idle = window.requestIdleCallback(warm, { timeout: 2000 });
    } else {
      warm();
    }
  }, 1500);
  return () => {
    window.clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}
