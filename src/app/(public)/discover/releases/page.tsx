"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Sidebar from "@/components/Sidebar";
import { useAuthStatus } from "@/hooks/useAuthStatus";
import TrackCard from "@/components/tracks/TrackCard";
import TrackDetail from "@/components/TrackDetail";
import ArtistLink from "@/components/artist/ArtistLink";
import ResizablePanel from "@/components/studio/ResizablePanel";
import { usePlayerStore, usePlaylistStore, useSidebarStore, useUserStore } from "@/lib/store";
import { formatTotalDuration } from "@/lib/track-utils";
import { useSmartBack } from "@/lib/smart-back";
import { useTrackDetailsPanel } from "@/hooks/useTrackDetailsPanel";
import { useJumpToCurrentTrack } from "@/hooks/useJumpToCurrentTrack";
import JumpToCurrentTrackButton from "@/components/tracks/JumpToCurrentTrackButton";
import { publicReleaseTracksToTrackItems, type PublicReleaseSummary } from "@/lib/public-release";
import type { TrackItem } from "@/components/tracks/types";

type TypeFilter = "all" | "single" | "ep" | "album";
type SortOrder = "date" | "title";

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: "all", label: "All types" },
  { value: "single", label: "Singles" },
  { value: "ep", label: "EPs" },
  { value: "album", label: "Albums" },
];

// useSmartBack() reads useSearchParams(); unlike the dynamic-segment discover
// pages, this static route needs its own Suspense boundary or the build-time
// prerender fails.
export default function DiscoverReleasesPage() {
  return (
    <Suspense fallback={null}>
      <DiscoverReleasesPageInner />
    </Suspense>
  );
}

