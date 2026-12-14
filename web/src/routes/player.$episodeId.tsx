import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { api } from "../api";
import PageShell, { pageLoadState } from "../components/PageShell";
import { EpisodeSidebar } from "../components/player/EpisodeSidebar";
import { PlayerBar } from "../components/player/PlayerBar";
import { TranscriptEmptyState } from "../components/player/TranscriptEmptyState";
import { TranscriptSection } from "../components/player/TranscriptSection";
import { useAnkiExport } from "../hooks/useAnkiExport";
import { useEpisodeTranscript } from "../hooks/useEpisodeTranscript";
import { usePlaybackProgress } from "../hooks/usePlaybackProgress";
import { usePlayer } from "../hooks/usePlayer";
import type { EpisodeDetail } from "../types";
import { useScreenWakeLock } from "../hooks/useScreenWakeLock";
import { kebabCase } from "../lib/kebab";
import { podcastImageUrl } from "../lib/podcastImage";
import { parsePlayerSearch } from "../lib/playerNavigation";

export const Route = createFileRoute("/player/$episodeId")({
  validateSearch: parsePlayerSearch,
  loader: async ({ params: { episodeId } }) => {
    const res = await api.api.episodes[":id"].$get({ param: { id: episodeId } });
    const data = await res.json();
    if ("error" in data) throw new Error(data.error);

    return data;
  },
  ...pageLoadState("episode"),
  component: EpisodePage,
});

function EpisodePage() {
  const initial = Route.useLoaderData();
  return <EpisodePlayer key={initial.episode.id} initial={initial} />;
}

function EpisodePlayer({ initial }: { initial: EpisodeDetail }) {
  const { t } = Route.useSearch();
  const {
    state,
    transcript,
    transcriptError,
    retryTranscript,
    postError,
    starting,
    downloadTranscript,
  } = useEpisodeTranscript(initial);
  const { podcast, episode, hasTranscript, transcribeStatus, transcribeError } = state;
  const slug = kebabCase(podcast.title);
  const {
    audioElement,
    audioRef,
    current,
    duration,
    play,
    togglePlay,
    seek,
    subscribeToTime,
    getTime,
  } = usePlayer();
  const playing = current?.id === episode.id;

  // Supply lock-screen / system media controls with the active episode.
  // Keep metadata while paused; clear it when this player leaves the page.
  useEffect(() => {
    if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;

    const metadata = new MediaMetadata({
      title: episode.title,
      artist: podcast.title,
      album: podcast.title,
      artwork: podcast.imageUrl
        ? [
            {
              src: new URL(podcastImageUrl(podcast.id, 512), window.location.href).href,
              type: "image/jpeg",
            },
          ]
        : [],
    });
    navigator.mediaSession.metadata = metadata;

    return () => {
      if (navigator.mediaSession.metadata === metadata) {
        navigator.mediaSession.metadata = null;
      }
    };
  }, [episode.id, episode.title, podcast.id, podcast.title, podcast.imageUrl]);

  // Keep the screen awake while audio is playing so the transcript stays
  // readable without taps; released automatically on pause/unmount.
  useScreenWakeLock(playing);

  // Persist resume position server-side; `ended` auto-archives (= played).
  usePlaybackProgress({ episode, playing, duration, audioRef, subscribeToTime, getTime });

  // Memoized so TranscriptLine's memo() holds across playback ticks.
  const lines = useMemo(() => transcript?.lines ?? [], [transcript]);
  const words = useMemo(() => transcript?.words ?? [], [transcript]);
  const max = duration || episode.durationSec || 0;

  const anki = useAnkiExport({ podcast, episode, playing, slug, lines, words });
  const { syncAnki } = anki;

  // Registered by TranscriptSection; bar seeks resume auto-follow through it.
  const resumeFollowRef = useRef<(() => void) | null>(null);

  // Stable callbacks so the memoized bar/section never invalidate.
  const handleToggle = useCallback(() => {
    togglePlay(episode);
  }, [togglePlay, episode]);

  const handleSeek = useCallback(
    (t: number) => {
      seek(t);
      resumeFollowRef.current?.();
    },
    [seek],
  );

  const handleSync = useCallback(() => {
    void syncAnki();
  }, [syncAnki]);

  // Load once per episode/timestamp navigation, not on loader revalidation.
  // Browsers may reject autoplay; the ordinary Play button remains available.
  const episodeRef = useRef(episode);
  episodeRef.current = episode;
  useEffect(() => {
    play(episodeRef.current, t);
    resumeFollowRef.current?.();
  }, [episode.id, t, play]);

  // Stacked on narrow screens (compact header → transcript → player bar)
  // so the transcript and player bar stay reachable one-handed; the
  // viewport-locked column keeps the player bar visible without scrolling.
  //
  // Render isolation: this page never subscribes to playback time or hover.
  // PlayerBar subscribes to the raw time (ticks alone); TranscriptSection
  // subscribes to the derived active-line index (re-renders only when the
  // highlighted line changes) and owns hover/dialog state. Playback and
  // hover therefore never re-render this page, the sidebar, or each other.
  return (
    <div className="player-viewport flex min-h-0 flex-col overflow-hidden">
      {audioElement}
      <PageShell className="flex min-h-0 flex-1 flex-col md:flex-row">
        <EpisodeSidebar podcast={podcast} episode={episode} slug={slug} />

        {transcript ? (
          <TranscriptSection
            key={episode.id}
            episode={episode}
            lines={lines}
            togglePlay={togglePlay}
            seek={seek}
            subscribeToTime={subscribeToTime}
            getTime={getTime}
            ankiStatus={anki.status}
            ankiConnected={anki.ankiConnected}
            sendingWord={anki.sendingWord}
            exportWord={anki.exportWord}
            resumeFollowRef={resumeFollowRef}
          />
        ) : hasTranscript ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4">
            {transcriptError ? (
              <>
                <p role="alert" className="text-sm text-error">
                  {transcriptError}
                </p>
                <button type="button" className="btn btn-sm" onClick={retryTranscript}>
                  Retry transcript
                </button>
              </>
            ) : (
              <p role="status" className="text-sm text-base-content/60">
                Loading transcript…
              </p>
            )}
          </div>
        ) : (
          <TranscriptEmptyState
            transcribeStatus={transcribeStatus}
            transcribeError={transcribeError}
            postError={postError}
            starting={starting}
            onDownload={() => void downloadTranscript()}
          />
        )}
      </PageShell>

      <PlayerBar
        episode={episode}
        playing={playing}
        max={max}
        ankiConnected={anki.ankiConnected}
        syncing={anki.syncing}
        subscribeToTime={subscribeToTime}
        getTime={getTime}
        onToggle={handleToggle}
        onSeek={handleSeek}
        onSync={handleSync}
      />
    </div>
  );
}
