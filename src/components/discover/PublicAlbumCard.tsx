"use client";

import { useState } from "react";
import Link from "next/link";
import { usePlayerStore } from "@/lib/store";
import {
  publicReleaseTracksToTrackItems,
  type PublicAlbumSummary,
  type PublicReleaseSummary,
} from "@/lib/public-release";
import { stripVariantSuffix } from "@/lib/track-title";

export interface PublicAlbumCardLabels {
  albumBadge: string;
  unknownArtist: string;
  play: (title: string) => string;
  pause: (title: string) => string;
  trackCount: (count: number) => string;
}

interface PublicAlbumCardProps {
  album: PublicAlbumSummary;
  labels: PublicAlbumCardLabels;
}

export default function PublicAlbumCard({ album, labels }: PublicAlbumCardProps) {
  const [loading, setLoading] = useState(false);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const globalIsPlaying = usePlayerStore((s) => s.isPlaying);
  const setGlobalIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const playTrackFromGesture = usePlayerStore((s) => s.playTrackFromGesture);

  const displayTitle = stripVariantSuffix(album.title);
  const isActiveAlbum = currentTrack ? album.trackIds.includes(currentTrack.id) : false;
  const isPlayingAlbum = isActiveAlbum && globalIsPlaying;
  const year = album.publishedAt ? new Date(album.publishedAt).getFullYear() : null;

  async function handlePlay() {
    if (loading || album.trackCount === 0) return;

    if (isActiveAlbum) {
      setGlobalIsPlaying(!globalIsPlaying);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/discover/releases/${album.id}`, { cache: "no-store" });
      if (!res.ok) return;

      const data = await res.json();
      const release = data?.release as PublicReleaseSummary | undefined;
      if (!release || !Array.isArray(release.tracks) || release.tracks.length === 0) return;

      const albumCoverUrl = release.coverUrl ?? album.coverUrl ?? null;
      const playContext = publicReleaseTracksToTrackItems(release).map((track) => ({
        id: track.id,
        title: track.title,
        provider: track.provider,
        providerModel: track.providerModel,
        prompt: track.prompt,
        status: track.status,
        audioUrl: track.audioUrl,
        audioUrlHd: track.audioUrlHd,
        s3Key: null,
        s3KeyHd: track.s3KeyHd,
        format: track.format,
        formatHd: track.formatHd,
        duration: track.duration,
        lyrics: track.lyrics,
        lyricsTimestamps: track.lyricsTimestamps,
        createdAt: track.createdAt,
        error: track.error,
        coverUrl: albumCoverUrl ?? track.coverUrl ?? null,
        s3KeyCover: albumCoverUrl ? null : track.s3KeyCover ?? null,
        rating: track.rating ?? null,
        artistName: track.artistName ?? release.artistName,
        composerName: track.composerName ?? null,
        writerName: track.writerName ?? null,
        instrumental: track.instrumental ?? null,
        publicSource: true,
      }));

      const player = usePlayerStore.getState();
      player.setPlayContext(playContext);
      if (player.autoPlayNext) {
        player.setQueue(playContext.slice(1));
      }
      playTrackFromGesture(playContext[0]);
    } catch (error) {
      console.error("[PublicAlbumCard] play album failed", error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="group">
      <div className="relative aspect-square w-full">
        <Link
          href={`/discover/release/${album.id}`}
          className="absolute inset-0 block overflow-hidden"
          aria-label={displayTitle}
        >
          {album.coverUrl ? (
            <img
              src={album.coverUrl}
              alt={displayTitle}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-surface-2">
              <svg className="h-10 w-10 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" strokeWidth={1.5} />
                <circle cx="12" cy="12" r="3" strokeWidth={1.5} />
              </svg>
            </div>
          )}
          <div className="absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/40" />
          <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-muted backdrop-blur-sm">
            {labels.albumBadge}
          </span>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-3 pt-12 text-left">
            <p className="truncate text-sm font-semibold text-ink drop-shadow">{displayTitle}</p>
            <p className="truncate text-xs text-ink-muted">{album.artistName || labels.unknownArtist}</p>
          </div>
        </Link>

        {album.trackCount > 0 && (
          <button
            type="button"
            onClick={() => void handlePlay()}
            disabled={loading}
            aria-busy={loading}
            aria-label={
              isPlayingAlbum
                ? labels.pause(displayTitle)
                : labels.play(displayTitle)
            }
            className={`absolute bottom-3 right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-black shadow-lg transition-opacity ${
              isActiveAlbum ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            } disabled:cursor-wait`}
          >
            {loading ? (
              <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            ) : isPlayingAlbum ? (
              <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            ) : (
              <svg className="ml-0.5 h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>
        )}
      </div>
      <p className="mt-1.5 truncate text-[11px] text-ink-dim">
        {labels.trackCount(album.trackCount)}
        {year ? ` · ${year}` : ""}
      </p>
    </div>
  );
}
