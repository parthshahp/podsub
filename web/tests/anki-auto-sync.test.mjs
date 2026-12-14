import assert from "node:assert/strict";
import { test } from "node:test";
import { createHarness, deferred, loadScript } from "./helpers/hookHarness.mjs";

const hook = await loadScript(
  new URL("../src/hooks/useAnkiExport.tsx", import.meta.url),
  "useAnkiExport, useState",
);
const client = await loadScript(new URL("../src/lib/anki.ts", import.meta.url), "syncAnkiWeb");

test("auto-sync counts listening time across pauses and quietly retries after a failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  let syncs = 0;
  const harness = createHarness(
    hook,
    {
      performance: { now: () => Date.now() },
      setTimeout,
      clearTimeout,
      isConfigured: () => true,
      loadAnkiSettings: () => ({}),
      getVersion: () => Promise.reject(new Error("Anki is closed")),
      syncAnkiWeb: async () => {
        if (++syncs === 1) throw new Error("Anki is closed");
      },
    },
    ({ useAnkiExport, useState }) =>
      () => {
        const [playing, setPlaying] = useState(false);
        const anki = useAnkiExport({ episode: {}, podcast: {}, playing });
        return { anki, setPlaying };
      },
  );
  const { setPlaying } = harness.render();
  const play = (playing) => {
    setPlaying(playing);
    harness.render();
  };
  const minute = 60_000;

  play(true);
  t.mock.timers.tick(2 * minute);
  play(false);
  t.mock.timers.tick(5 * minute);
  assert.equal(syncs, 0);

  play(true);
  t.mock.timers.tick(minute);
  assert.equal(syncs, 1);
  assert.equal((await harness.flush()).anki.status, null);
  t.mock.timers.tick(3 * minute);
  assert.equal(syncs, 2);

  harness.cleanup();
  t.mock.timers.tick(3 * minute);
  assert.equal(syncs, 2);
});

test("concurrent Anki sync callers share a request; later calls can sync again", async () => {
  const response = deferred();
  let requests = 0;
  const { syncAnkiWeb } = client.runInNewContext({
    Event,
    EventTarget,
    fetch: () => {
      requests++;
      if (requests === 1) return response.promise;
      if (requests === 2) return Promise.reject(new Error("Anki is closed"));
      return Promise.resolve(Response.json({ result: null, error: null }));
    },
  });

  const automatic = syncAnkiWeb();
  const manual = syncAnkiWeb();
  assert.equal(requests, 1);
  response.resolve(Response.json({ result: null, error: null }));
  await Promise.all([automatic, manual]);

  // A failed request must also release the shared slot for the next interval.
  await assert.rejects(syncAnkiWeb(), /Could not reach the Anki proxy/);
  assert.equal(await syncAnkiWeb(), null);
  assert.equal(requests, 3);
});
