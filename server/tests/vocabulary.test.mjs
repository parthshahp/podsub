import assert from "node:assert/strict";
import { test } from "node:test";
import { tsImport } from "tsx/esm/api";

const { readReviewedWords } = await tsImport("../src/vocabulary/anki-source.ts", import.meta.url);
const { createVocabulary } = await tsImport("../src/vocabulary/index.ts", import.meta.url);
const { createVocabularyRoutes } = await tsImport("../src/routes/vocabulary.ts", import.meta.url);
const source = { deck: "Mandarin", noteType: "Vocabulary", field: "Target" };

function requestWords(routes, input) {
  return routes.request("/known-words", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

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

test("shares pending snapshots per source and refreshes them after invalidation", async () => {
  const loads = [];
  const vocabulary = createVocabulary(
    (input) => new Promise((resolve) => loads.push({ input, resolve })),
  );
  const initial = vocabulary.getWords(source);
  const shared = vocabulary.getWords(source);
  const otherSource = { ...source, sentenceField: "Sentence" };
  const other = vocabulary.getWords(otherSource);
  assert.deepEqual(
    loads.map((load) => load.input),
    [source, otherSource],
  );
  loads[1].resolve(["学习"]);
  assert.deepEqual(await other, ["学习"]);

  vocabulary.invalidate();
  const refreshed = vocabulary.getWords(source);
  loads[2].resolve(["中文"]);
  assert.deepEqual(await refreshed, ["中文"]);
  loads[0].resolve([]);
  assert.deepEqual(await initial, []);
  assert.deepEqual(await shared, []);
  assert.deepEqual(await vocabulary.getWords(source), ["中文"]);
});

test("requires a source, distinguishes empty and failed snapshots, and retries failures", async (t) => {
  t.mock.method(console, "warn", () => {});
  let calls = 0;
  const vocabulary = createVocabulary(async (input) => {
    assert.deepEqual(input, source);
    if (++calls === 1) throw new Error("Anki is offline");
    return [];
  });
  const routes = createVocabularyRoutes(vocabulary.getWords);
  assert.equal((await routes.request("/known-words")).status, 404);
  assert.equal((await requestWords(routes, { deck: "Mandarin" })).status, 400);
  assert.equal(calls, 0);
  assert.equal((await requestWords(routes, source)).status, 502);
  const response = await requestWords(routes, source);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { words: [] });
  assert.deepEqual(await (await requestWords(routes, source)).json(), { words: [] });
  assert.equal(calls, 2);
});
