import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { WordMatch } from "../lib/dictionary";
import { lookupDefinition } from "../lib/dictionaryClient";
import { wasPointerInput } from "../lib/motionInput";
import { PlusIcon } from "./icons";
import "./DefinitionPopover.css";

export type HoveredWord = {
  word: string;
  lineText: string;
  start: number;
  /** Transcript line index the word was hovered in (for sentence/audio). */
  lineIndex: number;
  /** Viewport anchor for the desktop card; the mobile sheet has no anchor. */
  rect: DOMRect | null;
};

const WIDTH = 320;
const GAP = 8;
/** Estimated max popover height, used to decide whether to flip above. */
const PREVIEW_HEIGHT = 260;
const DIALOG_HEIGHT = 365;
const VIEWPORT_MARGIN = 12;

type Props = {
  hover: HoveredWord;
  /** Opened via click/tap/keyboard (owns focus) vs. transient hover preview. */
  dialog: boolean;
  /** Invoking word element — outside taps on it don't dismiss. */
  invoker?: HTMLElement | null;
  /** Dismiss the dialog (Esc, close button, outside tap). */
  onClose: () => void;
  /** Pointer moved onto the popover — keep it open. */
  onKeep: () => void;
  /** Pointer left the popover — schedule the same hide as leaving the word. */
  onLeave: () => void;
  /** Present when Anki is configured — sends the hovered word's card. */
  onAnki?: (sel: { word: string; pinyin: string; definition: string; lineIndex: number }) => void;
  ankiSending?: boolean;
  onMarkWord: (word: string, known: boolean) => void;
  wordKnown?: boolean;
  vocabularyStatus: { kind: "error" | "success"; message: string } | null;
};

/**
 * Dictionary card for a Chinese word: word · pinyin · definitions from the
 * lazily-loaded CC-CEDICT dictionary. A native modal sheet on touch and an
 * anchored card on desktop, where only activation takes focus.
 *
 * Memoized: the parent section re-renders on playback line changes, but
 * the popover only rebuilds when its own word or callbacks change.
 */
