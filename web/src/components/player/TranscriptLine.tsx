import { memo, type RefCallback } from "react";

import { formatClock } from "../../lib/format";
import { hasFinePointer } from "../../lib/mediaQueries";
import type { TranscriptLineData } from "../../lib/transcriptView";
import { WordSpans } from "../WordSpans";
import { SparklesIcon } from "../icons";

type TranscriptLineProps = {
  line: TranscriptLineData;
  index: number;
  isActive: boolean;
  virtualStart?: number;
  totalRows?: number;
  measureRow?: RefCallback<HTMLLIElement>;
  /** `${lineIndex}:${start}` key of the word whose dialog is open, if any. */
  dialogKey?: string | null;
  onSeek: (start: number) => void;
  onExplain: (index: number, invoker: HTMLButtonElement) => void;
};

/**
 * One transcript row (<li> of the parent <ol>), memoized; callers must
 * pass stable callbacks/props.
 *
 * Seeking: the timestamp is a real button with a machine-readable
 * `dateTime`, and on hover-capable pointers clicking anywhere on the row
 * (outside a button) seeks too. On touch the row itself never seeks — a
 * missed word tap must not lose your place. Dictionary word buttons are
 * siblings — never nested — so each is independently reachable by
 * keyboard, mouse, and touch. Word hover/activation is handled by
 * delegated listeners on the parent <ol>, not per-row callbacks.
 */
export const TranscriptLine = memo(function TranscriptLine({
  line,
  index,
  isActive,
  virtualStart,
  totalRows,
  measureRow,
  dialogKey,
  onSeek,
  onExplain,
}: TranscriptLineProps) {
  const timeLabel = formatClock(line.start);
  return (
    <li
      ref={measureRow}
      data-index={index}
      aria-posinset={totalRows === undefined ? undefined : index + 1}
      aria-setsize={totalRows}
      style={
        virtualStart === undefined ? undefined : { transform: `translateY(${virtualStart}px)` }
      }
      aria-current={isActive ? true : undefined}
      className={`${virtualStart !== undefined ? "absolute inset-x-3 top-0 sm:inset-x-6" : ""} group flex cursor-pointer items-start gap-1 rounded-md px-2 py-2 text-[18px] leading-[2] md:py-1.5 md:leading-relaxed [@media(hover:none)]:cursor-default ${
        isActive ? "bg-primary/30 shadow-[inset_3px_0_0_var(--color-primary)]" : "hover:bg-base-200"
      }`}
      onClick={(e) => {
        // Buttons in the row handle themselves; anything else seeks — but
        // only where hover exists (desktop). On touch, tapping line text
        // must never seek, or a missed word tap loses your place; the
        // timestamp button is the seek affordance there.
        if ((e.target as HTMLElement).closest("button")) return;
        if (!hasFinePointer()) return;
        onSeek(line.start);
      }}
    >
      <button
        type="button"
        onClick={() => onSeek(line.start)}
        aria-label={`Seek to ${timeLabel}`}
        title={`Seek to ${timeLabel}`}
        className="inline-flex min-h-11 shrink-0 items-center rounded px-1 text-xs text-base-content/60 tabular-nums select-none md:min-h-0 md:py-0.5"
      >
        <time dateTime={`PT${line.start}S`}>{timeLabel}</time>
      </button>
      <span className="min-w-0 flex-1">
        <WordSpans
          text={line.text}
          tokens={line.tokens}
          lineIndex={index}
          expandedKey={dialogKey}
        />
      </span>
      <button
        type="button"
        onClick={(event) => onExplain(index, event.currentTarget)}
        aria-label={`Translate and explain line at ${timeLabel}`}
        aria-haspopup="dialog"
        title="Translate & explain"
        className="btn btn-ghost min-h-11 min-w-11 shrink-0 px-2 text-xs text-base-content/60 active:scale-[0.97] md:min-h-8 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within:opacity-100"
      >
        <SparklesIcon className="h-5 w-5" />
      </button>
      {isActive && <span className="sr-only"> (current line)</span>}
    </li>
  );
});
