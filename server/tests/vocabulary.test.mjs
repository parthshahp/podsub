import assert from "node:assert/strict";
import { test } from "node:test";
import { tsImport } from "tsx/esm/api";

const { readReviewedWords } = await tsImport("../src/vocabulary/anki-source.ts", import.meta.url);
const { createVocabulary } = await tsImport("../src/vocabulary/index.ts", import.meta.url);
const { createVocabularyRoutes } = await tsImport("../src/routes/vocabulary.ts", import.meta.url);

test("collects reviewed target words and tokenizes optional sentences", async (t) => {
  const source = {
    deck: 'Chinese "Study"::*',
    noteType: "Word_Card",
    field: "Target",
    sentenceField: "Sentence",
  };
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const { action, params } = JSON.parse(options.body);
    requests.push(action);
    let result;
    switch (action) {
      case "deckNames":
        result = [source.deck];
        break;
      case "modelFieldNames":
        assert.equal(params.modelName, source.noteType);
        result = ["Target", "Sentence", "Unused"];
        break;
      case "findCards":
        assert.equal(
          params.query,
          '"deck:Chinese \\"Study\\"::\\*" "note:Word\\_Card" prop:reps>0',
        );
        result = [123, 456];
        break;
      case "cardsInfo":
        assert.deepEqual(params.cards, [123, 456]);
        result = [
          {
            fields: {
              Target: { value: "<b>&#x5B66;习</b>&nbsp;[sound:word.mp3]" },
              Sentence: { value: "学习<span>中文</span>。<br>你好！" },
              Unused: { value: "忽略" },
            },
          },
          { fields: { Target: { value: "中文" }, Sentence: { value: "English only." } } },
        ];
        break;
      default:
        assert.fail(`Unexpected AnkiConnect action: ${action}`);
    }
    return Response.json({ result, error: null });
  });

  assert.deepEqual(await readReviewedWords(source), ["中文", "你好", "学习"]);
  assert.deepEqual(await readReviewedWords({ ...source, sentenceField: undefined }), [
    "中文",
    "学习",
  ]);
  await assert.rejects(
    readReviewedWords({ ...source, sentenceField: "Missing" }),
    /sentence field/,
  );
  assert.deepEqual(requests.slice(-2), ["deckNames", "modelFieldNames"]);
});

test("shares a pending snapshot and refreshes it after invalidation", async () => {
  const loads = [];
  const vocabulary = createVocabulary(() => new Promise((resolve) => loads.push(resolve)));
  const initial = vocabulary.getWords();
  assert.equal(vocabulary.getWords(), initial);

  vocabulary.invalidate();
  const refreshed = vocabulary.getWords();
  loads[1](["中文"]);
  assert.deepEqual(await refreshed, ["中文"]);
  loads[0]([]);
  await initial;
  assert.equal(vocabulary.getWords(), refreshed);
});

test("distinguishes disabled, empty, and failed snapshots and retries failures", async (t) => {
  t.mock.method(console, "warn", () => {});
  const disabled = createVocabularyRoutes(async () => null);
  const disabledResponse = await disabled.request("/known-words");
  assert.deepEqual(await disabledResponse.json(), { words: null });
  assert.equal(disabledResponse.headers.get("cache-control"), "no-store");

  let calls = 0;
  const vocabulary = createVocabulary(async () => {
    if (++calls === 1) throw new Error("Anki is offline");
    return [];
  });
  const routes = createVocabularyRoutes(vocabulary.getWords);
  assert.equal((await routes.request("/known-words")).status, 502);
  assert.deepEqual(await (await routes.request("/known-words")).json(), { words: [] });
  assert.deepEqual(await (await routes.request("/known-words")).json(), { words: [] });
  assert.equal(calls, 2);
});
