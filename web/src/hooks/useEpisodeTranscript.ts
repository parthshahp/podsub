import { startTransition, useCallback, useEffect, useState } from "react";

import { api } from "../api";
import { requestTranscription } from "../lib/transcribe";
import type { EpisodeDetail, Transcript } from "../types";

/** Load saved transcripts independently of playback and poll ongoing jobs. */
export function useEpisodeTranscript(initial: EpisodeDetail) {
  const [state, setState] = useState(initial);
  const { episode, hasTranscript, transcribeStatus } = state;
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [postError, setPostError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const transcribing = transcribeStatus === "queued" || transcribeStatus === "running";

  useEffect(() => {
    if (!hasTranscript) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await api.api.episodes[":id"].transcript.$get(
          { param: { id: episode.id } },
          { init: { signal: controller.signal } },
        );
        const data = await response.json();
        if ("error" in data) throw new Error(data.error);
        if (!controller.signal.aborted) startTransition(() => setTranscript(data));
      } catch (error) {
        if (!controller.signal.aborted) {
          setTranscriptError(error instanceof Error ? error.message : "Failed to load transcript.");
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [hasTranscript, episode.id, attempt]);

  function retryTranscript() {
    setTranscriptError(null);
    setAttempt((previous) => previous + 1);
  }

  useEffect(() => {
    if (hasTranscript || !transcribing) return;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const response = await api.api.episodes[":id"].$get(
          { param: { id: episode.id } },
          { init: { signal: controller.signal } },
        );
        const data = await response.json();
        if (!controller.signal.aborted && !("error" in data)) setState(data);
      } catch {
        // Transient network error — the next poll retries.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 5000);
      }
    };
    let timer = window.setTimeout(poll, 5000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [hasTranscript, transcribing, episode.id]);

  // POST returns 202 once registered; polling drives the UI from there.
  const downloadTranscript = useCallback(async () => {
    setPostError(null);
    setStarting(true);
    try {
      await requestTranscription(episode.id);
      setState((prev) => ({
        ...prev,
        transcribeStatus: "running" as const,
        transcribeError: null,
      }));
    } catch (err) {
      setPostError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  }, [episode.id]);

  return {
    state,
    transcript,
    transcriptError,
    retryTranscript,
    postError,
    starting,
    downloadTranscript,
  };
}
