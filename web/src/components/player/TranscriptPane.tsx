import { memo, useLayoutEffect, useMemo, type MouseEventHandler, type RefObject } from "react";

import type { TranscriptLineData } from "../../lib/transcriptView";
import { TranscriptLine } from "./TranscriptLine";

type TranscriptPaneProps = {
  lines: TranscriptLineData[];
  activeIdx: number;
  follow: boolean;
  dialogKey: string | null;
  containerRef: RefObject<HTMLOListElement | null>;
  onSeekLine: (start: number) => void;
  onExplainLine: (index: number, invoker: HTMLButtonElement) => void;
  /**
   * Delegated word interactions — one listener per event on the <ol>,
   * reading the word button's data attributes. Stable across renders and
   * shared by all ~5k word buttons, instead of per-button closures.
   */
  onWordOver: MouseEventHandler<HTMLOListElement>;
  onWordOut: MouseEventHandler<HTMLOListElement>;
  onWordClick: MouseEventHandler<HTMLOListElement>;
  /** Wheel/touch move — unambiguously the user. */
  onUserScroll: () => void;
  /** Every `scroll` event on the pane, ours and the user's alike. */
  onScroll: () => void;
  onResumeFollow: () => void;
};

const ROWS_PER_GROUP = 32;

type TranscriptRowsProps = Pick<
  TranscriptPaneProps,
  "lines" | "activeIdx" | "dialogKey" | "onSeekLine" | "onExplainLine"
> & {
  start: number;
  dialogLineIndex: number;
};

// Group rows without adding DOM wrappers. Only the groups containing the
// previous and next highlights (or open word) need to visit their rows.
const TranscriptRows = memo(function TranscriptRows({
  lines,
  start,
  activeIdx,
  dialogKey,
  dialogLineIndex,
  onSeekLine,
  onExplainLine,
}: TranscriptRowsProps) {
  return lines.map((line, offset) => {
    const index = start + offset;
    return (
      <TranscriptLine
        key={index}
        line={line}
        index={index}
        isActive={index === activeIdx}
        dialogKey={index === dialogLineIndex ? dialogKey : null}
        onSeek={onSeekLine}
        onExplain={onExplainLine}
      />
    );
  });
});

/**
 * Transcript scroll pane: line rows plus the auto-scroll resume button.
 * Renders a fragment — the parent provides the positioned wrapper so the
 * dictionary popover and status toast can overlay this pane.
 *
 * A real <ol> (lines are ordered) so screen readers announce position;
 * the active row carries `aria-current` plus visually-hidden text.
 * Per-tick live announcements are deliberately avoided (too chatty) —
 * screen-reader users navigate rows as a list with full seek/lookup
 * controls on each.
 *
 * Memoized: props change only when the active line, follow flag, or open
 * dialog change — not on playback ticks or hover previews — so the ~4Hz
 * time subscription and word hover never re-map the row list.
 */
export const TranscriptPane = memo(function TranscriptPane({
  lines,
  activeIdx,
  follow,
  dialogKey,
  containerRef,
  onSeekLine,
  onExplainLine,
  onWordOver,
  onWordOut,
  onWordClick,
  onUserScroll,
  onScroll,
  onResumeFollow,
}: TranscriptPaneProps) {
  const rowGroups = useMemo(() => {
    const groups: TranscriptLineData[][] = [];
    for (let start = 0; start < lines.length; start += ROWS_PER_GROUP) {
      groups.push(lines.slice(start, start + ROWS_PER_GROUP));
    }
    return groups;
  }, [lines]);
  const dialogLineIndex = dialogKey === null ? -1 : Number(dialogKey.split(":", 1)[0]);

  useLayoutEffect(() => {
    const pane = containerRef.current;
    if (!pane || !CSS.supports("content-visibility", "auto")) return;

    let width: number | undefined;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      delete pane.dataset.skipOffscreen;
      cancelAnimationFrame(frame);
      // Let the browser remember actual row heights before skipping offscreen rows.
      // Estimated heights would make deep seeks land on the wrong line.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          pane.dataset.skipOffscreen = "";
        });
      });
    });
    observer.observe(pane);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      delete pane.dataset.skipOffscreen;
    };
  }, [containerRef, lines]);

  return (
    <>
      <ol
        ref={containerRef}
        aria-label="Transcript"
        className="transcript-list h-full list-none overflow-y-auto p-3 sm:p-6"
        onWheel={onUserScroll}
        onTouchMove={onUserScroll}
        onScroll={onScroll}
        onMouseOver={onWordOver}
        onMouseOut={onWordOut}
        onClick={onWordClick}
      >
        {rowGroups.map((group, groupIndex) => {
          const start = groupIndex * ROWS_PER_GROUP;
          const contains = (index: number) => index >= start && index < start + group.length;
          const hasDialog = contains(dialogLineIndex);
          return (
            <TranscriptRows
              key={start}
              lines={group}
              start={start}
              activeIdx={contains(activeIdx) ? activeIdx : -1}
              dialogKey={hasDialog ? dialogKey : null}
              dialogLineIndex={hasDialog ? dialogLineIndex : -1}
              onSeekLine={onSeekLine}
              onExplainLine={onExplainLine}
            />
          );
        })}
      </ol>
      {!follow && (
        <button
          className="btn absolute bottom-4 left-1/2 min-h-11 -translate-x-1/2 rounded-full shadow-md"
          onClick={onResumeFollow}
        >
          ↓ Auto-scroll
        </button>
      )}
    </>
  );
});
