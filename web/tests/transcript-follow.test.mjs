import assert from "node:assert/strict";
import { test } from "node:test";
import { loadScript } from "./helpers/hookHarness.mjs";

const script = await loadScript(
  new URL("../src/lib/transcriptView.ts", import.meta.url),
  "animateScrollTo",
);

test("auto-follow never moves backward when the first frame predates the scroll request", () => {
  const frames = [];
  const { animateScrollTo } = script.runInNewContext({
    performance: { now: () => 105 },
    prefersReducedMotion: () => false,
    requestAnimationFrame: (callback) => frames.push(callback),
  });
  const scroll = { scrollTop: 100 };
  const writes = [];
  animateScrollTo(scroll, 250, { onWrite: (top) => writes.push(top) });

  frames.shift()(100);
  assert.equal(scroll.scrollTop, 100);
  assert.deepEqual(writes, []);

  for (const time of [121, 137, 165, 205, 260, 285]) frames.shift()(time);
  assert.ok(writes[0] > 100);
  assert.ok(writes.every((top, index) => index === 0 || top > writes[index - 1]));
  assert.equal(scroll.scrollTop, 250);
  assert.equal(frames.length, 0);
});
