import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import type { ExplanationModel } from "@podsub/schemas";

import { usePlaybackShortcuts } from "../../hooks/usePlaybackShortcuts";
import { useTranscriptFollow } from "../../hooks/useTranscriptFollow";
import { useWordHover } from "../../hooks/useWordHover";
import { KnownVocabularyContext, useKnownVocabulary } from "../../hooks/useKnownVocabulary";
import type { ExportStatus, WordSelection } from "../../hooks/useAnkiExport";
import { isHanText } from "../../lib/dictionary";
import { warmDictionaryWorker } from "../../lib/dictionaryClient";
import { findActiveLineIndex, type TranscriptLineData } from "../../lib/transcriptView";
import type { Episode } from "../../types";
import type { WordHoverInfo } from "../WordSpans";
import { DefinitionPopover } from "../DefinitionPopover";
import { TranscriptPane } from "./TranscriptPane";
import { PlaybackStatus } from "./PlaybackStatus";
import { LineExplanationDialog } from "./LineExplanationDialog";
import { loadExplanationModel } from "../../lib/explanationSettings";
import {
  getVocabularyUnderlines,
  subscribeToVocabularyUnderlines,
} from "../../lib/ankiVocabularySettings";
import { markVocabularyWord } from "../../lib/vocabulary";
import { hasFinePointer } from "../../lib/mediaQueries";
import { wasPointerInput } from "../../lib/motionInput";

type TranscriptSectionProps = {
  episode: Episode;
  lines: TranscriptLineData[];
  togglePlay: (e: Episode) => void;
  seek: (t: number) => void;
  subscribeToTime: (cb: () => void) => () => void;
  getTime: () => number;
  ankiStatus: ExportStatus | null;
  ankiConnected: boolean;
  sendingWord: string | null;
  exportWord: (sel: WordSelection) => Promise<boolean>;
  /**
   * Follow lives in this section, but the PlayerBar (a sibling) also seeks.
   * The page wires bar seeks through this ref so dragging the slider
   * resumes auto-follow without lifting follow state (and its renders)
   * back up to the page.
   */
  resumeFollowRef: RefObject<(() => void) | null>;
};

/**
 * Transcript subtree: owns everything that updates during playback or hover
 * (active line, auto-follow, hover preview, dialog) so those states never
 * re-render the page, sidebar, or player bar.
 *
 * - activeIdx derives from the shared time store via useSyncExternalStore:
 *   the snapshot is a line number, so this section re-renders only when the
 *   highlighted line actually changes — not on every ~4Hz tick.
 * - hover/dialog state lives here too: hovering a word re-renders only this
 *   section (pane memo bails for rows, popover updates), never the page.
 */
