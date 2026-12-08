import type { VirtualItem } from "@tanstack/react-virtual";
import { memo, useMemo } from "react";
import type { FocusEventHandler, MouseEventHandler, RefCallback, RefObject } from "react";

import type { TranscriptLineData } from "../../lib/transcriptView";
import { TranscriptLine } from "./TranscriptLine";

type TranscriptPaneProps = {
  lines: TranscriptLineData[];
  activeIdx: number;
  follow: boolean;
  dialogKey: string | null;
  containerRef: RefObject<HTMLDivElement | null>;
  virtualRows: VirtualItem[] | null;
  virtualHeight: number;
  measureRow: RefCallback<HTMLLIElement>;
  trackFocus: FocusEventHandler<HTMLOListElement>;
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
  virtualRows,
  virtualHeight,
  measureRow,
  trackFocus,
  onSeekLine,
  onExplainLine,
  onWordOver,
  onWordOut,
  onWordClick,
  onUserScroll,
  onScroll,
  onResumeFollow,
}: TranscriptPaneProps) {
  const isVirtual = virtualRows != null;
  const rowGroups = useMemo(() => {
    if (isVirtual) return [];
    const groups: TranscriptLineData[][] = [];
    for (let start = 0; start < lines.length; start += ROWS_PER_GROUP) {
      groups.push(lines.slice(start, start + ROWS_PER_GROUP));
    }
    return groups;
  }, [isVirtual, lines]);
  const dialogLineIndex = dialogKey === null ? -1 : Number(dialogKey.split(":", 1)[0]);

  return (
    <>
      <div
        ref={containerRef}
        className={`transcript-scroll h-full overflow-y-auto ${virtualRows ? "[overflow-anchor:none]" : ""}`}
        onWheel={onUserScroll}
        onTouchMove={onUserScroll}
        onScroll={onScroll}
      >
        <ol
          role="list"
          aria-label="Transcript"
          className={`transcript-list list-none ${virtualRows ? "relative" : "p-3 sm:p-6"}`}
          style={virtualRows ? { height: virtualHeight } : undefined}
          onFocus={virtualRows ? trackFocus : undefined}
          onBlur={virtualRows ? trackFocus : undefined}
          onMouseOver={onWordOver}
          onMouseOut={onWordOut}
          onClick={onWordClick}
        >
          {virtualRows
            ? virtualRows.map(({ index, start }) => (
                <TranscriptLine
                  key={index}
                  line={lines[index]!}
                  index={index}
                  isActive={index === activeIdx}
                  dialogKey={index === dialogLineIndex ? dialogKey : null}
                  onSeek={onSeekLine}
                  onExplain={onExplainLine}
                  virtualStart={start}
                  totalRows={lines.length}
                  measureRow={measureRow}
                />
              ))
            : rowGroups.map((group, groupIndex) => {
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
      </div>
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
