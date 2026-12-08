export const DICTIONARY_DIRECTORY = "zh-dict-v1";
export const DICTIONARY_BUCKET_COUNT = 256;

// Exact matches and every fallback prefix start with the same code point.
export function dictionaryBucket(text: string): number {
  return (text.codePointAt(0) ?? 0) % DICTIONARY_BUCKET_COUNT;
}
