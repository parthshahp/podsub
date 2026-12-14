import { Hono } from "hono";
import { vocabulary } from "../vocabulary/index.js";

export function createVocabularyRoutes(getWords: typeof vocabulary.getWords) {
  return new Hono().get("/known-words", async (c) => {
    c.header("Cache-Control", "no-store");
    try {
      return c.json({ words: await getWords() });
    } catch (error) {
      console.warn("Anki vocabulary unavailable:", error);
      return c.json({ error: "Anki vocabulary is unavailable" }, 502);
    }
  });
}
