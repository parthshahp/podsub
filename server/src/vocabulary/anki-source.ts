import { Parser } from "htmlparser2";
import { ankiConnectUrl, postAnkiConnect } from "../lib/anki-connect.js";
import { cutForDisplay } from "../transcription/segment.js";

export type AnkiVocabularySource = {
  deck: string;
  noteType: string;
  field: string;
  sentenceField?: string;
};

const CARD_BATCH_SIZE = 250;
const BLOCK_TAGS = new Set(["br", "div", "p", "li"]);
const HAN = /\p{Script=Han}/u;

async function readAnki<T>(url: URL, action: string, params: Record<string, unknown> = {}) {
  const response = await postAnkiConnect(url, action, params);
  if (!response.ok) throw new Error(`AnkiConnect returned HTTP ${response.status}`);
  const body = (await response.json()) as { result: T; error: string | null };
  if (body.error !== null) throw new Error(body.error ?? `Invalid AnkiConnect ${action} response`);
  return body.result;
}

function searchTerm(key: string, value: string): string {
  // Quotes group the term; escape Anki's wildcard characters as well.
  return `"${key}:${value.replace(/[\\"*_]/g, "\\$&")}"`;
}

function readFieldText(html: string): string {
  let text = "";
  let hidden = false;
  new Parser({
    onopentag(name) {
      if (name === "script" || name === "style") hidden = true;
      if (BLOCK_TAGS.has(name)) text += " ";
    },
    onclosetag(name) {
      if (name === "script" || name === "style") hidden = false;
      if (BLOCK_TAGS.has(name)) text += " ";
    },
    ontext(value) {
      if (!hidden) text += value;
    },
  }).end(html);
  return text
    .replace(/\[sound:[^\]]*\]/g, " ")
    .trim()
    .normalize("NFC");
}

type CardInfo = { fields?: Record<string, { value: string }> };

export async function readReviewedWords({
  deck,
  noteType,
  field,
  sentenceField,
}: AnkiVocabularySource) {
  const url = ankiConnectUrl();
  const [decks, fields] = await Promise.all([
    readAnki<string[]>(url, "deckNames"),
    readAnki<string[]>(url, "modelFieldNames", { modelName: noteType }),
  ]);
  if (!decks.includes(deck)) throw new Error(`Anki vocabulary deck not found: ${deck}`);
  if (!fields.includes(field)) throw new Error(`Anki vocabulary field not found: ${field}`);
  if (sentenceField && !fields.includes(sentenceField)) {
    throw new Error(`Anki vocabulary sentence field not found: ${sentenceField}`);
  }

  // At least one answer, including cards still in learning or later suspended.
  const query = `${searchTerm("deck", deck)} ${searchTerm("note", noteType)} prop:reps>0`;
  const cardIds = await readAnki<number[]>(url, "findCards", { query });
  if (!Array.isArray(cardIds)) throw new Error("Invalid AnkiConnect card search result");
  const words = new Set<string>();
  for (let start = 0; start < cardIds.length; start += CARD_BATCH_SIZE) {
    const cards = await readAnki<CardInfo[]>(url, "cardsInfo", {
      cards: cardIds.slice(start, start + CARD_BATCH_SIZE),
    });
    for (const card of cards) {
      const target = card?.fields?.[field]?.value;
      if (typeof target === "string") {
        const word = readFieldText(target);
        if (HAN.test(word)) words.add(word);
      }
      const sentence = sentenceField ? card?.fields?.[sentenceField]?.value : undefined;
      if (typeof sentence === "string") {
        for (const token of cutForDisplay(readFieldText(sentence)) ?? []) {
          if (token.wordLike && HAN.test(token.text)) words.add(token.text);
        }
      }
    }
  }
  return [...words].sort();
}
