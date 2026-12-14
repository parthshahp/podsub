import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import Database from "better-sqlite3";
import { tsImport } from "tsx/esm/api";

const { readReviewedWords } = await tsImport("../src/vocabulary/anki-source.ts", import.meta.url);
const { createVocabulary } = await tsImport("../src/vocabulary/index.ts", import.meta.url);
const { createVocabularyRoutes } = await tsImport("../src/routes/vocabulary.ts", import.meta.url);
const source = { deck: "Mandarin", noteType: "Vocabulary", field: "Target" };

function requestJson(routes, path, method, input) {
  return routes.request(path, {
    method,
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

test("imports only mark words known, and imports and manual edits persist across restarts", async (t) => {
  t.mock.method(console, "warn", () => {});
  const dir = mkdtempSync(path.join(tmpdir(), "podsub-vocabulary-"));
  const filename = path.join(dir, "test.db");
  let db = new Database(filename);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  db.exec(readFileSync(new URL("../data/migrations/013_vocabulary.sql", import.meta.url), "utf8"));

  let imports = 0;
  let offline = false;
  let routes = createVocabularyRoutes(createVocabulary(db), async (input) => {
    assert.deepEqual(input, source);
    imports++;
    if (offline) throw new Error("Anki is offline");
    return ["学习", "中文"];
  });
  const read = () => routes.request("/known-words");
  const mark = (word, known) => requestJson(routes, "/word", "PUT", { word, known });
  const importWords = (input = source) => requestJson(routes, "/import", "POST", input);

  assert.deepEqual(await (await read()).json(), {
    words: [],
    unknownWords: [],
    hasImportedWords: false,
  });
  assert.equal((await importWords({ deck: "Mandarin" })).status, 400);
  assert.equal((await mark("English", true)).status, 400);
  assert.equal((await mark("学习", false)).status, 204);
  assert.equal((await mark("你好", true)).status, 204);
  assert.equal((await mark("再见", false)).status, 204);
  assert.equal(imports, 0);
  assert.deepEqual(await (await importWords()).json(), { count: 2 });
  assert.equal((await mark("学习", false)).status, 204);
  assert.deepEqual(await (await importWords()).json(), { count: 1 });
  assert.deepEqual(await (await importWords()).json(), { count: 0 });
  assert.equal((await mark("中文", false)).status, 204);
  offline = true;
  assert.equal((await importWords()).status, 502);
  assert.equal(imports, 4);

  db.close();
  db = new Database(filename);
  routes = createVocabularyRoutes(createVocabulary(db), () =>
    assert.fail("Unexpected Anki request"),
  );
  const response = await read();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    words: ["你好", "学习"],
    unknownWords: ["中文", "再见"],
    hasImportedWords: true,
  });
  assert.equal((await mark("中文", true)).status, 204);
  assert.deepEqual(await (await read()).json(), {
    words: ["中文", "你好", "学习"],
    unknownWords: ["再见"],
    hasImportedWords: true,
  });
});
