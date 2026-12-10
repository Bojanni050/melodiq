"use client";

import { useEffect, useState } from "react";
import { useSWRConfig } from "swr";
import { usePlayerStore } from "@/lib/store";
import { isLyricsTaskSubmission, parseLyrics } from "@/lib/parse-lyrics";
import type { TrackDetailTrack } from "./types";

// Owns the "shadow" copy of the track that self-heals via polling: time-coded
// lyrics sync (TCL) and cover art generation both complete asynchronously
// after the initial track load, so this hook keeps re-fetching until either
// resolves, updating local state, the player store, and the SWR track list
// in lockstep.
export function useTrackDetailSync(
  initialTrack: TrackDetailTrack,
  onTrackUpdated?: (track: TrackDetailTrack) => void,
) {
  const { mutate } = useSWRConfig();
  const [localTrack, setLocalTrack] = useState(initialTrack);

  useEffect(() => {
    // The list ships only a presence flag for the timings blob, so a fresh list
    // snapshot carries no timings. Keep what this hook already hydrated for the
    // same track: throwing it away restarts the TCL polling loop on every list
    // refresh.
    setLocalTrack((prev) =>
      prev.id === initialTrack.id
        ? {
            ...initialTrack,
            lyricsTimestamps: initialTrack.lyricsTimestamps ?? prev.lyricsTimestamps,
            translatedLyrics: initialTrack.translatedLyrics ?? prev.translatedLyrics,
          }
        : initialTrack
    );
  }, [initialTrack]);

  // The track list omits the translatedLyrics body but still sends
  // translatedLanguage, so a saved translation is detectable from the list and
  // its text is fetched once, here, when the panel opens. Public/discover
  // tracks simply 404 on this endpoint and keep whatever they were given.
  useEffect(() => {
    if (!localTrack.translatedLanguage || localTrack.translatedLyrics) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/tracks/${localTrack.id}`);
        if (!res.ok || !active) return;
        const full = await res.json();
        if (!active || !full?.translatedLyrics) return;
        setLocalTrack((prev) => ({ ...prev, translatedLyrics: full.translatedLyrics }));
      } catch {
        // non-fatal: the translation toggle just stays hidden
      }
    })();
    return () => { active = false; };
  }, [localTrack.id, localTrack.translatedLanguage, localTrack.translatedLyrics]);

  // The list ships only a presence flag for the timings blob. Fetch the body
  // once, whatever the provider: the polling loop below only covers
  // poyo/apimart tracks with vocals, but a TCL alignment can exist for any
  // track, and without this it would show as plain uncoded lyrics forever.
  useEffect(() => {
    if (!localTrack.hasLyricsTimestamps || localTrack.lyricsTimestamps) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/tracks/${localTrack.id}`);
        if (!res.ok || !active) return;
        const full = await res.json();
        if (!active || typeof full?.lyricsTimestamps !== "string") return;
        setLocalTrack((prev) =>
          prev.id === full.id ? { ...prev, lyricsTimestamps: full.lyricsTimestamps } : prev
        );
        usePlayerStore.getState().syncTrackSnapshots([full]);
      } catch {
        // non-fatal: the panel shows the lyrics without timings
      }
    })();
    return () => { active = false; };
  }, [localTrack.id, localTrack.hasLyricsTimestamps, localTrack.lyricsTimestamps]);

  // central self-healing polling loop
  useEffect(() => {
    if (localTrack.status !== "done" || (localTrack.provider !== "poyo" && localTrack.provider !== "apimart") || localTrack.instrumental) return;

    const hasTimings = localTrack.lyricsTimestamps && !isLyricsTaskSubmission(localTrack.lyricsTimestamps)
      ? parseLyrics(localTrack.lyrics, localTrack.lyricsTimestamps).some((line) => line.startTime >= 0)
      : false;

    // We only poll if it has NO timings, OR if it's currently a task submission receipt
    const needsPolling = !hasTimings || isLyricsTaskSubmission(localTrack.lyricsTimestamps);
    if (!needsPolling) return;

    console.log(`[TCL-Sync] central TrackDetail started polling for track ${localTrack.id}`);

    let pollCount = 0;
    const maxPolls = 15; // 15 polls * 5 seconds = 75 seconds max
    let active = true;
    let timerId: ReturnType<typeof setTimeout>;

    const poll = async () => {
      if (!active) return;
      try {
        const res = await fetch(`/api/tracks/${localTrack.id}`);
        if (!res.ok) return;
        const updatedTrack = await res.json();

        if (!active) return;

        if (updatedTrack && updatedTrack.lyricsTimestamps !== localTrack.lyricsTimestamps) {
          const updatedHasTimings = updatedTrack.lyricsTimestamps && !isLyricsTaskSubmission(updatedTrack.lyricsTimestamps)
            ? parseLyrics(updatedTrack.lyrics, updatedTrack.lyricsTimestamps).some((line) => line.startTime >= 0)
            : false;

          console.log(`[TCL-Sync] central TrackDetail fetched update. Has Timings: ${updatedHasTimings}`);

          // Update local state instantly so user sees it right away
          setLocalTrack(updatedTrack);

          // Update player store instantly so playing track keeps tracking lyrics
          usePlayerStore.getState().syncTrackSnapshots([updatedTrack]);

          // Update SWR global list so other lists are reactively aware
          void mutate("/api/tracks");

          // If we finally got real timings, stop polling
          if (updatedHasTimings) {
            console.log(`[TCL-Sync] central TrackDetail polling finished successfully for track ${localTrack.id}`);
            return;
          }
        }
      } catch (err: any) {
        console.error(`[TCL-Sync] central TrackDetail polling error:`, err?.message ?? err);
      }

      pollCount++;
      if (pollCount < maxPolls && active) {
        timerId = setTimeout(poll, 5000);
      } else if (pollCount >= maxPolls) {
        console.log(`[TCL-Sync] central TrackDetail stopped polling: hit max retries for track ${localTrack.id}`);
      }
    };

    // The list no longer ships the timings body, so a track that does have them
    // looks timingless on first paint. Ask right away instead of two seconds
    // later; a track without timings simply falls back to the old cadence.
    timerId = setTimeout(poll, localTrack.hasLyricsTimestamps ? 0 : 2000);

    return () => {
      active = false;
      clearTimeout(timerId);
    };
  }, [localTrack.id, localTrack.lyricsTimestamps, localTrack.hasLyricsTimestamps, mutate]);

  // Poll for cover art when track has none yet
  useEffect(() => {
    if (localTrack.coverUrl || localTrack.s3KeyCover) return;
    if (localTrack.status !== "done") return;

    let active = true;
    let pollCount = 0;
    const maxPolls = 24; // 24 × 5s = 2 minutes
    let timerId: ReturnType<typeof setTimeout>;

    const poll = async () => {
      if (!active) return;
      try {
        const res = await fetch(`/api/tracks/${localTrack.id}`);
        if (!res.ok) return;
        const updated = await res.json();
        if (!active) return;
        if (updated?.coverUrl || updated?.s3KeyCover) {
          setLocalTrack(updated);
          onTrackUpdated?.(updated);
          usePlayerStore.getState().syncTrackSnapshots([updated]);
          void mutate("/api/tracks");
          return;
        }
      } catch {}
      pollCount++;
      if (pollCount < maxPolls && active) timerId = setTimeout(poll, 5000);
    };

    timerId = setTimeout(poll, 3000);
    return () => { active = false; clearTimeout(timerId); };
  }, [localTrack.id, localTrack.coverUrl, localTrack.s3KeyCover, localTrack.status, onTrackUpdated, mutate]);

  return { track: localTrack, setLocalTrack, mutate };
}