export const TranscriptSection = memo(function TranscriptSection({
  episode,
  lines,
  togglePlay,
  seek,
  subscribeToTime,
  getTime,
  ankiStatus,
  ankiConnected,
  sendingWord,
  exportWord,
  resumeFollowRef,
}: TranscriptSectionProps) {
  // Snapshot is the line index (a stable number) — Object.is bails out on
  // the vast majority of time notifications.
  const activeIdx = useSyncExternalStore(subscribeToTime, () =>
    findActiveLineIndex(lines, getTime()),
  );

  const hasHanText = useMemo(() => lines.some((line) => isHanText(line.text)), [lines]);
  const vocabulary = useKnownVocabulary(hasHanText);
  const underlines = useSyncExternalStore(subscribeToVocabularyUnderlines, getVocabularyUnderlines);

  // Start the worker during idle time so a tap can immediately request its bucket.
  useEffect(() => {
    if (hasHanText) return warmDictionaryWorker();
  }, [hasHanText]);

  const {
    hoveredWord,
    dialogWord,
    dialogKey,
    handleWordEnter,
    handleWordLeave,
    hideHoveredWord,
    keepHover,
    openWord,
    closeDialog,
    refreshDialogRect,
  } = useWordHover();
  // Activated dialog takes precedence over the hover preview.
  const activeWord = dialogWord ?? hoveredWord;

  const [explanation, setExplanation] = useState<{
    index: number;
    line: TranscriptLineData;
    model: ExplanationModel;
    invoker: HTMLButtonElement;
  } | null>(null);
  const {
    containerRef,
    follow,
    setFollow,
    handleUserScroll,
    handleScrollDivert,
    virtualRows,
    virtualHeight,
    measureRow,
    trackFocus,
  } = useTranscriptFollow(
    activeIdx,
    lines.length,
    dialogWord?.lineIndex ?? explanation?.index ?? -1,
  );

  // Let sibling seeks (player bar slider, shortcuts elsewhere) resume follow.
  useEffect(() => {
    resumeFollowRef.current = () => setFollow(true);
    return () => {
      resumeFollowRef.current = null;
    };
  }, [setFollow, resumeFollowRef]);

  usePlaybackShortcuts({ episode, lines, activeIdx, togglePlay, seek, setFollow });

  const [vocabularyStatus, setVocabularyStatus] = useState<
    (ExportStatus & { word: string; message: string }) | null
  >(null);
  const vocabularyTimer = useRef<number | undefined>(undefined);
  const saveWord = useCallback(async (word: string, known: boolean, pointerTriggered: boolean) => {
    let kind: ExportStatus["kind"] = "success";
    let message = `Marked “${word}” ${known ? "known" : "unknown"}.`;
    try {
      await markVocabularyWord(word, known);
    } catch {
      kind = "error";
      message = `Couldn’t save vocabulary status for “${word}”.`;
    }
    window.clearTimeout(vocabularyTimer.current);
    setVocabularyStatus({ word, kind, message, pointerTriggered });
    vocabularyTimer.current = window.setTimeout(() => setVocabularyStatus(null), 4000);
  }, []);
  useEffect(() => () => window.clearTimeout(vocabularyTimer.current), []);

  const dialogText = dialogWord?.word;
  useEffect(() => {
    if (!hasHanText || explanation) return;
    function handleVocabularyShortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      const key = event.key.toLowerCase();
      if (key !== "k" && key !== "u") return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable], [role='textbox']")) return;

      const pane = containerRef.current;
      const hovered = hasFinePointer()
        ? pane?.querySelector<HTMLElement>("[data-word-btn]:hover")
        : null;
      const focused = target?.closest<HTMLElement>("[data-word-btn]");
      const word =
        dialogText ??
        hovered?.dataset.word ??
        (focused && pane?.contains(focused) ? focused.dataset.word : undefined);
      if (!word) return;
      event.preventDefault();
      void saveWord(word, key === "k", false);
    }
    window.addEventListener("keydown", handleVocabularyShortcut);
    return () => window.removeEventListener("keydown", handleVocabularyShortcut);
  }, [containerRef, dialogText, explanation, hasHanText, saveWord]);

  // Ref mirror of lines for the delegated word handlers below — reading
  // the ref keeps those three callbacks stable forever instead of
  // re-creating them (and invalidating the pane memo) per render.
  const linesRef = useRef(lines);
  linesRef.current = lines;

  const handleExplainLine = useCallback(
    (index: number, invoker: HTMLButtonElement) => {
      const line = linesRef.current[index];
      if (!line) return;
      closeDialog();
      hideHoveredWord();
      setFollow(false);
      setExplanation({ index, line, model: loadExplanationModel(), invoker });
    },
    [closeDialog, hideHoveredWord, setFollow],
  );
  const handleExplanationClose = useCallback(() => setExplanation(null), []);

  /** Nearest word button for an event target, if the event hit one. */
  const wordButtonFrom = (target: EventTarget | null): HTMLElement | null =>
    target instanceof HTMLElement ? target.closest("[data-word-btn]") : null;

  const wordInfoFrom = (btn: HTMLElement): WordHoverInfo => {
    const lineIndex = Number(btn.dataset.lineIndex);
    return {
      word: btn.dataset.word ?? "",
      lineText: linesRef.current[lineIndex]?.text ?? "",
      start: Number(btn.dataset.start),
      lineIndex,
      el: btn,
    };
  };

  // mouseover/out bubble (unlike mouseenter/leave), so one pair on the
  // <ol> covers all ~5k words. relatedTarget checks give enter/leave
  // semantics: moves within the same button are ignored.
  const handleWordOver = useCallback(
    (e: React.MouseEvent<HTMLOListElement>) => {
      const to = wordButtonFrom(e.target);
      if (!to) return;
      const from =
        e.relatedTarget instanceof HTMLElement ? e.relatedTarget.closest("[data-word-btn]") : null;
      if (from === to) return;
      handleWordEnter(wordInfoFrom(to));
    },
    [handleWordEnter],
  );

  const handleWordOut = useCallback(
    (e: React.MouseEvent<HTMLOListElement>) => {
      const from = wordButtonFrom(e.target);
      if (!from) return;
      const to =
        e.relatedTarget instanceof HTMLElement ? e.relatedTarget.closest("[data-word-btn]") : null;
      if (to === from) return;
      handleWordLeave();
    },
    [handleWordLeave],
  );

  // Clicks bubble from word buttons (open the dialog) and rows (seek);
  // the row's own handler ignores clicks inside buttons, so no conflict.
  const handleWordClick = useCallback(
    (e: React.MouseEvent<HTMLOListElement>) => {
      const btn = wordButtonFrom(e.target);
      if (!btn) return;
      // Cancel an in-flight scroll and update the follow flag in the same commit.
      handleUserScroll();
      openWord(wordInfoFrom(btn));
    },
    [handleUserScroll, openWord],
  );

  // Stable per-row callback so TranscriptLine's memo() isn't defeated.
  const handleSeekLine = useCallback(
    (start: number) => {
      seek(start);
      setFollow(true);
    },
    [seek, setFollow],
  );

  // The dialog captures its word's rect at open time — keep it anchored
  // when the pane scrolls and pause auto-follow while open so playback
  // doesn't scroll the line away from under the popover. The same handler
  // diverts follow for scrolls we didn't cause ourselves (a scrollbar drag
  // fires `scroll` but never `wheel`).
  const handlePaneScroll = useCallback(() => {
    hideHoveredWord();
    refreshDialogRect();
    handleScrollDivert();
  }, [hideHoveredWord, refreshDialogRect, handleScrollDivert]);

  const handleResumeFollow = useCallback(() => {
    setFollow(true);
  }, [setFollow]);

  // Stable popover callbacks — inline arrows here would re-render the
  // popover on every active-line change.
  const handlePopoverClose = useCallback(() => {
    if (dialogWord) closeDialog();
    else hideHoveredWord();
  }, [dialogWord, closeDialog, hideHoveredWord]);

  const handleExportWord = useCallback(
    (sel: WordSelection) => {
      void exportWord(sel).then((added) => {
        if (added) {
          if (dialogWord) closeDialog();
          else hideHoveredWord();
        }
      });
    },
    [exportWord, dialogWord, closeDialog, hideHoveredWord],
  );

  const handleMarkWord = useCallback(
    (word: string, known: boolean) => void saveWord(word, known, wasPointerInput()),
    [saveWord],
  );
  const dialogStatus =
    dialogWord && vocabularyStatus?.word === dialogWord.word ? vocabularyStatus : null;
  const dialogVocabularyKey = dialogText?.normalize("NFC");
  const dialogKnown = dialogVocabularyKey && vocabulary?.words.has(dialogVocabularyKey);
  const dialogUnknown = dialogVocabularyKey && vocabulary?.unknownWords.has(dialogVocabularyKey);

  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      <KnownVocabularyContext value={underlines ? vocabulary : null}>
        <TranscriptPane
          lines={lines}
          activeIdx={activeIdx}
          follow={follow}
          dialogKey={dialogKey}
          containerRef={containerRef}
          virtualRows={virtualRows}
          virtualHeight={virtualHeight}
          measureRow={measureRow}
          trackFocus={trackFocus}
          onSeekLine={handleSeekLine}
          onExplainLine={handleExplainLine}
          onWordOver={handleWordOver}
          onWordOut={handleWordOut}
          onWordClick={handleWordClick}
          onUserScroll={handleUserScroll}
          onScroll={handlePaneScroll}
          onResumeFollow={handleResumeFollow}
        />
      </KnownVocabularyContext>
      {explanation && (
        <LineExplanationDialog
          episodeId={episode.id}
          lineIndex={explanation.index}
          text={explanation.line.text}
          start={explanation.line.start}
          model={explanation.model}
          invoker={explanation.invoker}
          onClose={handleExplanationClose}
        />
      )}
      {activeWord && (
        <DefinitionPopover
          hover={activeWord}
          dialog={dialogWord != null}
          invoker={dialogWord?.invoker}
          onClose={handlePopoverClose}
          onKeep={keepHover}
          onLeave={handleWordLeave}
          onAnki={ankiConnected ? handleExportWord : undefined}
          ankiSending={sendingWord === activeWord.word}
          onMarkWord={handleMarkWord}
          wordKnown={dialogKnown ? true : dialogUnknown ? false : undefined}
          vocabularyStatus={dialogStatus}
        />
      )}
      <PlaybackStatus status={(dialogStatus ? null : vocabularyStatus) ?? ankiStatus} />
    </div>
  );
});
