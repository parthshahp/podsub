import { existsSync } from "node:fs";
import path from "node:path";

import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";

import { WEB_DIST_DIR } from "./config.js";
import { ankiRoutes } from "./routes/anki.js";
import { podcastRoutes } from "./routes/podcasts.js";
import { episodeRoutes } from "./routes/episodes.js";
import { createExplanationRoutes } from "./routes/explanations.js";
import { getTranscript } from "./db/queries.js";
import { db, transcriptSearch } from "./db/index.js";
import { createSearchRoutes } from "./routes/search.js";
import { createVocabularyRoutes } from "./routes/vocabulary.js";
import { createVocabulary } from "./vocabulary/index.js";

const app = new Hono()
  .route("/api/podcasts", podcastRoutes)
  .route("/api/episodes", episodeRoutes)
  .route("/api/episodes", createExplanationRoutes(getTranscript))
  .route("/api/search", createSearchRoutes(transcriptSearch.search))
  .route("/api/anki", ankiRoutes)
  .route("/api/vocabulary", createVocabularyRoutes(createVocabulary(db)));

// Serve the built SPA (web/dist) when present. In dev the Vite server owns
// the UI on :5173, so this is skipped until `pnpm build` has run.
if (existsSync(path.join(WEB_DIST_DIR, "index.html"))) {
  // Revalidate the worker on every update check, including behind a proxy.
  app.use("/sw.js", async (c, next) => {
    c.header("Cache-Control", "no-cache");
    await next();
  });
  app.use("/*", serveStatic({ root: WEB_DIST_DIR }));
  // SPA fallback: unknown non-API paths get index.html; unknown API paths
  // stay JSON 404s instead of silently returning the app shell.
  app.get("*", async (c) => {
    if (c.req.path.startsWith("/api/")) {
      return c.json({ error: "Not found" }, 404);
    }
    const res = await serveStatic({ root: WEB_DIST_DIR, path: "index.html" })(c, async () => {});
    return res ?? c.notFound();
  });
}

export default app;
export type AppType = typeof app;
