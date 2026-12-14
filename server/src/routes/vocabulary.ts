import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { zValidator } from "@hono/zod-validator";
import { AnkiVocabularySourceSchema } from "@podsub/schemas";
import { vocabulary } from "../vocabulary/index.js";

export function createVocabularyRoutes(getWords: typeof vocabulary.getWords) {
  return new Hono().post(
    "/known-words",
    bodyLimit({ maxSize: 16 * 1024 }),
    zValidator("json", AnkiVocabularySourceSchema, (result, c) => {
      if (!result.success)
        return c.json({ error: "Choose a deck, note type, and target field" }, 400);
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      try {
        return c.json({ words: await getWords(c.req.valid("json")) });
      } catch (error) {
        console.warn("Anki vocabulary unavailable:", error);
        return c.json({ error: "Anki vocabulary is unavailable" }, 502);
      }
    },
  );
}
