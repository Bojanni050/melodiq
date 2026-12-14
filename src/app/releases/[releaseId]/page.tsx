"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import TrackList from "@/components/TrackList";
import TrackDetail from "@/components/TrackDetail";
import TrackEditPanel from "@/components/tracks/TrackEditPanel";
import ArtistLink from "@/components/artist/ArtistLink";
import CoverManager from "@/components/tracks/CoverManager";
import ReleasePollManager from "@/components/releases/ReleasePollManager";
import ResizablePanel from "@/components/studio/ResizablePanel";
import { usePlayerStore, usePlaylistStore, useReleaseStore, useSidebarStore } from "@/lib/store";
import type { TrackItem } from "@/components/tracks/types";
import { formatTotalDuration } from "@/lib/track-utils";
import { stripVariantSuffix } from "@/lib/track-title";
import { useTrackDetailsPanel } from "@/hooks/useTrackDetailsPanel";
import { useT } from "@/hooks/useT";

const RELEASE_TYPES: { value: string; label: string }[] = [
  { value: "single", label: "Single" },
  { value: "ep", label: "EP" },
  { value: "album", label: "Album" },
];

export default function ReleaseDetailPage() {
  const params = useParams<{ releaseId: string }>();
  const router = useRouter();
  const t = useT();
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const isQHD = useSidebarStore((s) => s.isQHD);
  const isDesktop = useSidebarStore((s) => s.isDesktop);
  const releaseId = params?.releaseId;

  const rightPanelWidth = usePlayerStore((state) => state.rightPanelWidth);
  const setRightPanelWidth = usePlayerStore((state) => state.setRightPanelWidth);
  const playlists = usePlaylistStore((state) => state.playlists);
  const addTrackToPlaylist = usePlaylistStore((state) => state.addTrackToPlaylist);
  const {
    releases,
    loadReleases,
    reorderReleaseTracks,
    removeTrackFromRelease,
    setTrackSide,
    renameRelease,
    updateReleaseType,
    updateReleaseCover,
    toggleReleasePublic,
    regenerateReleaseCover,
  } = useReleaseStore();

  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isEditingOrder, setIsEditingOrder] = useState(false);
  const [editingTrack, setEditingTrack] = useState<TrackItem | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [uploadingCover, setUploadingCover] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [regeneratingCover, setRegeneratingCover] = useState(false);
  const [regenerateCoverError, setRegenerateCoverError] = useState<string | null>(null);
  const [showCoverManager, setShowCoverManager] = useState(false);
  const [coverCacheBust, setCoverCacheBust] = useState(0);
  const [publishingRelease, setPublishingRelease] = useState(false);
  // null = closed, string[] = list of unpublished track titles waiting for confirm
  const [publishConfirmTracks, setPublishConfirmTracks] = useState<string[] | null>(null);

  useEffect(() => {
    let active = true;

    async function fetchTracks() {
      const res = await fetch("/api/tracks?status=done");
      if (!active) return;
      if (res.ok) {
        const data = await res.json();
        setTracks((data.tracks || []).map((t: TrackItem) => ({ ...t })));
      }
      if (active) setLoading(false);
    }

    fetchTracks();
    void loadReleases();

    return () => {
      active = false;
    };
  }, [loadReleases, releaseId]);

  const selectedRelease = useMemo(
    () => releases.find((r) => r.id === releaseId) ?? null,
    [releases, releaseId]
  );

  const releaseTracks = useMemo(() => {
    if (!selectedRelease) return [] as TrackItem[];
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return [...selectedRelease.tracks]
      .sort((a, b) => a.position - b.position)
      .map((rt) => byId.get(rt.trackId))
      .filter((t): t is TrackItem => Boolean(t));
  }, [selectedRelease, tracks]);

  const releaseTracksTotalDuration = useMemo(
    () => formatTotalDuration(releaseTracks.reduce((sum, t) => sum + (t.duration ?? 0), 0)),
    [releaseTracks]
  );

  // Contextual album cover: inside an album release, tracks are presented as
  // parts of that album, so they show the album cover instead of their own
  // single cover. The track records themselves stay untouched — outside the
  // album (library, own single release) the single cover is still used.
  const albumCoverUrl = selectedRelease?.type === "album" ? selectedRelease.coverUrl ?? null : null;

  const displayReleaseTracks = useMemo(() => {
    if (!albumCoverUrl) return releaseTracks;
    return releaseTracks.map((track) => ({
      ...track,
      coverUrl: albumCoverUrl,
      s3KeyCover: null,
      s3KeyCoverThumb: null,
    }));
  }, [releaseTracks, albumCoverUrl]);

  const {
    selectedTrack,
    setSelectedTrack,
    showTrackDetailsPanel,
    openTrackDetails,
    closeTrackDetails,
  } = useTrackDetailsPanel<TrackItem>(displayReleaseTracks);

  function handlePlayTrack(url: string) {
    if (!selectedTrack) return;
    const player = usePlayerStore.getState();

    // Set playContext to all done release tracks for autoplay
    const doneTracks = displayReleaseTracks.filter((t) => t.status === "done");
    const playContext = doneTracks.map((t) => ({
      id: t.id,
      title: t.title,
      provider: t.provider,
      providerModel: t.providerModel,
      prompt: t.prompt,
      status: t.status,
      audioUrl: t.audioUrl,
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
    }));
    player.setPlayContext(playContext);

    if (player.autoPlayNext) {
      const index = playContext.findIndex((t) => t.id === selectedTrack.id);
      if (index >= 0) {
        player.setQueue(playContext.slice(index + 1));
      }
    }

    player.playTrackFromGesture({
      id: selectedTrack.id,
      title: selectedTrack.title,
      provider: selectedTrack.provider,
      providerModel: selectedTrack.providerModel,
      prompt: selectedTrack.prompt,
      status: selectedTrack.status,
      audioUrl: url,
      audioUrlHd: selectedTrack.audioUrlHd,
      format: selectedTrack.format,
      formatHd: selectedTrack.formatHd,
      s3Key: null,
      s3KeyHd: selectedTrack.s3KeyHd,
      duration: selectedTrack.duration,
      lyrics: selectedTrack.lyrics,
      lyricsTimestamps: selectedTrack.lyricsTimestamps,
      createdAt: selectedTrack.createdAt,
      error: selectedTrack.error,
      coverUrl: selectedTrack.coverUrl ?? null,
      s3KeyCover: selectedTrack.s3KeyCover ?? null,
      rating: selectedTrack.rating ?? null,
    });
  }

  function handleDownloadTrack(url: string, hd: boolean) {
    const a = document.createElement("a");
    a.href = url;
    const fmt = hd ? (selectedTrack?.formatHd ?? selectedTrack?.format ?? "mp3") : (selectedTrack?.format ?? "mp3");
    a.download = `${selectedTrack?.title || "track"}${hd ? "_hd" : ""}.${fmt}`;
    a.click();
  }

  function handleDeleteTrack(trackId: string) {
    setTracks((prev) => prev.filter((t) => t.id !== trackId));
    if (selectedRelease) removeTrackFromRelease(selectedRelease.id, trackId);
  }

  function handleSaveTitle() {
    if (!selectedRelease || !titleDraft.trim()) { setEditingTitle(false); return; }
    renameRelease(selectedRelease.id, titleDraft);
    setEditingTitle(false);
  }

  async function handleCoverUpload(file: File) {
    if (!selectedRelease || uploadingCover) return;
    setUploadingCover(true);
    try {
      const formData = new FormData();
      formData.append("cover", file);
      const res = await fetch(`/api/releases/${selectedRelease.id}/cover`, { method: "POST", body: formData });
      if (!res.ok) throw new Error("Upload failed");
      const { coverUrl } = await res.json() as { coverUrl: string };
      updateReleaseCover(selectedRelease.id, `${coverUrl}?t=${Date.now()}`);
    } catch (err) {
      console.error("[release-cover] upload error", err);
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleRegenerateCover() {
    if (!selectedRelease || regeneratingCover) return;
    setRegeneratingCover(true);
    setRegenerateCoverError(null);
    try {
      const result = await regenerateReleaseCover(selectedRelease.id);
      if (!result.ok) {
        setRegenerateCoverError(result.error || t("releases.regenerateCoverErrorGeneric"));
      }
    } finally {
      setRegeneratingCover(false);
    }
  }

  function handlePublishClick() {
    if (!selectedRelease || publishingRelease) return;
    if (selectedRelease.isPublic) {
      // Unpublishing — just confirm with a simple modal (reuse publishConfirmTracks as null sentinel but show unpublish modal)
      setPublishConfirmTracks([]);
      return;
    }
    // Publishing — find which tracks are not yet published
    const unpublishedTitles = releaseTracks
      .filter((t) => t.releaseStatus !== "published")
      .map((track) => track.title || t("library.untitled"));
    setPublishConfirmTracks(unpublishedTitles);
  }

  async function confirmPublishToggle() {
    if (!selectedRelease || publishingRelease) return;
    setPublishConfirmTracks(null);
    setPublishingRelease(true);
    try {
      await toggleReleasePublic(selectedRelease.id);
    } finally {
      setPublishingRelease(false);
    }
  }

  if (!loading && !selectedRelease) {
    return (
      <div className="h-screen bg-canvas overflow-hidden text-ink">
        <Sidebar credits={null} />
        <div className="h-[calc(100vh-var(--player-height))] flex items-center justify-center px-6" style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}>
          <div className=" border border-line bg-white/5 p-8 text-center">
            <p className="text-sm text-ink-muted">{t("releases.releaseNotFound")}</p>
            <button
              type="button"
              onClick={() => router.push("/releases")}
              className="mt-4 rounded-full border border-line bg-white/8 px-4 py-2 text-sm text-ink-muted transition-colors hover:bg-white/12 hover:text-ink"
            >
              {t("releases.backToReleases")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-canvas overflow-hidden text-ink">
      <Sidebar credits={null} />

      <div className="h-[calc(100vh-var(--player-height))] flex" style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}>
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 pt-18.25 lg:pt-5">
          <div className="max-w-400 mx-auto space-y-6">
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => router.push(selectedRelease?.type === "album" ? "/albums" : "/releases")}
                className="inline-flex items-center gap-1.5 text-sm text-ink/55 transition-colors hover:text-ink"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
                {selectedRelease?.type === "album" ? t("albums.allAlbums") : t("releases.allReleases")}
              </button>
            </div>

            <section className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                {/* Cover thumbnail */}
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={uploadingCover}
                  title={t("releases.uploadCoverArt")}
                  className="group relative shrink-0 h-24 w-24 overflow-hidden  border border-line bg-surface transition-opacity disabled:opacity-60"
                >
                  {selectedRelease?.coverUrl ? (
                    <img
                      src={coverCacheBust ? `${selectedRelease.coverUrl}?t=${coverCacheBust}` : selectedRelease.coverUrl}
                      alt={t("releases.releaseCoverAlt")}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <svg className="h-8 w-8 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <circle cx="12" cy="12" r="9" strokeWidth={1.2} />
                        <circle cx="12" cy="12" r="3" strokeWidth={1.2} />
                      </svg>
                    </div>
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                    {uploadingCover ? (
                      <svg className="animate-spin h-5 w-5 text-ink" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                      </svg>
                    ) : (
                      <svg className="h-5 w-5 text-ink" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                      </svg>
                    )}
                  </div>
                </button>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleCoverUpload(f); e.target.value = ""; }}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {editingTitle ? (
                      <input
                        autoFocus
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        onBlur={handleSaveTitle}
                        onKeyDown={(e) => { if (e.key === "Enter") handleSaveTitle(); if (e.key === "Escape") setEditingTitle(false); }}
                        maxLength={255}
                        className="h-9  border border-line-strong bg-surface px-2.5 text-lg font-semibold text-ink outline-none focus:border-line/30"
                      />
                    ) : (
                      <h2
                        className="text-lg font-semibold truncate cursor-text"
                        onClick={() => { if (!selectedRelease) return; setTitleDraft(stripVariantSuffix(selectedRelease.title)); setEditingTitle(true); }}
                        title={t("releases.clickToRename")}
                      >
                        {stripVariantSuffix(selectedRelease?.title)}
                      </h2>
                    )}
                    <span className="shrink-0 rounded-full bg-white/8 px-2.5 py-0.5 text-[11px] uppercase tracking-wide text-ink-muted">
                      {selectedRelease?.type}
                    </span>
                  </div>
                  {(() => {
                    const artistLabel =
                      selectedRelease?.artistName?.trim() ||
                      releaseTracks[0]?.artistName?.trim() ||
                      "";
                    return artistLabel ? (
                      <div className="truncate">
                        <ArtistLink
                          name={artistLabel}
                          className="text-sm font-semibold text-ink/85 hover:underline hover:text-ink"
                        />
                      </div>
                    ) : null;
                  })()}
                  <p className="text-sm text-ink/55">
                    {t("releases.tracksInRelease", {
                      count: releaseTracks.length,
                      duration: releaseTracksTotalDuration ? ` (${releaseTracksTotalDuration})` : "",
                    })}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                  {RELEASE_TYPES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => selectedRelease && updateReleaseType(selectedRelease.id, t.value)}
                      className={`h-9 rounded-full px-3 text-sm font-medium transition-colors ${
                        selectedRelease?.type === t.value ? "bg-accent/80 text-ink" : "bg-white/5 text-ink-muted hover:bg-white/10"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditingOrder && selectedRelease) {
                        reorderReleaseTracks(selectedRelease.id, releaseTracks.map((t) => t.id));
                      }
                      setIsEditingOrder((v) => !v);
                    }}
                    className={`h-9 rounded-full border px-4 text-sm font-medium transition-colors ${isEditingOrder ? "border-line bg-accent text-ink hover:bg-accent-strong" : "border-line bg-white/5 text-ink-muted hover:bg-white/10 hover:text-ink"}`}
                  >
                    {isEditingOrder ? t("releases.saveOrder") : t("releases.editOrder")}
                  </button>

                  <button
                    type="button"
                    onClick={handleRegenerateCover}
                    disabled={regeneratingCover}
                    className="h-9 rounded-full border border-line bg-white/5 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/10 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {regeneratingCover ? (
                      <span className="inline-flex items-center gap-1.5">
                        <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                        </svg>
                        {t("releases.regenerating")}
                      </span>
                    ) : t("releases.regenerateCover")}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowCoverManager(true)}
                    className="h-9 rounded-full border border-line bg-white/5 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/10 hover:text-ink"
                  >
                    Manage Covers
                  </button>

                  {/* Publish / Unpublish button */}
                  <button
                    type="button"
                    onClick={handlePublishClick}
                    disabled={publishingRelease}
                    className={`h-9 rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      selectedRelease?.isPublic
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                        : "border-line bg-white/5 text-ink-muted hover:bg-white/10 hover:text-ink"
                    }`}
                  >
                    {publishingRelease ? (
                      <span className="inline-flex items-center gap-1.5">
                        <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                        </svg>
                        {selectedRelease?.isPublic ? t("releases.unpublishing") : t("releases.publishing")}
                      </span>
                    ) : selectedRelease?.isPublic ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {t("releases.published")}
                      </span>
                    ) : t("releases.publish")}
                  </button>
              </div>

              {regenerateCoverError && (
                <p className="text-xs text-red-400">{regenerateCoverError}</p>
              )}

              {selectedRelease?.isSpotlight && (
                <div className=" border border-amber-400/30 bg-amber-400/10 p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <svg className="h-4 w-4 text-amber-400" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                    </svg>
                    <span className="text-sm font-semibold text-amber-300">Spotlight Release</span>
                  </div>
                  <p className="text-xs text-amber-200/70">This release is featured prominently on the Discover page.</p>
                </div>
              )}

              {selectedRelease?.type === "single" && releaseTracks.length > 1 && (
                <p className="text-xs text-ink-dim">
                  {t("releases.abTip")}
                </p>
              )}

              {albumCoverUrl && (
                <p className="text-xs text-ink-dim">{t("albums.albumCoverNote")}</p>
              )}

              {selectedRelease && selectedRelease.type !== "album" && (
                <ReleasePollManager
                  releaseId={selectedRelease.id}
                  tracks={releaseTracks.map((track) => ({ id: track.id, title: track.title }))}
                />
              )}

              {loading ? (
                <div className=" border border-line bg-white/5 p-8 text-sm text-ink-muted">{t("releases.loadingTracksList")}</div>
              ) : releaseTracks.length > 0 ? (
                <TrackList
                  tracks={displayReleaseTracks}
                  autoQueueAfterPlay
                  enableDragReorder={isEditingOrder}
                  dragOrderKey={selectedRelease?.id}
                  onManualOrderChange={(orderedTrackIds) => {
                    if (!selectedRelease) return;
                    reorderReleaseTracks(selectedRelease.id, orderedTrackIds);
                  }}
                  onSelect={openTrackDetails}
                  onDelete={handleDeleteTrack}
                  onAddToPlaylist={(trackId, targetPlaylistId, options) => addTrackToPlaylist(targetPlaylistId, trackId, options)}
                  playlists={playlists.map((p) => ({ id: p.id, name: p.name }))}
                  onTitleUpdate={(trackId, newTitle) =>
                    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, title: newTitle } : t)))
                  }
                  onArtistUpdate={(trackId, artistName) =>
                    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, artistName } : t)))
                  }
                  onEditDetails={(track) =>
                    setEditingTrack({
                      ...track,
                      coverUrl: track.coverUrl ?? null,
                      s3KeyCover: track.s3KeyCover ?? null,
                      rating: track.rating ?? null,
                    })
                  }
                  selectedTrackId={selectedTrack?.id ?? null}
                  hideCovers={!albumCoverUrl}
                  showTrackNumbers
                />
              ) : (
                <div className=" border border-dashed border-line bg-white/[0.03] p-8 text-sm text-ink/55">
                  {t("releases.noTracksYetDetail")}
                </div>
              )}

              {selectedRelease && releaseTracks.length > 0 && (
                <div className="space-y-1.5">
                  {releaseTracks.map((track) => {
                    const rt = selectedRelease.tracks.find((t) => t.trackId === track.id);
                    return (
                      <div key={`side-${track.id}`} className="flex items-center justify-between gap-3  bg-white/3 px-3 py-1.5 text-sm">
                        <span className="min-w-0 truncate text-ink-muted">{track.title || t("library.untitled")}</span>
                        <div className="flex shrink-0 gap-1">
                          {(["A", "B", null] as const).map((side) => (
                            <button
                              key={side ?? "none"}
                              type="button"
                              onClick={() => setTrackSide(selectedRelease.id, track.id, side)}
                              className={`h-7 w-7  text-xs font-medium transition-colors ${
                                (rt?.side ?? null) === side ? "bg-accent/80 text-ink" : "bg-white/5 text-ink-dim hover:bg-white/10"
                              }`}
                            >
                              {side ?? "–"}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </main>

        <ResizablePanel show={showTrackDetailsPanel} width={rightPanelWidth} setWidth={setRightPanelWidth}>
          <div className="h-full overflow-y-auto">
            {selectedTrack ? (
              <TrackDetail
                mode="sidebar"
                track={selectedTrack}
                onClose={closeTrackDetails}
                onPlay={handlePlayTrack}
                onDownload={handleDownloadTrack}
                onTrackUpdated={(updatedTrack) => {
                  setTracks((prev) => prev.map((item) => item.id === updatedTrack.id ? { ...item, ...updatedTrack } : item));
                }}
              />
            ) : (
              <div className="h-full px-5 py-6 text-ink-dim">
                <h3 className="text-sm font-medium text-ink-muted">{t("common.trackDetails")}</h3>
                <p className="text-sm mt-3">{t("releases.selectTrackHint")}</p>
              </div>
            )}
          </div>
        </ResizablePanel>
      </div>

      {editingTrack && (
        <TrackEditPanel
          track={editingTrack}
          onClose={() => setEditingTrack(null)}
          onSaved={(updated) => {
            setTracks((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
            setEditingTrack(null);
          }}
        />
      )}

      {/* Publish / Unpublish confirmation modal */}
      {publishConfirmTracks !== null && selectedRelease && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t("common.cancel")}
            onClick={() => setPublishConfirmTracks(null)}
            className="absolute inset-0 bg-black/65"
          />
          <div className="relative w-full max-w-[460px]  border border-line bg-surface p-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
            {selectedRelease.isPublic ? (
              /* Unpublish confirmation */
              <>
                <h3 className="text-lg font-semibold text-ink">{t("releases.unpublishReleaseTitle")}</h3>
                <p className="mt-2 text-sm text-ink-muted">
                  {t("releases.unpublishReleaseBody", {
                    title: selectedRelease.title,
                    count: releaseTracks.length,
                    trackWord: releaseTracks.length === 1 ? t("releases.track") : t("releases.tracks"),
                  })}
                </p>
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPublishConfirmTracks(null)}
                    className="h-10 rounded-full bg-white/8 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/14"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={confirmPublishToggle}
                    className="h-10 rounded-full bg-white/10 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/15"
                  >
                    {t("releases.unpublish")}
                  </button>
                </div>
              </>
            ) : (
              /* Publish confirmation */
              <>
                <h3 className="text-lg font-semibold text-ink">{t("releases.publishReleaseTitle")}</h3>
                <p className="mt-2 text-sm text-ink-muted">
                  {t("releases.publishReleaseBody", { title: selectedRelease.title })}
                </p>
                {publishConfirmTracks.length > 0 && (
                  <div className="mt-4  border border-line bg-white/[0.04] p-4">
                    <p className="text-xs font-medium text-amber-400/90 mb-2">
                      {t("releases.willAlsoPublish", {
                        count: publishConfirmTracks.length,
                        trackWord: publishConfirmTracks.length === 1 ? t("releases.track") : t("releases.tracks"),
                      })}
                    </p>
                    <ul className="space-y-1">
                      {publishConfirmTracks.map((title, i) => (
                        <li key={i} className="flex items-center gap-2 text-sm text-ink-muted">
                          <span className="h-1 w-1 rounded-full bg-white/30 shrink-0" />
                          {title}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPublishConfirmTracks(null)}
                    className="h-10 rounded-full bg-white/8 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/14"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="button"
                    onClick={confirmPublishToggle}
                    className="h-10 rounded-full bg-emerald-600/80 px-4 text-sm font-medium text-ink transition-colors hover:bg-emerald-600"
                  >
                    {publishConfirmTracks.length > 0 ? t("releases.publishReleaseAndTracks") : t("releases.publishReleaseOnly")}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {showCoverManager && releaseId && (
        <CoverManager
          entityType="release"
          entityId={releaseId}
          currentCoverS3Key={null}
          currentCoverUrl={selectedRelease?.coverUrl}
          inheritedFromTrack={!selectedRelease?.hasOwnCover && !!selectedRelease?.coverUrl}
          onClose={() => setShowCoverManager(false)}
          onUpdated={() => { void loadReleases(); setCoverCacheBust(Date.now()); }}
        />
      )}
    </div>
  );
}
