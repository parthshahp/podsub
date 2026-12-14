import type Database from "better-sqlite3";

type VocabularyRow = {
  word: string;
  imported: number;
  known: number;
};

export function createVocabulary(db: Database.Database) {
  const selectWords = db.prepare<[], VocabularyRow>(
    "SELECT word, imported, known FROM vocabulary ORDER BY word",
  );
  const importWord = db.prepare(`
    INSERT INTO vocabulary (word, imported, known) VALUES (?, 1, 1)
    ON CONFLICT (word) DO UPDATE SET imported = 1, known = 1 WHERE imported = 0 OR known = 0
  `);
  const updateWord = db.prepare(`
    INSERT INTO vocabulary (word, known) VALUES (?, ?)
    ON CONFLICT (word) DO UPDATE SET known = excluded.known
  `);

  return {
    getWords() {
      const words: string[] = [];
      const unknownWords: string[] = [];
      let hasImportedWords = false;
      for (const { word, imported, known } of selectWords.iterate()) {
        if (imported) hasImportedWords = true;
        (known ? words : unknownWords).push(word);
      }
      return { words, unknownWords, hasImportedWords };
    },
    importWords: db.transaction((words: string[]) => {
      let count = 0;
      for (const word of words) count += importWord.run(word.normalize("NFC")).changes;
      return count;
    }),
    updateWord(word: string, known: boolean) {
      updateWord.run(word.normalize("NFC"), Number(known));
    },
  };
}
