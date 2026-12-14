import { createContext, useEffect, useSyncExternalStore } from "react";
import {
  getKnownWords,
  refreshVocabulary,
  subscribeToVocabulary,
  VOCABULARY_REFRESH_MS,
} from "../lib/vocabulary";

export const KnownVocabularyContext = createContext<ReadonlySet<string> | null>(null);

const subscribeToNothing = () => () => {};
const getDisabledVocabulary = () => null;

export function useKnownVocabulary(enabled: boolean) {
  const words = useSyncExternalStore(
    enabled ? subscribeToVocabulary : subscribeToNothing,
    enabled ? getKnownWords : getDisabledVocabulary,
  );

  useEffect(() => {
    if (!enabled) return;
    void refreshVocabulary();
    const timer = window.setInterval(() => void refreshVocabulary(), VOCABULARY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [enabled]);

  return words;
}
