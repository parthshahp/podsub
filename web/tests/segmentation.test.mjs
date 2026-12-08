import assert from "node:assert/strict";
import { test } from "node:test";
import { createHarness, loadScript } from "./helpers/hookHarness.mjs";

const script = await loadScript(
  new URL("../src/lib/segmentation.ts", import.meta.url),
  "segmentLine",
);

test("transcripts keep clickable Han characters without Intl.Segmenter", () => {
  const { render } = createHarness(
    script,
    { Intl: {} },
    ({ segmentLine }) =>
      () =>
        segmentLine("A𠮷，你!"),
  );
  const segments = Array.from(render(), ({ text, wordLike, start }) => [text, wordLike, start]);
  assert.deepEqual(segments, [
    ["A", false, 0],
    ["𠮷", true, 1],
    ["，", false, 3],
    ["你", true, 4],
    ["!", false, 5],
  ]);
});
