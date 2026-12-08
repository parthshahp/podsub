import { defaultRangeExtractor, elementScroll, useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useRef, useState, type FocusEvent } from "react";

import { touchPointerQuery } from "../lib/mediaQueries";
import { animateScrollTo } from "../lib/transcriptView";

/** Scroll positions this close to our own write count as ours. */
const SELF_SCROLL_EPSILON = 1;

// Short transcripts fit without virtualization. Keep the full list on
// desktop, where browser find can search all of the episode's text.
const VIRTUALIZE_FROM = 100;
const ESTIMATED_ROW_HEIGHT = 96;

export function useTranscriptFollow(activeIdx: number, lineCount: number, dialogIdx: number) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [virtualized] = useState(() => lineCount >= VIRTUALIZE_FROM && touchPointerQuery().matches);
  const [follow, setFollow] = useState(true);
  const [focusedIdx, setFocusedIdx] = useState(-1);
  const cancelScrollRef = useRef<(() => void) | null>(null);
  const selfScrollTopRef = useRef<number | null>(null);

  // The pane receives the current rows and height, not the mutable virtualizer.
  // eslint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLLIElement>({
    enabled: virtualized,
    count: lineCount,
    getScrollElement: () => containerRef.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: 6,
    paddingStart: 12,
    paddingEnd: 12,
    rangeExtractor: useCallback(
      (range: Parameters<typeof defaultRangeExtractor>[0]) => {
        const indices = new Set(defaultRangeExtractor(range));
        // Retain dialog invokers and nearby tab stops if focus is outside
        // the current window, so closing a dialog can return to its word.
        for (const index of [
          dialogIdx,
          ...(focusedIdx < 0 ? [] : [focusedIdx - 1, focusedIdx, focusedIdx + 1]),
        ]) {
          if (index >= 0 && index < range.count) {
            indices.add(index);
          }
        }
        return [...indices].sort((a, b) => a - b);
      },
      [dialogIdx, focusedIdx],
    ),
    scrollToFn(offset, options, instance) {
      elementScroll(offset, options, instance);
      selfScrollTopRef.current = instance.scrollElement?.scrollTop ?? null;
    },
  });

  const trackFocus = useCallback((event: FocusEvent<HTMLOListElement>) => {
    const target = event.type === "blur" ? event.relatedTarget : event.target;
    const row =
      target instanceof Element && event.currentTarget.contains(target)
        ? target.closest<HTMLElement>("[data-index]")
        : null;
    setFocusedIdx(row ? Number(row.dataset.index) : -1);
  }, []);

  useEffect(() => {
    if (!follow || activeIdx === -1) return;
    const container = containerRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(`li[data-index="${activeIdx}"]`);
    if (!el) {
      if (!virtualized) return;
      virtualizer.scrollToIndex(activeIdx, { align: "center" });
      return () => virtualizer.cancelScroll();
    }
    const { top, height } = container.getBoundingClientRect();
    const line = el.getBoundingClientRect();
    const delta = line.top + line.height / 2 - (top + height / 2);
    const target = Math.max(
      0,
      Math.min(container.scrollTop + delta, container.scrollHeight - container.clientHeight),
    );
    if (virtualized && Math.abs(target - container.scrollTop) > height) {
      virtualizer.scrollToIndex(activeIdx, { align: "center" });
      return () => virtualizer.cancelScroll();
    }
    cancelScrollRef.current = animateScrollTo(container, target, {
      // Seeks across several screens should land immediately.
      duration: Math.abs(target - container.scrollTop) > height ? 0 : undefined,
      onWrite: (top) => {
        selfScrollTopRef.current = top;
      },
    });
    return () => cancelScrollRef.current?.();
  }, [follow, activeIdx, virtualized, virtualizer]);

  /** User scrolled — stop following until they seek or resume. */
  const handleUserScroll = useCallback(() => {
    cancelScrollRef.current?.();
    virtualizer.cancelScroll();
    setFollow(false);
  }, [virtualizer]);

  /**
   * Scroll-event divert check: ignore the scrolls our own easing caused and
   * treat every other position change as the user taking over. Wheel/touch
   * already divert earlier; this catches what only fires `scroll` (the
   * native scrollbar above all). Calling it while follow is already off is
   * harmless — `setFollow(false)` is a no-op then.
   */
  const handleScrollDivert = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const own = selfScrollTopRef.current;
    if (own !== null && Math.abs(container.scrollTop - own) <= SELF_SCROLL_EPSILON) return;
    handleUserScroll();
  }, [handleUserScroll]);

  return {
    containerRef,
    follow,
    setFollow,
    handleUserScroll,
    handleScrollDivert,
    virtualRows: virtualized ? virtualizer.getVirtualItems() : null,
    virtualHeight: virtualized ? virtualizer.getTotalSize() : 0,
    measureRow: virtualizer.measureElement,
    trackFocus,
  };
}
