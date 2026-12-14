import { useEffect, useState, type FormEvent } from "react";
import { AnkiVocabularySourceSchema, type AnkiVocabularySource } from "@podsub/schemas";
import { getModelFieldNames } from "../lib/anki";
import { loadAnkiVocabularySource, saveAnkiVocabularySource } from "../lib/ankiVocabularySettings";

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
  const [saved, setSaved] = useState(loadAnkiVocabularySource);
  const [deck, setDeck] = useState(saved?.deck ?? "");
  const [noteType, setNoteType] = useState(saved?.noteType ?? "");
  const [field, setField] = useState(saved?.field ?? "");
  const [sentenceField, setSentenceField] = useState(saved?.sentenceField ?? "");
  const [fieldResult, setFieldResult] = useState<{ noteType: string; names: string[] | null }>();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();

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
  const canSave =
    deckSelected && fields.includes(field) && (!sentenceField || fields.includes(sentenceField));

  function save(source: AnkiVocabularySource | null) {
    if (saveAnkiVocabularySource(source)) {
      setSaved(source);
      setFeedback({
        text: source ? "Vocabulary settings saved." : "Vocabulary underlines turned off.",
      });
    } else {
      setFeedback({ text: "This browser couldn’t save your vocabulary settings.", error: true });
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    const result = AnkiVocabularySourceSchema.safeParse({
      deck,
      noteType,
      field,
      sentenceField: sentenceField || undefined,
    });
    if (result.success) save(result.data);
    else setFeedback({ text: "One of the selected Anki names is too long.", error: true });
  }

  return (
    <section className="space-y-6" aria-labelledby="anki-vocabulary-heading">
      <div>
        <h2 className="font-medium" id="anki-vocabulary-heading">
          Anki vocabulary
        </h2>
        <p className="mt-1 text-sm text-base-content/60">
          Underline potentially unknown Chinese words in the transcript. Cards you've answered at
          least once contribute their target word and, optionally, the words in their example
          sentence. Your choices are saved in this browser, separately from Anki export.
        </p>
        {!connected && (
          <p className="mt-1 text-sm text-base-content/60">
            Use Test connection above to load your Anki decks and fields.
          </p>
        )}
      </div>
      <form className="space-y-4" onSubmit={handleSubmit} onChange={() => setFeedback(undefined)}>
        <VocabularySelect
          id="vocabulary-deck"
          label="Vocabulary deck"
          value={deck}
          options={decks}
          placeholder="Choose a deck…"
          disabled={!connected}
          onChange={setDeck}
        />
        <VocabularySelect
          id="vocabulary-note-type"
          label="Vocabulary note type"
          value={noteType}
          options={noteTypes}
          placeholder="Choose a note type…"
          disabled={!deckSelected}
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
          disabled={!fields.length}
          onChange={setField}
        />
        <VocabularySelect
          id="vocabulary-sentence"
          label="Sentence field (optional)"
          value={sentenceField}
          options={fields}
          placeholder="No sentence field"
          disabled={!fields.length}
          onChange={setSentenceField}
        />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn btn-primary" disabled={!canSave}>
            Save vocabulary settings
          </button>
          {saved && (
            <button type="button" className="btn" onClick={() => save(null)}>
              Turn off underlines
            </button>
          )}
        </div>
        <p role="status" className={`text-sm ${feedback?.error ? "text-error" : "text-success"}`}>
          {feedback?.text}
        </p>
      </form>
    </section>
  );
}
