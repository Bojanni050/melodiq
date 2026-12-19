"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Sidebar from "@/components/Sidebar";
import DiscoverTrackOptionsMenu from "@/components/discover/DiscoverTrackOptionsMenu";
import PublicAlbumCard from "@/components/discover/PublicAlbumCard";
import TrackDetail, { type TrackDetailTrack } from "@/components/TrackDetail";
import { type PublicAlbumSummary } from "@/lib/public-release";
import ResizablePanel from "@/components/studio/ResizablePanel";
import { formatDuration } from "@/lib/track-utils";
import { stripVariantSuffix } from "@/lib/track-title";
import { usePlayerStore, useReleaseStore, useSidebarStore, useUserStore } from "@/lib/store";
import { withCdn } from "@/lib/cdn-client";
import { useTrackDetailsPanel } from "@/hooks/useTrackDetailsPanel";
import { useT } from "@/hooks/useT";

interface PublicTrack {
  id: string;
  title: string;
  artistName: string | null;
  composerName: string | null;
  writerName: string | null;
  coverUrl: string | null;
  hasCoverProxy: boolean;
  duration: number | null;
  totalPlays: number;
  instrumental: boolean;
  publishDate: string | null;
  lyrics: string | null;
  lyricsTimestamps: string | null;
  prompt: string | null;
}

interface PublicPlaylist {
  id: string;
  name: string;
  description: string | null;
  trackCount: number;
  coverUrl: string | null;
}

interface MyTrack {
  id: string;
  title: string | null;
  prompt: string;
  provider: string;
  providerModel: string;
  status: string;
  audioUrl: string | null;
  audioUrlHd: string | null;
  format: string | null;
  formatHd: string | null;
  s3Key: string | null;
  s3KeyHd: string | null;
  duration: number | null;
  lyrics: string | null;
  lyricsTimestamps: string | null;
  createdAt: string;
  error: string | null;
  coverUrl: string | null;
  s3KeyCover: string | null;
  artistName: string | null;
  instrumental: boolean | null;
  playCount: number | null;
  rating: string | null;
}

