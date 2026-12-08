/** Chinese word segmentation, with a per-character fallback on older browsers. */

export type TextSegment = {
  text: string;
  /** True when ICU classifies this as a word (vs. punctuation/whitespace). */
  wordLike: boolean;
  /** Char offset of the segment within the input text. */
  start: number;
};

let segmenter: Intl.Segmenter | undefined;

function getSegmenter(): Intl.Segmenter | undefined {
  if (typeof Intl.Segmenter === "function") {
    segmenter ??= new Intl.Segmenter("zh", { granularity: "word" });
  }
  return segmenter;
}

function segmentHanCharacters(text: string): TextSegment[] {
  // Match whole code points while keeping UTF-16 offsets for dictionary lookup.
  return Array.from(text.matchAll(/(\p{Script=Han})|[^\p{Script=Han}]+/gu), (match) => ({
    text: match[0],
    wordLike: match[1] !== undefined,
    start: match.index,
  }));
}

// Reuse segments for repeated lines.
const cache = new Map<string, TextSegment[]>();
const CACHE_LIMIT = 5000;

export function segmentLine(text: string): TextSegment[] {
  const hit = cache.get(text);
  if (hit) return hit;

  const tokenizer = getSegmenter();
  const segments = tokenizer
    ? Array.from(tokenizer.segment(text), ({ segment, index, isWordLike }) => ({
        text: segment,
        wordLike: isWordLike ?? false,
        start: index,
      }))
    : segmentHanCharacters(text);

  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(text, segments);
  return segments;
}
