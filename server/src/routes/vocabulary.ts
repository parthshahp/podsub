import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { zValidator } from "@hono/zod-validator";
import { AnkiVocabularySourceSchema, UpdateVocabularyWordSchema } from "@podsub/schemas";
import { readReviewedWords } from "../vocabulary/anki-source.js";
import type { createVocabulary } from "../vocabulary/index.js";

export function createVocabularyRoutes(
  vocabulary: ReturnType<typeof createVocabulary>,
  loadWords = readReviewedWords,
) {
  return new Hono()
    .use("*", async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    })
    .get("/known-words", (c) => c.json(vocabulary.getWords()))
    .put(
      "/word",
      bodyLimit({ maxSize: 4 * 1024 }),
      zValidator("json", UpdateVocabularyWordSchema),
      (c) => {
        const { word, known } = c.req.valid("json");
        vocabulary.updateWord(word, known);
        return c.body(null, 204);
      },
    )
    .post(
      "/import",
      bodyLimit({ maxSize: 16 * 1024 }),
      zValidator("json", AnkiVocabularySourceSchema, (result, c) => {
        if (!result.success)
          return c.json({ error: "Choose a deck, note type, and target field" }, 400);
      }),
      async (c) => {
        let words: string[];
        try {
          words = await loadWords(c.req.valid("json"));
        } catch (error) {
          console.warn("Anki vocabulary import failed:", error);
          return c.json(
            { error: "Couldn’t import vocabulary. Check your Anki connection and fields." },
            502,
          );
        }
        return c.json({ count: vocabulary.importWords(words) });
      },
    );
}
