import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { DictData } from "../../web/src/lib/dictionary.js";
import {
  DICTIONARY_BUCKET_COUNT,
  DICTIONARY_DIRECTORY,
  dictionaryBucket,
} from "../../web/src/lib/dictionaryBuckets.js";

export function writeDictionaryBuckets(publicDir: string, dictionary: DictData): void {
  const buckets = Array.from({ length: DICTIONARY_BUCKET_COUNT }, () => ({
    data: { entries: [], simp: Object.create(null), trad: Object.create(null) } as DictData,
    entryIndices: new Map<number, number>(),
  }));

  // Each spelling and every lookup prefix belong to the same bucket. Rebase
  // indexes so a bucket can be loaded on its own, preserving definition order.
  for (const spelling of ["simp", "trad"] as const) {
    for (const [word, indices] of Object.entries(dictionary[spelling])) {
      const { data, entryIndices } = buckets[dictionaryBucket(word)]!;
      data[spelling][word] = indices.map((index) => {
        const existing = entryIndices.get(index);
        if (existing !== undefined) return existing;
        const entry = dictionary.entries[index];
        if (!entry) throw new Error(`Dictionary entry ${index} is missing for ${word}`);
        const localIndex = data.entries.length;
        data.entries.push(entry);
        entryIndices.set(index, localIndex);
        return localIndex;
      });
    }
  }

  // Publish complete files, including when an existing dictionary is refreshed.
  const output = path.join(publicDir, DICTIONARY_DIRECTORY);
  mkdirSync(output, { recursive: true });
  const staging = mkdtempSync(path.join(output, ".build-"));
  try {
    for (const [index, { data }] of buckets.entries()) {
      const file = `${index}.json`;
      writeFileSync(path.join(staging, file), JSON.stringify(data));
      renameSync(path.join(staging, file), path.join(output, file));
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export function prepareLocalDictionary(publicDir: string): "ready" | "migrated" | "missing" {
  const output = path.join(publicDir, DICTIONARY_DIRECTORY);
  const complete = Array.from({ length: DICTIONARY_BUCKET_COUNT }, (_, index) => index).every(
    (index) => existsSync(path.join(output, `${index}.json`)),
  );
  if (complete) return "ready";

  const legacyFile = path.join(publicDir, "zh-dict.json");
  if (!existsSync(legacyFile)) return "missing";
  const legacy = JSON.parse(readFileSync(legacyFile, "utf8")) as DictData;
  writeDictionaryBuckets(publicDir, legacy);
  return "migrated";
}