export const DefinitionPopover = memo(function DefinitionPopover({
  hover,
  dialog,
  invoker,
  onClose,
  onKeep,
  onLeave,
  onAnki,
  ankiSending,
  onMarkWord,
  wordKnown,
  vocabularyStatus,
}: Props) {
  const { word, lineText, start, rect } = hover;
  const [result, setResult] = useState<{
    word: string;
    lineText: string;
    start: number;
    match: WordMatch | null | "error";
  }>();
  const match =
    result?.word === word && result.lineText === lineText && result.start === start
      ? result.match
      : undefined;
  const rootRef = useRef<HTMLDivElement | HTMLDialogElement | null>(null);
  const setRoot = useCallback((element: HTMLDivElement | HTMLDialogElement | null) => {
    rootRef.current = element;
  }, []);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const sheet = dialog && rect === null;
  const Container = sheet ? "dialog" : "div";
  const finishDismiss = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
    // Release native inertness before the parent restores focus to the word.
    if (rootRef.current instanceof HTMLDialogElement) rootRef.current.close();
    onClose();
  }, [onClose]);
  const dismiss = useCallback(() => {
    const element = rootRef.current;
    if (!sheet || !element || !wasPointerInput()) {
      finishDismiss();
      return;
    }
    if (closeTimer.current !== undefined) return;
    // Keep the native modal in the top layer while it slides out.
    element.dataset.closing = "";
    // Fallback if the transition is interrupted or the browser skips its event.
    closeTimer.current = window.setTimeout(finishDismiss, 200);
  }, [sheet, finishDismiss]);

  // Native modal behavior supplies focus containment, background inertness
  // and a top-layer backdrop without trapping desktop hover previews.
  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!(element instanceof HTMLDialogElement)) {
      if (dialog) closeRef.current?.focus({ preventScroll: true });
      return;
    }
    // The close button is the first focusable element; showModal focuses it.
    element.showModal();
    return () => {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = undefined;
      if (!element.open) return;
      element.close();
      // Anki success closes via the parent rather than the dismiss button.
      // Restore focus after modal inertness is gone for that path too.
      if (invoker?.isConnected) invoker.focus({ preventScroll: true });
    };
  }, [dialog, sheet, invoker]);

  useEffect(() => {
    let cancelled = false;
    const update = (match: WordMatch | null | "error") => {
      if (!cancelled) setResult({ word, lineText, start, match });
    };
    const lookup = () => {
      void lookupDefinition({ word, lineText, start }).then(update, () => update("error"));
    };
    let timer: number | undefined;
    // React can run a tap's effects before paint. Start the touch lookup in
    // a task after the first rendering opportunity, even when the worker is cold.
    const frame = sheet
      ? requestAnimationFrame(() => {
          timer = window.setTimeout(lookup, 0);
        })
      : undefined;
    if (!sheet) lookup();
    return () => {
      cancelled = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [word, lineText, start, sheet]);

  // The native sheet handles Escape through its cancel event.
  useEffect(() => {
    if (sheet) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        dismiss();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sheet, dismiss]);

  // Desktop uses an outside pointer listener; the sheet has its own backdrop.
  useEffect(() => {
    if (!dialog || sheet) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node | null;
      if (target && rootRef.current?.contains(target)) return;
      if (target && invoker && invoker.contains(target)) return;
      dismiss();
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [dialog, sheet, invoker, dismiss]);

  const found = match && match !== "error" ? match : null;

  return (
    <Container
      ref={setRoot}
      id="dictionary-dialog"
      role="dialog"
      aria-modal={sheet ? "true" : "false"}
      aria-label={`Definition of ${found?.word ?? word}`}
      className={
        sheet
          ? "dictionary-sheet border border-base-300 bg-base-100 text-base text-base-content shadow-xl"
          : "fixed z-30 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-base-300 bg-base-100 p-3 text-sm shadow-lg"
      }
      style={rect ? anchoredStyle(rect, dialog ? DIALOG_HEIGHT : PREVIEW_HEIGHT) : undefined}
      onCancel={
        sheet
          ? (event) => {
              event.preventDefault();
              finishDismiss();
            }
          : undefined
      }
      onTransitionEnd={
        sheet
          ? (event) => {
              if (
                closeTimer.current !== undefined &&
                event.target === event.currentTarget &&
                event.propertyName === "opacity" &&
                !event.pseudoElement
              ) {
                finishDismiss();
              }
            }
          : undefined
      }
      onClick={
        sheet
          ? (event) => {
              if (event.target !== event.currentTarget) return;
              const rect = event.currentTarget.getBoundingClientRect();
              if (
                event.clientY < rect.top ||
                event.clientY > rect.bottom ||
                event.clientX < rect.left ||
                event.clientX > rect.right
              )
                dismiss();
            }
          : undefined
      }
      onMouseEnter={onKeep}
      onMouseLeave={onLeave}
    >
      {sheet && (
        <div aria-hidden="true" className="mx-auto mb-5 h-1 w-10 rounded-full bg-base-300" />
      )}
      <button
        ref={closeRef}
        type="button"
        onClick={dismiss}
        aria-label="Close definition"
        className="btn btn-ghost btn-xs btn-circle absolute top-1 right-1 min-h-11 min-w-11 md:min-h-8 md:min-w-8"
      >
        <span aria-hidden="true" className="text-base leading-none">
          ×
        </span>
      </button>
      <div className="flex items-baseline justify-between gap-2 pr-8">
        <span className={sheet ? "text-2xl font-semibold" : "text-base font-medium"}>
          {found?.word ?? word}
        </span>
        {found &&
          (found.entries.length === 1 ? (
            <span className="truncate text-xs text-primary/80">{found.entries[0]?.pinyin}</span>
          ) : (
            <span className="text-xs text-base-content/40">{found.entries.length} entries</span>
          ))}
      </div>
      {dialog && (
        <div className="mt-3 border-t border-base-300 pt-3">
          {found && found.word !== word && (
            <p className="mb-2 text-xs text-base-content/70">Transcript word: {word}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-sm min-h-11 md:min-h-0"
              aria-pressed={wordKnown === true}
              onClick={() => onMarkWord(word, true)}
            >
              Mark known
            </button>
            <button
              type="button"
              className="btn btn-sm min-h-11 md:min-h-0"
              aria-pressed={wordKnown === false}
              onClick={() => onMarkWord(word, false)}
            >
              Mark unknown
            </button>
          </div>
          <p
            role="status"
            className={`mt-1 min-h-4 text-xs ${vocabularyStatus?.kind === "error" ? "text-error" : "text-success"}`}
          >
            {vocabularyStatus?.message}
          </p>
        </div>
      )}
      <div className={sheet ? "mt-4 min-h-14" : "mt-1.5"}>
        {match === "error" ? (
          <p className="text-error">Dictionary failed to load.</p>
        ) : match === undefined ? (
          <p className="text-sm text-base-content/50" role="status">
            Loading definition…
          </p>
        ) : match === null ? (
          <p className="text-base-content/50">No definition found</p>
        ) : (
          <>
            <div
              className={
                sheet
                  ? "max-h-[45dvh] space-y-3 overflow-y-auto overscroll-contain"
                  : "max-h-52 space-y-1.5 overflow-y-auto"
              }
            >
              {match.entries.map((entry, i) => (
                <div key={i}>
                  {match.entries.length > 1 && (
                    <p className="text-xs text-primary/80">{entry.pinyin}</p>
                  )}
                  <ul
                    className={
                      sheet
                        ? "list-inside list-disc space-y-2 leading-relaxed text-base-content/80 marker:text-base-content/30"
                        : "list-inside list-disc space-y-0.5 text-[13px] leading-snug text-base-content/80 marker:text-base-content/30"
                    }
                  >
                    {entry.definitions.map((def, j) => (
                      <li key={j}>{def}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-[10px] text-base-content/40">CC-CEDICT · CC BY-SA 4.0</p>
              {onAnki && (
                <button
                  className="btn btn-primary btn-sm min-h-11 rounded-full md:min-h-0"
                  disabled={ankiSending}
                  onClick={() => {
                    const pinyin = [...new Set(match.entries.map((entry) => entry.pinyin))].join(
                      " / ",
                    );
                    const definition = match.entries
                      .map((entry) => entry.definitions.join("/"))
                      .join(" / ");
                    onAnki({ word: match.word, pinyin, definition, lineIndex: hover.lineIndex });
                  }}
                >
                  {ankiSending ? (
                    <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                  ) : (
                    <PlusIcon className="h-3 w-3" />
                  )}
                  Anki
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Container>
  );
});

function anchoredStyle(rect: DOMRect, estimatedHeight: number) {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = Math.min(WIDTH, viewportWidth - VIEWPORT_MARGIN * 2);
  const left = Math.min(
    Math.max(rect.left - (width - rect.width) / 2, VIEWPORT_MARGIN),
    Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN),
  );
  const above = rect.top - GAP - VIEWPORT_MARGIN;
  const below = viewportHeight - rect.bottom - GAP - VIEWPORT_MARGIN;
  const flip = below < estimatedHeight && above > below;
  return {
    left,
    width,
    maxHeight: Math.max(0, flip ? above : below),
    ...(flip ? { bottom: viewportHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
  };
}
