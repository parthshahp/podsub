import assert from "node:assert/strict";
import { test } from "node:test";
import { createHarness, elements, loadScript } from "./helpers/hookHarness.mjs";

const pane = await loadScript(
  new URL("../src/components/player/TranscriptPane.tsx", import.meta.url),
  "TranscriptPane, TranscriptRows",
);
const words = await loadScript(
  new URL("../src/components/WordSpans.tsx", import.meta.url),
  "WordSpans",
);
const props = {
  lines: Array.from({ length: 105 }, (_, i) => ({ start: i, text: `Line ${i}` })),
  activeIdx: 0,
  follow: true,
  containerRef: { current: null },
  onSeekLine() {},
  onExplainLine() {},
  onWordOver() {},
  onWordOut() {},
  onWordClick() {},
  onUserScroll() {},
  onScroll() {},
  onResumeFollow() {},
};

function rows(dialogKey) {
  let group;
  const h = createHarness(
    pane,
    { memo: (fn) => fn, useLayoutEffect() {}, TranscriptLine: "TranscriptLine" },
    (module) => {
      group = module.TranscriptRows;
      return module.TranscriptPane;
    },
    { ...props, dialogKey },
  );
  return elements(h.render(), group).flatMap(({ props }) => group(props).map((row) => row.props));
}
function changedRows(before, after) {
  return after.flatMap((row, i) =>
    Object.keys(row).some((key) => !Object.is(row[key], before[i][key])) ? [i] : [],
  );
}

test("opening, moving and closing the dialog changes props only on affected rows", () => {
  const closed = rows(null);
  const opened = rows("10:0");
  const moved = rows("100:3");
  assert.deepEqual(changedRows(closed, opened), [10]);
  assert.deepEqual(changedRows(opened, moved), [10, 100]);
  assert.deepEqual(changedRows(moved, rows(null)), [100]);
  assert.equal(moved[10].dialogKey, null, "line 10 must not match the line 100 key");
  assert.equal(moved[100].dialogKey, "100:3");
});

test("switching words within the same line only invalidates that row", () => {
  assert.deepEqual(changedRows(rows("2:0"), rows("2:5")), [2]);
});

function wordButtons(expandedKey, vocabulary = null) {
  const tokens = [
    { text: "学习", start: 0, wordLike: true },
    { text: "中文", start: 2, wordLike: true },
  ];
  const h = createHarness(
    words,
    { memo: (fn) => fn, isHanText: () => true, use: () => vocabulary, KnownVocabularyContext: {} },
    (module) => module.WordSpans,
    { text: "学习中文", tokens, lineIndex: 2, expandedKey },
  );
  return elements(h.render(), "button").map((button) => button.props);
}

test("word buttons preserve dialog accessibility state", () => {
  const opened = wordButtons("2:2");
  assert.equal(opened[0]["aria-expanded"], false);
  assert.equal(opened[0]["aria-controls"], undefined);
  assert.equal(opened[1]["aria-expanded"], true);
  assert.equal(opened[1]["aria-controls"], "dictionary-dialog");
  assert.ok(wordButtons(null).every((button) => button["aria-expanded"] === false));
});

test("underlines explicit unknown words and unmatched words after an import", () => {
  const isUnderlined = (button) => button.className.includes("decoration-error");
  const vocabulary = (words, unknownWords, hasImportedWords) => ({
    words: new Set(words),
    unknownWords: new Set(unknownWords),
    hasImportedWords,
  });
  assert.deepEqual(wordButtons(null).map(isUnderlined), [false, false]);
  assert.deepEqual(wordButtons(null, vocabulary([], [], false)).map(isUnderlined), [false, false]);
  assert.deepEqual(wordButtons(null, vocabulary([], ["学习"], false)).map(isUnderlined), [
    true,
    false,
  ]);
  assert.deepEqual(wordButtons(null, vocabulary(["学习"], [], true)).map(isUnderlined), [
    false,
    true,
  ]);
});
