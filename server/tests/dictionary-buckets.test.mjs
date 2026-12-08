import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { tsImport } from "tsx/esm/api";

const { prepareLocalDictionary } = await tsImport(
  "../scripts/dictionary-buckets.ts",
  import.meta.url,
);
const { DICTIONARY_BUCKET_COUNT, DICTIONARY_DIRECTORY, dictionaryBucket } = await tsImport(
  "../../web/src/lib/dictionaryBuckets.ts",
  import.meta.url,
);

test("an upgrade can prepare and repair lookup buckets entirely from the legacy dictionary", async (t) => {
  const publicDir = await mkdtemp(path.join(tmpdir(), "podsub-dictionary-"));
  t.after(() => rm(publicDir, { recursive: true, force: true }));
  assert.equal(prepareLocalDictionary(publicDir), "missing");

  const dictionary = {
    entries: [
      ["學習", "xué xí", "to study"],
      ["學習", "xué xí", "learning"],
      ["學", "xué", "to learn"],
    ],
    simp: { 学习: [0, 1], 学: [2] },
    trad: { 學習: [0, 1], 學: [2] },
  };
  const source = path.join(publicDir, "zh-dict.json");
  await writeFile(source, JSON.stringify(dictionary));
  assert.equal(prepareLocalDictionary(publicDir), "migrated");

  const output = path.join(publicDir, DICTIONARY_DIRECTORY);
  assert.equal((await readdir(output)).length, DICTIONARY_BUCKET_COUNT);
  const bucketPath = (word) => path.join(output, `${dictionaryBucket(word)}.json`);
  const definitions = async (word, spelling) => {
    const bucket = JSON.parse(await readFile(bucketPath(word), "utf8"));
    return bucket[spelling][word].map((index) => bucket.entries[index][2]);
  };
  assert.deepEqual(await definitions("学习", "simp"), ["to study", "learning"]);
  assert.deepEqual(await definitions("學習", "trad"), ["to study", "learning"]);
  assert.deepEqual(await definitions("学", "simp"), ["to learn"]);

  await unlink(bucketPath("学习"));
  assert.equal(prepareLocalDictionary(publicDir), "migrated");
  assert.deepEqual(await definitions("学习", "simp"), ["to study", "learning"]);

  // Complete buckets stand alone after an operator removes the old data.
  await unlink(source);
  assert.equal(prepareLocalDictionary(publicDir), "ready");
});
