import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { AnkiVocabularySourceSchema } from "@podsub/schemas";
import { getModelFieldNames } from "../lib/anki";
import {
  getVocabularyUnderlines,
  loadAnkiVocabularySource,
  saveAnkiVocabularySource,
  setVocabularyUnderlines,
  subscribeToVocabularyUnderlines,
} from "../lib/ankiVocabularySettings";
import { importVocabulary } from "../lib/vocabulary";

type Props = {
  connected: boolean;
  decks: string[];
  noteTypes: string[];
};

type SelectProps = {
  id: string;
  label: string;
  value: string;
  options: string[];
  placeholder: string;
  disabled: boolean;
  onChange: (value: string) => void;
};

function VocabularySelect({
  id,
  label,
  value,
  options,
  placeholder,
  disabled,
  onChange,
}: SelectProps) {
  return (
    <div className="space-y-2">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="select w-full"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{placeholder}</option>
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

export function AnkiVocabularySettings({ connected, decks, noteTypes }: Props) {
  const [saved] = useState(loadAnkiVocabularySource);
  const underlines = useSyncExternalStore(subscribeToVocabularyUnderlines, getVocabularyUnderlines);
  const [deck, setDeck] = useState(saved?.deck ?? "");
  const [noteType, setNoteType] = useState(saved?.noteType ?? "");
  const [field, setField] = useState(saved?.field ?? "");
  const [sentenceField, setSentenceField] = useState(saved?.sentenceField ?? "");
  const [fieldResult, setFieldResult] = useState<{ noteType: string; names: string[] | null }>();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [importing, setImporting] = useState(false);

  const validNoteType = connected && noteTypes.includes(noteType);
  const deckSelected = connected && decks.includes(deck);
  useEffect(() => {
    if (!validNoteType) return;
    let current = true;
    setFieldResult(undefined);
    void getModelFieldNames(noteType).then(
      (names) => {
        if (current) setFieldResult({ noteType, names });
      },
      () => {
        if (current) setFieldResult({ noteType, names: null });
      },
    );
    return () => {
      current = false;
    };
  }, [validNoteType, noteType]);

  const result = validNoteType && fieldResult?.noteType === noteType ? fieldResult : undefined;
  const fields = result?.names ?? [];
  const canImport =
    deckSelected && fields.includes(field) && (!sentenceField || fields.includes(sentenceField));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canImport || importing) return;
    const result = AnkiVocabularySourceSchema.safeParse({
      deck,
      noteType,
      field,
      sentenceField: sentenceField || undefined,
    });
    if (!result.success) {
      setFeedback({ text: "One of the selected Anki names is too long.", error: true });
      return;
    }
    setImporting(true);
    setFeedback(undefined);
    try {
      const count = await importVocabulary(result.data);
      saveAnkiVocabularySource(result.data);
      setFeedback({
        text: count
          ? `Imported ${count} ${count === 1 ? "word" : "words"}.`
          : "No vocabulary changes.",
      });
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : "Couldn’t import Anki vocabulary.",
        error: true,
      });
    } finally {
      setImporting(false);
    }
  }

  return (
    <section className="space-y-6" aria-labelledby="anki-vocabulary-heading">
      <div>
        <h2 className="font-medium" id="anki-vocabulary-heading">
          Anki vocabulary
        </h2>
        <p className="mt-1 text-sm text-base-content/60">
          Import known Chinese words from cards you’ve answered at least once. PodSub stores the
          words on the server so underlines work when Anki is closed. Import again to add newly
          reviewed words. An import marks the words it finds as known and leaves other words alone.
        </p>
        <p className="mt-1 text-sm text-base-content/60">
          Hover or focus a transcript word and press K to mark it known or U to mark it unknown. You
          can also use the buttons in the word’s dictionary dialog.
        </p>
        {!connected && (
          <p className="mt-1 text-sm text-base-content/60">
            Use Test connection above to load your Anki decks and fields.
          </p>
        )}
      </div>
      <label className="label">
        <input
          type="checkbox"
          className="toggle"
          checked={underlines}
          onChange={(event) => {
            if (!setVocabularyUnderlines(event.target.checked)) {
              setFeedback({
                text: "This browser couldn’t save your underline preference.",
                error: true,
              });
            }
          }}
        />
        Underline unknown words in this browser
      </label>
      <form className="space-y-4" onSubmit={handleSubmit} onChange={() => setFeedback(undefined)}>
        <VocabularySelect
          id="vocabulary-deck"
          label="Vocabulary deck"
          value={deck}
          options={decks}
          placeholder="Choose a deck…"
          disabled={!connected || importing}
          onChange={setDeck}
        />
        <VocabularySelect
          id="vocabulary-note-type"
          label="Vocabulary note type"
          value={noteType}
          options={noteTypes}
          placeholder="Choose a note type…"
          disabled={!deckSelected || importing}
          onChange={(next) => {
            setNoteType(next);
            setField("");
            setSentenceField("");
          }}
        />
        {validNoteType && !result && (
          <p role="status" className="text-sm">
            Loading Anki fields…
          </p>
        )}
        {result?.names === null && (
          <p role="alert" className="text-sm text-error">
            Couldn’t load note fields. Try Test connection above.
          </p>
        )}
        <VocabularySelect
          id="vocabulary-target"
          label="Target word field"
          value={field}
          options={fields}
          placeholder="Choose a target field…"
          disabled={!fields.length || importing}
          onChange={setField}
        />
        <VocabularySelect
          id="vocabulary-sentence"
          label="Sentence field (optional)"
          value={sentenceField}
          options={fields}
          placeholder="No sentence field"
          disabled={!fields.length || importing}
          onChange={setSentenceField}
        />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn btn-primary" disabled={!canImport || importing}>
            {importing ? "Importing…" : "Import reviewed words"}
          </button>
        </div>
        <p role="status" className={`text-sm ${feedback?.error ? "text-error" : "text-success"}`}>
          {feedback?.text}
        </p>
      </form>
    </section>
  );
}