export default function DiscoverPage() {
  const t = useT();
  const [authChecked, setAuthChecked] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [published, setPublished] = useState<PublicTrack[]>([]);
  const [trending, setTrending] = useState<PublicTrack[]>([]);
  const [publishedPlaylists, setPublishedPlaylists] = useState<PublicPlaylist[]>([]);
  const [publishedAlbums, setPublishedAlbums] = useState<PublicAlbumSummary[]>([]);
  const [albumsLoading, setAlbumsLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [myTracks, setMyTracks] = useState<MyTrack[]>([]);
  const [myTracksLoading, setMyTracksLoading] = useState(true);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const globalIsPlaying = usePlayerStore((s) => s.isPlaying);
  const setGlobalIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const playTrackFromGesture = usePlayerStore((s) => s.playTrackFromGesture);
  const rightPanelWidth = usePlayerStore((s) => s.rightPanelWidth);
  const setRightPanelWidth = usePlayerStore((s) => s.setRightPanelWidth);
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const isQHD = useSidebarStore((s) => s.isQHD);
  const isDesktop = useSidebarStore((s) => s.isDesktop);
  const user = useUserStore((s) => s.user);
  const loadUser = useUserStore((s) => s.loadUser);
  const loadReleases = useReleaseStore((s) => s.loadReleases);

  const isAdmin = user?.role === "admin";
  const isListener = user?.role === "listener";
  const showOwnerSections = isLoggedIn && !isListener;

  useEffect(() => {
    if (!user) void loadUser();
  }, [user, loadUser]);

  useEffect(() => {
    if (isLoggedIn) void loadReleases();
  }, [isLoggedIn, loadReleases]);

  useEffect(() => {
    let active = true;
    async function checkAuth() {
      try {
        const res = await fetch("/api/auth/me");
        if (active) {
          setIsLoggedIn(res.ok);
          if (res.ok) void loadUser();
        }
      } catch {
        if (active) setIsLoggedIn(false);
      } finally {
        if (active) setAuthChecked(true);
      }
    }
    checkAuth();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function fetchFeed() {
      const res = await fetch("/api/discover");
      if (!active) return;
      if (res.ok) {
        const data = await res.json();
        setPublished(data.published || []);
        setTrending(data.trending || []);
      }
      setLoading(false);
    }
    fetchFeed();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function fetchPlaylists() {
      const res = await fetch("/api/discover/playlists", { cache: "no-store" });
      if (!active) return;
      if (res.ok) {
        const data = await res.json();
        setPublishedPlaylists(data.playlists || []);
      }
    }
    fetchPlaylists();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function fetchAlbums() {
      try {
        const res = await fetch("/api/discover/albums", { cache: "no-store" });
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setPublishedAlbums(Array.isArray(data.albums) ? data.albums : []);
        }
      } finally {
        if (active) setAlbumsLoading(false);
      }
    }
    fetchAlbums();
    return () => {
      active = false;
    };
  }, []);

  async function patchDiscoverPlaylists(body: Record<string, unknown>) {
    const res = await fetch("/api/discover/playlists", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.ok;
  }

  async function handleMovePlaylist(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= publishedPlaylists.length) return;
    const previous = publishedPlaylists;
    const next = [...previous];
    [next[index], next[target]] = [next[target], next[index]];
    setPublishedPlaylists(next);
    const ok = await patchDiscoverPlaylists({ action: "reorder", ids: next.map((p) => p.id) });
    if (!ok) setPublishedPlaylists(previous);
  }

  async function handleUnpublishPlaylist(id: string) {
    const previous = publishedPlaylists;
    setPublishedPlaylists(previous.filter((p) => p.id !== id));
    const ok = await patchDiscoverPlaylists({ action: "unpublish", id });
    if (!ok) setPublishedPlaylists(previous);
  }

  useEffect(() => {
    if (!authChecked || !isLoggedIn) {
      setMyTracksLoading(false);
      return;
    }
    let active = true;
    async function fetchMyTracks() {
      try {
        const res = await fetch("/api/tracks?status=done", { cache: "no-store" });
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setMyTracks(Array.isArray(data.tracks) ? data.tracks : []);
        }
      } finally {
        if (active) setMyTracksLoading(false);
      }
    }
    fetchMyTracks();
    return () => {
      active = false;
    };
  }, [authChecked, isLoggedIn]);

  useEffect(() => {
    document.documentElement.style.setProperty("--right-panel-width", `${rightPanelWidth}px`);
  }, [rightPanelWidth]);

  const setShowTrackDetailsPanel = usePlayerStore((s) => s.setShowTrackDetailsPanel);
  useEffect(() => {
    if (isLoggedIn) setShowTrackDetailsPanel(true);
  }, [isLoggedIn, setShowTrackDetailsPanel]);

  const totalTrackCount = myTracks.length;
  const topPlayedTracks = [...myTracks]
    .filter((track) => track.status === "done")
    .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0))
    .slice(0, 10);
  const recentTracks = [...myTracks]
    .filter((track) => track.status === "done")
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 10);

  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  const tracksThisWeek = myTracks.filter(
    (track) => now - new Date(track.createdAt).getTime() <= 7 * DAY_MS
  ).length;
  const tracksThisMonth = myTracks.filter(
    (track) => now - new Date(track.createdAt).getTime() <= 30 * DAY_MS
  ).length;

  function myTrackCoverSrc(track: MyTrack) {
    return track.coverUrl || (track.s3KeyCover ? `/api/tracks/${track.id}/cover` : null);
  }

  function mapMyTrackToDetail(track: MyTrack): TrackDetailTrack {
    return {
      id: track.id,
      title: stripVariantSuffix(track.title),
      provider: track.provider,
      providerModel: track.providerModel,
      prompt: track.prompt,
      lyrics: track.lyrics,
      lyricsTimestamps: track.lyricsTimestamps,
      status: track.status as "pending" | "generating" | "done" | "failed",
      audioUrl: track.audioUrl,
      audioUrlHd: track.audioUrlHd,
      format: track.format,
      formatHd: track.formatHd,
      duration: track.duration,
      createdAt: track.createdAt,
      error: track.error,
      s3KeyHd: track.s3KeyHd,
      coverUrl: myTrackCoverSrc(track),
      s3KeyCover: track.s3KeyCover,
      rating: track.rating,
      instrumental: track.instrumental,
      artistName: track.artistName,
    };
  }

  // Combined so the shared panel hook can follow the now-playing track
  // regardless of which section (own tracks vs. published) it came from.
  const combinedTracksForDetails = useMemo<TrackDetailTrack[]>(
    () => [...myTracks.map(mapMyTrackToDetail), ...published.map(mapPublicTrackToDetail), ...trending.map(mapPublicTrackToDetail)],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myTracks, published, trending]
  );

  const {
    selectedTrack,
    showTrackDetailsPanel,
    openTrackDetails,
    closeTrackDetails,
  } = useTrackDetailsPanel<TrackDetailTrack>(combinedTracksForDetails);

  function handlePlayMyTrack(track: MyTrack) {
    openTrackDetails(mapMyTrackToDetail(track));

    if (currentTrack?.id === track.id) {
      setGlobalIsPlaying(!globalIsPlaying);
      return;
    }
    playTrackFromGesture({
      id: track.id,
      title: stripVariantSuffix(track.title),
      provider: track.provider,
      providerModel: track.providerModel,
      prompt: track.prompt,
      status: track.status as "pending" | "generating" | "done" | "failed",
      audioUrl: track.audioUrl,
      audioUrlHd: track.audioUrlHd,
      s3Key: track.s3Key,
      s3KeyHd: track.s3KeyHd,
      format: track.format,
      formatHd: track.formatHd,
      duration: track.duration,
      lyrics: track.lyrics,
      lyricsTimestamps: track.lyricsTimestamps,
      createdAt: track.createdAt,
      error: track.error,
      coverUrl: myTrackCoverSrc(track),
      s3KeyCover: track.s3KeyCover,
      artistName: track.artistName,
      instrumental: track.instrumental,
      playCount: track.playCount,
      rating: track.rating,
    });
  }

  function handleDetailPlay(url: string) {
    if (!selectedTrack) return;
    const track = myTracks.find((t) => t.id === selectedTrack.id);
    if (!track) return;
    if (currentTrack?.id === track.id) {
      setGlobalIsPlaying(!globalIsPlaying);
      return;
    }
    playTrackFromGesture({
      id: track.id,
      title: stripVariantSuffix(track.title),
      provider: track.provider,
      providerModel: track.providerModel,
      prompt: track.prompt,
      status: track.status as "pending" | "generating" | "done" | "failed",
      audioUrl: url,
      audioUrlHd: track.audioUrlHd,
      s3Key: track.s3Key,
      s3KeyHd: track.s3KeyHd,
      format: track.format,
      formatHd: track.formatHd,
      duration: track.duration,
      lyrics: track.lyrics,
      lyricsTimestamps: track.lyricsTimestamps,
      createdAt: track.createdAt,
      error: track.error,
      coverUrl: myTrackCoverSrc(track),
      s3KeyCover: track.s3KeyCover,
      artistName: track.artistName,
      instrumental: track.instrumental,
      playCount: track.playCount,
      rating: track.rating,
    });
  }

  function handleDownloadTrack(url: string, hd: boolean) {
    const a = document.createElement("a");
    a.href = url;
    const fmt = hd
      ? (selectedTrack?.formatHd ?? selectedTrack?.format ?? "mp3")
      : (selectedTrack?.format ?? "mp3");
    a.download = `${selectedTrack?.title || "track"}${hd ? "_hd" : ""}.${fmt}`;
    a.click();
  }

  function MyTrackCard({ track }: { track: MyTrack }) {
    const cover = myTrackCoverSrc(track);
    const isPlaying = currentTrack?.id === track.id && globalIsPlaying;
    const displayTitle = stripVariantSuffix(track.title);
    return (
      <div className="group relative aspect-square w-full">
        <button
          type="button"
          onClick={() => openTrackDetails(mapMyTrackToDetail(track))}
          className="absolute inset-0 block overflow-hidden text-left"
          aria-label={displayTitle || "Track"}
        >
          {cover ? (
            <img src={cover} alt={displayTitle || "Track"} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-surface-2">
              <svg className="h-8 w-8 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-2v13M9 19a3 3 0 11-6 0 3 3 0 016 0zM21 17a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
          )}
          <div className="absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/40" />
          {/* Title / artist / meta overlay, bottom-left */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-3 pt-12 text-left">
            <p className="truncate text-sm font-semibold text-ink drop-shadow">{displayTitle || track.prompt.substring(0, 40)}</p>
            <p className="truncate text-xs text-ink-muted">{track.artistName || t("releases.unknownArtist")}</p>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-ink-dim">
              {formatDuration(track.duration)} · {t("discover.plays", { count: (track.playCount ?? 0).toLocaleString() })}
            </p>
          </div>
        </button>

        {/* Play button, bottom-right on hover */}
        <button
          type="button"
          onClick={() => handlePlayMyTrack(track)}
          aria-label={isPlaying ? t("discover.pause", { title: displayTitle }) : t("discover.play", { title: displayTitle })}
          className={`absolute bottom-3 right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-black shadow-lg transition-opacity ${
            isPlaying ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          {isPlaying ? (
            <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          ) : (
            <svg className="ml-0.5 h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>

        <DiscoverTrackOptionsMenu trackId={track.id} />
      </div>
    );
  }

  function coverSrc(track: PublicTrack) {
    const url = track.coverUrl;
    if (url && (url.startsWith("http") || url.startsWith("/"))) return url;
    if (track.hasCoverProxy) return withCdn(`/api/discover/${track.id}/cover`);
    return null;
  }

  function mapPublicTrackToDetail(track: PublicTrack): TrackDetailTrack {
    return {
      id: track.id,
      title: stripVariantSuffix(track.title),
      provider: "discover",
      providerModel: "discover",
      prompt: track.prompt ?? "",
      lyrics: track.lyrics,
      lyricsTimestamps: track.lyricsTimestamps,
      status: "done",
      audioUrl: null,
      audioUrlHd: null,
      format: null,
      formatHd: null,
      duration: track.duration,
      createdAt: new Date().toISOString(),
      error: null,
      s3KeyHd: null,
      coverUrl: coverSrc(track),
      s3KeyCover: null,
      artistName: track.artistName,
      composerName: track.composerName,
      writerName: track.writerName,
      instrumental: track.instrumental,
    };
  }

  function handlePlay(track: PublicTrack) {
    openTrackDetails(mapPublicTrackToDetail(track));

    if (currentTrack?.id === track.id) {
      setGlobalIsPlaying(!globalIsPlaying);
      return;
    }
    playTrackFromGesture({
      id: track.id,
      title: stripVariantSuffix(track.title),
      provider: "discover",
      providerModel: "discover",
      prompt: track.prompt ?? "",
      status: "done",
      audioUrl: null,
      audioUrlHd: null,
      s3Key: null,
      s3KeyHd: null,
      format: null,
      formatHd: null,
      duration: track.duration,
      lyrics: track.lyrics,
      lyricsTimestamps: track.lyricsTimestamps,
      createdAt: new Date().toISOString(),
      error: null,
      coverUrl: coverSrc(track),
      s3KeyCover: null,
      artistName: track.artistName,
      composerName: track.composerName,
      writerName: track.writerName,
      instrumental: track.instrumental,
      publicSource: true,
    });
  }

  function TrackCard({ track }: { track: PublicTrack }) {
    const cover = coverSrc(track);
    const isPlaying = currentTrack?.id === track.id && globalIsPlaying;
    const displayTitle = stripVariantSuffix(track.title);
    return (
      <div className="group relative aspect-square w-full">
        <Link
          href={`/discover/track/${track.id}`}
          className="absolute inset-0 block overflow-hidden"
          aria-label={displayTitle}
        >
          {cover ? (
            <img src={cover} alt={displayTitle} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-surface-2">
              <svg className="h-8 w-8 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-2v13M9 19a3 3 0 11-6 0 3 3 0 016 0zM21 17a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
          )}
          <div className="absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/40" />
          {/* Title / artist / meta overlay, bottom-left */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-3 pt-12 text-left">
            <p className="truncate text-sm font-semibold text-ink drop-shadow">{displayTitle}</p>
            <p className="truncate text-xs text-ink-muted">{track.artistName || t("releases.unknownArtist")}</p>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-ink-dim">
              {formatDuration(track.duration)} · {t("discover.plays", { count: track.totalPlays.toLocaleString() })}
            </p>
          </div>
        </Link>

        {/* Play button, bottom-right on hover */}
        <button
          type="button"
          onClick={() => handlePlay(track)}
          aria-label={isPlaying ? t("discover.pause", { title: displayTitle }) : t("discover.play", { title: displayTitle })}
          className={`absolute bottom-3 right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-black shadow-lg transition-opacity ${
            isPlaying ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          {isPlaying ? (
            <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          ) : (
            <svg className="ml-0.5 h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>

        <DiscoverTrackOptionsMenu trackId={track.id} />
      </div>
    );
  }

  return (
    <div className="bg-canvas text-ink h-screen overflow-hidden">
      <Sidebar credits={null} />
      <div
        className="h-[calc(100vh-var(--player-height)-var(--non-admin-header-height,0px))] flex"
        style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}
      >
      <main className="flex-1 min-w-0 overflow-y-auto px-4 py-6 sm:px-8">

        <div className="space-y-8 pb-16">
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-ink-dim">{t("discover.overview")}</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Discover</h1>
            <p className="mt-1 text-sm text-ink/55">{t("discover.subtitle")}</p>
          </div>

          {showOwnerSections && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold">{t("discover.yourTracks")}</h2>
                {!myTracksLoading && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-line bg-white/5 px-3 py-1 text-xs text-ink-dim">
                      {t("discover.generatedCount", { count: totalTrackCount })}
                    </span>
                    <span className="rounded-full border border-line bg-white/5 px-3 py-1 text-xs text-ink-dim">
                      {t("discover.thisWeekCount", { count: tracksThisWeek })}
                    </span>
                    <span className="rounded-full border border-line bg-white/5 px-3 py-1 text-xs text-ink-dim">
                      {t("discover.thisMonthCount", { count: tracksThisMonth })}
                    </span>
                  </div>
                )}
              </div>
              {myTracksLoading ? (
                <p className="text-sm text-ink-dim">{t("library.loading")}</p>
              ) : topPlayedTracks.length > 0 ? (
                <>
                  <p className="text-xs text-ink-dim">{t("discover.topMostPlayed", { count: topPlayedTracks.length })}</p>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,300px))] gap-3">
                    {topPlayedTracks.map((track) => (
                      <MyTrackCard key={track.id} track={track} />
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-sm text-ink-dim">
                  {t("discover.noTracksYetPrefix")}<Link href="/studio" className="text-accent hover:underline">{t("nav.music")}</Link>{t("discover.noTracksYetSuffix")}
                </p>
              )}
            </section>
          )}

          {showOwnerSections && recentTracks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">{t("discover.recentlyGenerated")}</h2>
                <Link href="/library" className="text-xs text-ink-dim hover:text-ink-muted transition-colors">
                  {t("discover.viewAll")}
                </Link>
              </div>
              <p className="text-xs text-ink-dim">
                {t("discover.yourLatestTracks", { count: recentTracks.length, tracksWord: recentTracks.length === 1 ? t("releases.track") : t("releases.tracks") })}
              </p>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,300px))] gap-3">
                {recentTracks.map((track) => (
                  <MyTrackCard key={track.id} track={track} />
                ))}
              </div>
            </section>
          )}

          {loading ? (
            <p className="text-sm text-ink-dim">{t("library.loading")}</p>
          ) : (
            <>
              <section className="space-y-3">
                <h2 className="text-base font-semibold">{t("discover.currentTrends")}</h2>
                {trending.length > 0 ? (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,300px))] gap-3">
                    {trending.map((track) => (
                      <TrackCard key={track.id} track={track} />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-ink-dim">{t("discover.nothingTrending")}</p>
                )}
              </section>

              {publishedPlaylists.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-base font-semibold">{t("discover.publishedPlaylists")}</h2>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,300px))] gap-3">
                    {publishedPlaylists.map((playlist, index) => (
                      <div key={playlist.id} className="relative">
                      <Link
                        href={`/discover/playlist/${playlist.id}`}
                        className="flex flex-col gap-1.5"
                      >
                        <div className="relative aspect-square w-full overflow-hidden ">
                          {playlist.coverUrl ? (
                            <img
                              src={playlist.coverUrl}
                              alt={playlist.name}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-surface-2">
                              <svg className="h-10 w-10 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-2v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM3 13l6-1.5M3 13v-2l6-1.5" />
                              </svg>
                            </div>
                          )}
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-3 pt-12 text-left">
                            <p className="truncate text-sm font-semibold text-ink drop-shadow">{playlist.name}</p>
                            {playlist.description && (
                              <p className="truncate text-xs text-ink-muted">{playlist.description}</p>
                            )}
                          </div>
                        </div>
                        <p className="text-[11px] text-ink-dim">
                          {playlist.trackCount} {playlist.trackCount === 1 ? t("releases.track") : t("releases.tracks")}
                        </p>
                      </Link>
                      {isAdmin && (
                        <div className="absolute right-2 top-2 flex gap-1">
                          <button
                            type="button"
                            onClick={() => void handleMovePlaylist(index, -1)}
                            disabled={index === 0}
                            title={t("discover.movePlaylistUp")}
                            aria-label={t("discover.movePlaylistUp")}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-ink/85 transition-colors hover:bg-black/85 disabled:opacity-30"
                          >
                            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMovePlaylist(index, 1)}
                            disabled={index === publishedPlaylists.length - 1}
                            title={t("discover.movePlaylistDown")}
                            aria-label={t("discover.movePlaylistDown")}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-ink/85 transition-colors hover:bg-black/85 disabled:opacity-30"
                          >
                            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUnpublishPlaylist(playlist.id)}
                            title={t("discover.unpublishPlaylist")}
                            aria-label={t("discover.unpublishPlaylist")}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-ink/85 transition-colors hover:bg-red-600/80"
                          >
                            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                          </button>
                        </div>
                      )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">{t("discover.publishedAlbums")}</h2>
                  <Link href="/discover/releases?type=album" className="text-xs text-ink-dim hover:text-ink-muted transition-colors">
                    {t("discover.viewAll")}
                  </Link>
                </div>
                {albumsLoading ? (
                  <p className="text-sm text-ink-dim">{t("albums.loading")}</p>
                ) : publishedAlbums.length > 0 ? (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,300px))] gap-3">
                    {publishedAlbums.map((album) => (
                      <PublicAlbumCard
                        key={album.id}
                        album={album}
                        labels={{
                          albumBadge: t("discover.albumBadge"),
                          unknownArtist: t("releases.unknownArtist"),
                          play: (title) => t("discover.play", { title }),
                          pause: (title) => t("discover.pause", { title }),
                          trackCount: (count) =>
                            `${count} ${count === 1 ? t("releases.track") : t("releases.tracks")}`,
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-ink-dim">{t("discover.noPublishedAlbumsYet")}</p>
                )}
              </section>

              <section className="space-y-3">
                <h2 className="text-base font-semibold">{t("discover.publishedTracks")}</h2>
                {published.length > 0 ? (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,300px))] gap-3">
                    {published.map((track) => (
                      <TrackCard key={track.id} track={track} />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-ink-dim">{t("discover.noPublishedTracksYet")}</p>
                )}
              </section>
            </>
          )}
        </div>
      </main>

      {isLoggedIn && (
        <ResizablePanel show={showTrackDetailsPanel} width={rightPanelWidth} setWidth={setRightPanelWidth}>
          <div className="h-full overflow-y-auto pb-4">
            {selectedTrack ? (
              <TrackDetail
                mode="sidebar"
                readOnly
                track={selectedTrack}
                onClose={closeTrackDetails}
                onPlay={handleDetailPlay}
                onDownload={handleDownloadTrack}
              />
            ) : (
              <div className="h-full px-5 py-6 text-ink-dim">
                <h3 className="text-sm font-medium text-ink-muted">{t("common.trackDetails")}</h3>
                <p className="text-sm mt-3">{t("discover.trackDetailsHint")}</p>
              </div>
            )}
          </div>
        </ResizablePanel>
      )}
      </div>
    </div>
  );
}