function DiscoverReleasesPageInner() {
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const isQHD = useSidebarStore((s) => s.isQHD);
  const isDesktop = useSidebarStore((s) => s.isDesktop);
  const user = useUserStore((s) => s.user);
  const loadUser = useUserStore((s) => s.loadUser);
  const isListener = user?.role === "listener" || user?.role == null;
  const { checked: authChecked, isLoggedIn } = useAuthStatus();
  const backTarget = useSmartBack({ href: "/discover", label: "Back to Discover" });

  const searchParams = useSearchParams();

  const [releases, setReleases] = useState<PublicReleaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(() => {
    const type = searchParams.get("type");
    return type === "single" || type === "ep" || type === "album" ? type : "all";
  });
  const [sortOrder, setSortOrder] = useState<SortOrder>("date");

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  // The cover play button mirrors TrackCard's thumbnail: white glyph revealed
  // on hover, pinned open with a pause glyph while this release is playing.
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const setIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const rightPanelWidth = usePlayerStore((s) => s.rightPanelWidth);
  const setRightPanelWidth = usePlayerStore((s) => s.setRightPanelWidth);
  const { playlists, addTrackToPlaylist, loadPlaylists } = usePlaylistStore();

  useEffect(() => {
    if (!user) void loadUser();
  }, [user, loadUser]);

  useEffect(() => {
    let active = true;
    async function fetchReleases() {
      try {
        const res = await fetch("/api/discover/releases");
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setReleases(Array.isArray(data.releases) ? data.releases : []);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    fetchReleases();
    void loadPlaylists();
    return () => {
      active = false;
    };
  }, [loadPlaylists]);

  useEffect(() => {
    document.documentElement.style.setProperty("--right-panel-width", `${rightPanelWidth}px`);
  }, [rightPanelWidth]);

  const displayedReleases = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = releases.filter((release) => {
      if (typeFilter !== "all" && release.type !== typeFilter) return false;
      if (!needle) return true;
      if (release.title.toLowerCase().includes(needle)) return true;
      if ((release.artistName ?? "").toLowerCase().includes(needle)) return true;
      return release.tracks.some((track) => (track.title ?? "").toLowerCase().includes(needle));
    });
    const sorted = [...filtered];
    if (sortOrder === "title") {
      sorted.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      sorted.sort((a, b) => {
        const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
        const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
        return bTime - aTime;
      });
    }
    return sorted;
  }, [releases, query, typeFilter, sortOrder]);

  // Each release's tracks, keyed by release id, plus a flat pool of every
  // track across every displayed release — the shared details panel and
  // "which release is this track from" lookups both need the flat pool.
  const trackItemsByRelease = useMemo(() => {
    const map = new Map<string, TrackItem[]>();
    displayedReleases.forEach((release) => {
      map.set(release.id, publicReleaseTracksToTrackItems(release));
    });
    return map;
  }, [displayedReleases]);

  const allTracks = useMemo(
    () => Array.from(trackItemsByRelease.values()).flat(),
    [trackItemsByRelease]
  );

  const allTrackIds = useMemo(() => allTracks.map((t) => t.id), [allTracks]);
  const { showJumpToCurrentTrack, jumpToCurrentTrack } = useJumpToCurrentTrack(allTrackIds);

  const releaseIdByTrackId = useMemo(() => {
    const map = new Map<string, string>();
    trackItemsByRelease.forEach((items, releaseId) => {
      items.forEach((item) => map.set(item.id, releaseId));
    });
    return map;
  }, [trackItemsByRelease]);

  const {
    selectedTrack,
    showTrackDetailsPanel,
    openTrackDetails,
    closeTrackDetails,
  } = useTrackDetailsPanel<TrackItem>(allTracks);

  function toPlayContextTrack(t: TrackItem, audioUrlOverride?: string | null) {
    return {
      id: t.id,
      title: t.title,
      provider: t.provider,
      providerModel: t.providerModel,
      prompt: t.prompt,
      status: t.status,
      audioUrl: audioUrlOverride !== undefined ? audioUrlOverride : t.audioUrl,
      audioUrlHd: t.audioUrlHd,
      format: t.format,
      formatHd: t.formatHd,
      s3Key: null,
      s3KeyHd: t.s3KeyHd,
      duration: t.duration,
      lyrics: t.lyrics,
      lyricsTimestamps: t.lyricsTimestamps,
      createdAt: t.createdAt,
      error: t.error,
      coverUrl: t.coverUrl ?? null,
      s3KeyCover: t.s3KeyCover ?? null,
      rating: t.rating ?? null,
      artistName: t.artistName ?? null,
      publicSource: true,
    };
  }

  // One ordered play context spanning every displayed release, in listed
  // order — mirroring the "My Releases" fix: scoping the queue to a single
  // release meant a one-track (or last-track) release's slice(1) === [], so
  // autoplay had nothing to advance to and playback just stopped. Carrying
  // the releaseId lets us locate the exact occurrence of a track that
  // appears on more than one release.
  const orderedPlayContext = useMemo(() => {
    const entries: { releaseId: string; track: TrackItem }[] = [];
    displayedReleases.forEach((release) => {
      (trackItemsByRelease.get(release.id) ?? []).forEach((track) => {
        entries.push({ releaseId: release.id, track });
      });
    });
    return entries;
  }, [displayedReleases, trackItemsByRelease]);

  function playFromContextIndex(startIndex: number, audioUrlOverride?: string | null) {
    if (startIndex < 0 || startIndex >= orderedPlayContext.length) return;
    const player = usePlayerStore.getState();
    const playContext = orderedPlayContext.map((entry) => toPlayContextTrack(entry.track));

    player.setPlayContext(playContext);
    if (player.autoPlayNext) {
      player.setQueue(playContext.slice(startIndex + 1));
    }

    player.playTrackFromGesture(
      toPlayContextTrack(orderedPlayContext[startIndex].track, audioUrlOverride ?? null)
    );
  }

  function playReleaseTrack(releaseId: string | null, track: TrackItem, audioUrlOverride?: string | null) {
    const index = orderedPlayContext.findIndex(
      (entry) => entry.track.id === track.id && (releaseId === null || entry.releaseId === releaseId)
    );

    if (index >= 0) {
      playFromContextIndex(index, audioUrlOverride);
      return;
    }

    // Not in the context (e.g. filtered out). Play it on its own and clear
    // the queue, so a queue left over from an earlier selection can't
    // hijack autoplay and jump somewhere unrelated.
    const player = usePlayerStore.getState();
    const standalone = toPlayContextTrack(track, audioUrlOverride ?? null);
    player.setPlayContext([standalone]);
    player.setQueue([]);
    player.playTrackFromGesture(standalone);
  }

  function handlePlayAll() {
    if (allTracks.length === 0) return;
    if (currentTrack && allTracks.some((t) => t.id === currentTrack.id)) {
      const player = usePlayerStore.getState();
      player.setIsPlaying(!player.isPlaying);
      return;
    }
    playFromContextIndex(0);
  }

  function handlePlayFromDetailsPanel(url: string) {
    if (!selectedTrack) return;
    playReleaseTrack(releaseIdByTrackId.get(selectedTrack.id) ?? null, selectedTrack, url || null);
  }

  function handleDownloadFromDetailsPanel(url: string, hd: boolean) {
    const a = document.createElement("a");
    a.href = url;
    const fmt = hd
      ? selectedTrack?.formatHd ?? selectedTrack?.format ?? "mp3"
      : selectedTrack?.format ?? "mp3";
    a.download = `${selectedTrack?.title || "track"}${hd ? "_hd" : ""}.${fmt}`;
    a.click();
  }

  return (
    <div className="relative h-screen bg-canvas overflow-hidden text-ink">
      <Sidebar credits={null} />

      <div
        className="h-[calc(100vh-var(--player-height)-var(--non-admin-header-height,0px))] flex"
        style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}
      >
        <main
          className={`relative z-10 min-w-0 flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 pt-18.25 ${
            isLoggedIn && isListener ? "lg:pt-20" : "lg:pt-5"
          }`}
        >
          <div className="space-y-6">
            <section className="px-1 py-2 sm:px-2">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Releases</h1>
                    {allTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={handlePlayAll}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-ink shadow-lg shadow-accent/30 transition-transform hover:scale-105 active:scale-95"
                        aria-label="Play all releases"
                        title="Play all releases"
                      >
                        <svg className="h-4 w-4 translate-x-0.5" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      </button>
                    )}
                  </div>
                  <p className="text-sm text-ink-dim">
                    Published singles, EPs, and albums from every artist on Melodiq.
                  </p>
                </div>
                <Link
                  href={backTarget.href}
                  className="inline-flex items-center gap-1.5 self-start rounded-full border border-line bg-white/5 px-3.5 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-white/10 hover:text-ink"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                  </svg>
                  {backTarget.label}
                </Link>
              </div>
            </section>

            <section className="space-y-1">
              {/* Filter / sort toolbar */}
              <div className="flex flex-wrap items-center justify-end gap-2 px-1 pb-2">
                <div className="relative">
                  <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <circle cx="11" cy="11" r="7" strokeWidth={1.8} />
                    <path strokeLinecap="round" strokeWidth={1.8} d="M20 20l-3.5-3.5" />
                  </svg>
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
                    placeholder="Search releases…"
                    className="h-9 w-56 rounded-full border border-line bg-white/5 pl-9 pr-8 text-sm text-ink placeholder:text-ink-dim outline-none transition-colors focus:border-line/40 hover:bg-white/10"
                    aria-label="Search releases"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-dim transition-colors hover:bg-white/10 hover:text-ink"
                      aria-label="Clear search"
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </button>
                  )}
                </div>
                <div className="relative">
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
                    className="appearance-none rounded-full border border-line bg-white/5 py-1.5 pl-3.5 pr-8 text-sm font-medium text-ink-muted outline-none transition-colors hover:bg-white/10"
                    aria-label="Filter by release type"
                  >
                    {TYPE_FILTERS.map((f) => (
                      <option key={f.value} value={f.value} className="bg-surface">
                        {f.label}
                      </option>
                    ))}
                  </select>
                  <svg className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
                <div className="relative">
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                    className="appearance-none rounded-full border border-line bg-white/5 py-1.5 pl-3.5 pr-8 text-sm font-medium text-ink-muted outline-none transition-colors hover:bg-white/10"
                    aria-label="Sort releases"
                  >
                    <option value="date" className="bg-surface">Release date</option>
                    <option value="title" className="bg-surface">Title</option>
                  </select>
                  <svg className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </div>

              {loading ? (
                <div className=" border border-line bg-white/5 p-8 text-sm text-ink-muted">
                  Loading releases...
                </div>
              ) : displayedReleases.length > 0 ? (
                <div className="space-y-8">
                  {displayedReleases.map((release) => {
                    const releaseTrackItems = trackItemsByRelease.get(release.id) ?? [];
                    const totalDuration = formatTotalDuration(
                      releaseTrackItems.reduce((s, t) => s + (t.duration ?? 0), 0)
                    );
                    const year = release.publishedAt ? new Date(release.publishedAt).getFullYear() : null;

                    return (
                      <section
                        key={release.id}
                        className=" border border-line bg-white/[0.02] p-4 sm:p-6 space-y-5"
                      >
                        {/* Hero — cover art left, meta to the right */}
                        <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
                          <div className="group/cover relative h-28 w-28 shrink-0 sm:h-36 sm:w-36">
                            <Link
                              href={`/discover/release/${release.id}`}
                              className="block h-full w-full overflow-hidden  border border-line bg-surface shadow-xl shadow-black/40"
                            >
                              {release.coverUrl ? (
                                <img src={release.coverUrl} alt={release.title} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center bg-surface-2">
                                  <svg className="h-8 w-8 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-2v13M9 19a3 3 0 11-6 0 3 3 0 016 0zM21 17a3 3 0 11-6 0 3 3 0 016 0z" />
                                  </svg>
                                </div>
                              )}
                            </Link>

                            {/* Play button centred on the cover — same pattern as
                                "My Releases": white glyph, revealed on hover
                                only, pinned open with a pause glyph while this
                                release is playing. */}
                            {releaseTrackItems.length > 0 && (() => {
                              const isThisReleasePlaying =
                                currentTrack?.id === releaseTrackItems[0].id && isPlaying;
                              const label = isThisReleasePlaying
                                ? `Pause ${release.title}`
                                : `Play ${release.title}`;
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    // Same track already loaded? Toggle playback,
                                    // the way clicking a playing thumbnail does.
                                    if (currentTrack?.id === releaseTrackItems[0].id) {
                                      setIsPlaying(!isPlaying);
                                      return;
                                    }
                                    playReleaseTrack(release.id, releaseTrackItems[0]);
                                  }}
                                  className="absolute inset-0 transition-colors group-hover/cover:bg-black/45"
                                  aria-label={label}
                                  title={label}
                                >
                                  <span
                                    className={`absolute bottom-3 right-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 backdrop-blur-sm transition-all duration-200 ${
                                      isThisReleasePlaying
                                        ? "opacity-100"
                                        : "opacity-0 group-hover/cover:opacity-100"
                                    }`}
                                  >
                                    {isThisReleasePlaying ? (
                                      <svg className="h-4 w-4 text-ink" fill="currentColor" viewBox="0 0 24 24">
                                        <rect x="6" y="4" width="4" height="16" rx="1" />
                                        <rect x="14" y="4" width="4" height="16" rx="1" />
                                      </svg>
                                    ) : (
                                      <svg className="h-4 w-4 translate-x-0.5 text-ink" fill="currentColor" viewBox="0 0 24 24">
                                        <path d="M8 5v14l11-7z" />
                                      </svg>
                                    )}
                                  </span>
                                </button>
                              );
                            })()}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <Link
                              href={`/discover/release/${release.id}`}
                              className="block truncate text-xl font-bold tracking-tight text-ink hover:underline sm:text-2xl"
                            >
                              {release.title}
                            </Link>
                            <p className="text-sm text-ink-muted">
                              <ArtistLink name={release.artistName} className="text-ink/85 font-semibold hover:underline hover:text-ink" />
                              <span className="mx-1.5 text-ink-dim">·</span>
                              <span className="capitalize">{release.type}</span>
                              {year && (
                                <>
                                  <span className="mx-1.5 text-ink-dim">·</span>
                                  {year}
                                </>
                              )}
                              <span className="mx-1.5 text-ink-dim">·</span>
                              {releaseTrackItems.length} {releaseTrackItems.length === 1 ? "track" : "tracks"}
                              {totalDuration ? `, ${totalDuration}` : ""}
                            </p>
                          </div>
                        </div>

                        {/* Tracks */}
                        {releaseTrackItems.length > 0 ? (
                          <div className="space-y-1">
                            {releaseTrackItems.map((track, trackIndex) => (
                              <div key={track.id} data-track-id={track.id}>
                              <TrackCard
                                track={track}
                                hideCover
                                trackNumber={trackIndex + 1}
                                onPlay={(t) => playReleaseTrack(release.id, t)}
                                onSelect={(t) =>
                                  openTrackDetails({
                                    ...t,
                                    coverUrl: t.coverUrl ?? null,
                                    s3KeyCover: t.s3KeyCover ?? null,
                                    rating: t.rating ?? null,
                                  })
                                }
                                onAddToPlaylist={(trackId, targetPlaylistId, options) =>
                                  addTrackToPlaylist(targetPlaylistId, trackId, options)
                                }
                                playlists={playlists.map((p) => ({ id: p.id, name: p.name }))}
                                isDetailSelected={selectedTrack?.id === track.id}
                              />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="px-1 text-sm text-ink-dim">This release has no published tracks.</p>
                        )}
                      </section>
                    );
                  })}
                </div>
              ) : releases.length === 0 ? (
                <p className="text-sm text-ink-dim px-1">No published releases yet.</p>
              ) : (
                <p className="text-sm text-ink-dim px-1">No matching releases.</p>
              )}
            </section>
          </div>

          {showJumpToCurrentTrack && (
            <div className="pointer-events-none sticky bottom-6 z-40 flex justify-end">
              <JumpToCurrentTrackButton floating onClick={jumpToCurrentTrack} />
            </div>
          )}
        </main>

        <ResizablePanel
          show={showTrackDetailsPanel}
          width={rightPanelWidth}
          setWidth={setRightPanelWidth}
        >
          <div className="h-full overflow-y-auto pb-4">
            {selectedTrack ? (
              <TrackDetail
                mode="sidebar"
                readOnly
                track={selectedTrack}
                onClose={closeTrackDetails}
                onPlay={handlePlayFromDetailsPanel}
                onDownload={handleDownloadFromDetailsPanel}
              />
            ) : (
              <div className="h-full px-5 py-6 text-ink-dim">
                <h3 className="text-sm font-medium text-ink-muted">Track Details</h3>
                <p className="text-sm mt-3">Select a track to show song info and lyrics.</p>
              </div>
            )}
          </div>
        </ResizablePanel>
      </div>
    </div>
  );
}
