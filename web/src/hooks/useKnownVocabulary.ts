import { createContext, useEffect, useSyncExternalStore } from "react";
import {
  getVocabulary,
  refreshVocabulary,
  subscribeToVocabulary,
  VOCABULARY_REFRESH_MS,
  type VocabularySnapshot,
} from "../lib/vocabulary";

export const KnownVocabularyContext = createContext<VocabularySnapshot | null>(null);

const subscribeToNothing = () => () => {};
const getDisabledVocabulary = () => null;

export function useKnownVocabulary(enabled: boolean) {
  const words = useSyncExternalStore(
    enabled ? subscribeToVocabulary : subscribeToNothing,
    enabled ? getVocabulary : getDisabledVocabulary,
  );

  useEffect(() => {
    if (!enabled) return;
    void refreshVocabulary();
    const timer = window.setInterval(() => void refreshVocabulary(), VOCABULARY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [enabled]);

  return words;
}
