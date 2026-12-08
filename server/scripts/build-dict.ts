/**
 * Downloads CC-CEDICT and converts it to dictionary buckets in web/public/.
 * CC-CEDICT is CC BY-SA 4.0 — the generated file must keep that attribution.
 * Output: { entries: [trad, pinyin, defs][], simp: idx[], trad: idx[] }
 * Run: pnpm --filter @podsub/server build:dict
 */
import path from "node:path";
import { gunzipSync } from "node:zlib";

import type { DictData } from "../../web/src/lib/dictionary.js";
import { DICTIONARY_DIRECTORY } from "../../web/src/lib/dictionaryBuckets.js";
import { prepareLocalDictionary, writeDictionaryBuckets } from "./dictionary-buckets.js";

const CEDICT_URL = "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz";
const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../web/public");

/** Vowel → tone-marked variants, indexed by tone 1–4. */
const TONE_VOWELS: Record<string, [string, string, string, string]> = {
  a: ["ā", "á", "ǎ", "à"],
  e: ["ē", "é", "ě", "è"],
  i: ["ī", "í", "ǐ", "ì"],
  o: ["ō", "ó", "ǒ", "ò"],
  u: ["ū", "ú", "ǔ", "ù"],
  ü: ["ǖ", "ǘ", "ǚ", "ǜ"],
};

const VOWELS = ["a", "e", "i", "o", "u", "ü"] as const;

/**
 * Converts one numbered syllable ("hao3") to tone-marked ("hǎo").
 * Mark goes on "a", else the "o" of "ou", else the last vowel.
 */
function toneMarkSyllable(syllable: string): string {
  const tone = Number(syllable.at(-1));
  if (!Number.isInteger(tone)) return syllable;
  const base = syllable.slice(0, -1).replaceAll("u:", "ü");
  if (tone === 5 || tone === 0) return base;
  if (tone < 1 || tone > 4) return syllable;

  const lower = base.toLowerCase();
  let idx = lower.indexOf("a");
  if (idx === -1) {
    idx = lower.indexOf("ou");
  }
  if (idx === -1) {
    for (const v of VOWELS) {
      idx = Math.max(idx, lower.lastIndexOf(v));
    }
  }
  if (idx < 0 || idx >= base.length) return syllable;

  const ch = base[idx];
  const marked = TONE_VOWELS[ch.toLowerCase()]?.[tone - 1];
  if (!marked) return syllable;
  return (
    base.slice(0, idx) + (ch === lower[idx] ? marked : marked.toUpperCase()) + base.slice(idx + 1)
  );
}

/** Converts a full pinyin string ("ni3 hao3") to tone marks ("nǐ hǎo"). */
function convertPinyin(pinyin: string): string {
  return pinyin
    .split(" ")
    .map((token) =>
      // Multi-reading entries use "/" inside the brackets: [xing2/hang2]
      token.split("/").map(toneMarkSyllable).join("/"),
    )
    .join(" ");
}

type RawEntry = { trad: string; simp: string; pinyin: string; defs: string[] };

const LINE_RE = /^(\S+)\s+(\S+)\s+\[([^\]]*)\]\s+\/(.*)\/$/;

function parseLine(line: string): RawEntry | null {
  const match = LINE_RE.exec(line);
  if (!match) return null;
  const [, trad, simp, pinyin, defs] = match;
  return { trad, simp, pinyin: convertPinyin(pinyin), defs: defs.split("/") };
}

async function downloadDictionary(): Promise<DictData> {
  process.stdout.write(`Downloading ${CEDICT_URL}…\n`);
  const res = await fetch(CEDICT_URL, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${res.statusText}`);
  const text = gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8");

  const dictionary: DictData = {
    entries: [],
    simp: Object.create(null),
    trad: Object.create(null),
  };
  for (const line of text.split(/\r?\n/)) {
    const entry = parseLine(line);
    if (!entry) continue;
    const index = dictionary.entries.length;
    dictionary.entries.push([entry.trad, entry.pinyin, entry.defs.join("/")]);
    (dictionary.simp[entry.simp] ??= []).push(index);
    (dictionary.trad[entry.trad] ??= []).push(index);
  }
  if (dictionary.entries.length === 0) throw new Error("CC-CEDICT contained no readable entries.");
  return dictionary;
}

async function main() {
  const prepare = process.argv.includes("--prepare");
  if (prepare) {
    const local = prepareLocalDictionary(PUBLIC_DIR);
    if (local === "ready") return;
    if (local === "migrated") {
      console.log(`Converted zh-dict.json to ${DICTIONARY_DIRECTORY}/.`);
      return;
    }
  }

  let dictionary: DictData;
  try {
    dictionary = await downloadDictionary();
  } catch (error) {
    if (!prepare) throw error;
    console.warn(
      "Dictionary unavailable. Run pnpm --filter @podsub/server build:dict, then rebuild.",
      error,
    );
    return;
  }
  writeDictionaryBuckets(PUBLIC_DIR, dictionary);
  console.log(`Wrote ${dictionary.entries.length} dictionary entries to ${DICTIONARY_DIRECTORY}/.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
