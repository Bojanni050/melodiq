"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import TrackDetail from "@/components/TrackDetail";
import ResizablePanel from "@/components/studio/ResizablePanel";
import { getWorkspaceCoverCollage, getWorkspaceGradient } from "@/lib/track-utils";
import { DEFAULT_WORKSPACE_ID, useWorkspaceStore, usePlayerStore, useSidebarStore } from "@/lib/store";
import { useTrackDetailsPanel } from "@/hooks/useTrackDetailsPanel";

type Track = {
  id: string;
  title: string | null;
  provider: string;
  providerModel: string;
  prompt: string;
  lyrics: string | null;
  status: "pending" | "generating" | "done" | "failed";
  audioUrl: string | null;
  audioUrlHd: string | null;
  format: string | null;
  formatHd: string | null;
  duration: number | null;
  createdAt: string;
  completedAt?: string | null;
  error: string | null;
  s3KeyHd: string | null;
  coverUrl: string | null;
  s3KeyCover: string | null;
  rating?: string | null;
  playCount?: number | null;
  othersPlayCount?: number | null;
  lyricsTimestamps?: string | null;
};

type WorkspaceDisplayMode = "grid" | "list";
type WorkspaceSort = "default" | "newest" | "oldest" | "title-asc" | "title-desc";
const WORKSPACE_GRID_SIZE_STORAGE_KEY = "melodiq.workspace-grid-size";

// Mirrors the sort vocabulary used by the shared track list (TrackListHeader /
// trackListOrder) so the labels read the same everywhere; "default" keeps the
// order the server returned, the rest are explicit overrides.
const WORKSPACE_SORT_OPTIONS: { value: WorkspaceSort; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "newest", label: "New to old" },
  { value: "oldest", label: "Old to new" },
  { value: "title-asc", label: "A to Z" },
  { value: "title-desc", label: "Z to A" },
];

function hashString(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

const SWATCH_COLORS = [
  "bg-violet-600",
  "bg-sky-500",
  "bg-orange-500",
  "bg-emerald-500",
  "bg-pink-500",
  "bg-amber-500",
  "bg-indigo-500",
  "bg-teal-500",
] as const;

function getWorkspaceSwatchClass(workspaceId: string) {
  return SWATCH_COLORS[hashString(workspaceId) % SWATCH_COLORS.length];
}

export default function WorkspacesPage() {
  const router = useRouter();
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const isQHD = useSidebarStore((s) => s.isQHD);
  const isDesktop = useSidebarStore((s) => s.isDesktop);
  const {
    workspaces,
    setSelectedWorkspaceId,
    createWorkspace,
    deleteWorkspace,
    hydrateWorkspacesFromServer,
  } = useWorkspaceStore();

  const [tracks, setTracks] = useState<Track[]>([]);

  const rightPanelWidth = usePlayerStore((state) => state.rightPanelWidth);
  const setRightPanelWidth = usePlayerStore((state) => state.setRightPanelWidth);

  const { selectedTrack, showTrackDetailsPanel, closeTrackDetails } =
    useTrackDetailsPanel<Track>(tracks);

  useEffect(() => {
    setSelectedWorkspaceId(null);
  }, [setSelectedWorkspaceId]);

  function handlePlayTrack(url: string) {
    if (!selectedTrack) return;

    const player = usePlayerStore.getState();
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
      completedAt: selectedTrack.completedAt ?? null,
      error: selectedTrack.error,
      coverUrl: selectedTrack.coverUrl ?? null,
      s3KeyCover: selectedTrack.s3KeyCover ?? null,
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
  const [loading, setLoading] = useState(true);
  const [workspaceDisplayMode, setWorkspaceDisplayMode] = useState<WorkspaceDisplayMode>("grid");
  const [workspaceSort, setWorkspaceSort] = useState<WorkspaceSort>("newest");
  const [workspaceGridSize, setWorkspaceGridSize] = useState<4 | 8 | 12 | 16>(8);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [showCreateWorkspace, setShowCreateWorkspace] = useState(false);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [isTopInView, setIsTopInView] = useState(true);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsTopInView(entry.isIntersecting);
      },
      { threshold: 0 }
    );

    observer.observe(sentinel);
    return () => {
      observer.unobserve(sentinel);
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchTracks() {
      const res = await fetch("/api/tracks");
      if (!active) return;

      if (res.ok) {
        const data = await res.json();
        const cleanedTracks = (data.tracks || [])
          .filter((track: Track) => track.status === "done")
          .map((t: Track) => ({
            ...t,
            title: t.title ? t.title.replace(/\s*\(2\)\s*$/, "") : t.title,
          }));
        setTracks(cleanedTracks);
        if (Array.isArray(data.workspaces)) {
          hydrateWorkspacesFromServer(data.workspaces);
        }
      }

      setLoading(false);
    }

    fetchTracks();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(WORKSPACE_GRID_SIZE_STORAGE_KEY);
    if (saved === "4" || saved === "8" || saved === "12" || saved === "16") {
      setWorkspaceGridSize(Number(saved) as 4 | 8 | 12 | 16);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(WORKSPACE_GRID_SIZE_STORAGE_KEY, String(workspaceGridSize));
  }, [workspaceGridSize]);

  const rootWorkspaces = useMemo(() => {
    const roots = workspaces.filter((workspace) => !workspace.parentWorkspaceId);
    if (workspaceSort === "default") return roots;

    const sorted = [...roots];
    if (workspaceSort === "title-asc" || workspaceSort === "title-desc") {
      const direction = workspaceSort === "title-asc" ? 1 : -1;
      sorted.sort((a, b) => a.name.localeCompare(b.name) * direction);
    } else {
      const direction = workspaceSort === "newest" ? 1 : -1;
      sorted.sort(
        (a, b) => (new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) * direction,
      );
    }
    return sorted;
  }, [workspaces, workspaceSort]);

  const childWorkspacesByParent = useMemo(() => {
    const grouped = new Map<string, typeof workspaces>();
    workspaces
      .filter((workspace) => Boolean(workspace.parentWorkspaceId))
      .forEach((workspace) => {
        const parentId = workspace.parentWorkspaceId as string;
        const list = grouped.get(parentId) ?? [];
        grouped.set(parentId, [...list, workspace]);
      });
    return grouped;
  }, [workspaces]);

  const workspaceGridClass =
    workspaceGridSize === 4
      ? "grid-cols-[repeat(4,minmax(0,1fr))]"
      : workspaceGridSize === 8
        ? "grid-cols-[repeat(8,minmax(0,1fr))]"
        : workspaceGridSize === 12
          ? "grid-cols-[repeat(12,minmax(0,1fr))]"
          : "grid-cols-[repeat(16,minmax(0,1fr))]";

  function openWorkspace(workspaceId: string) {
    setSelectedWorkspaceId(workspaceId);
    router.push(`/workspaces/${workspaceId}`);
  }

  function handleCreateWorkspace() {
    const trimmed = newWorkspaceName.trim();
    if (!trimmed) return;

    const workspaceId = createWorkspace(trimmed);
    if (!workspaceId) return;

    setSelectedWorkspaceId(workspaceId);
    setNewWorkspaceName("");
    setShowCreateWorkspace(false);
  }

  return (
    <div className="h-screen bg-canvas overflow-hidden text-ink">
      <Sidebar credits={null} />

      <div className="h-[calc(100vh-var(--player-height)-var(--non-admin-header-height,0px))] flex" style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}>
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 pt-[73px] lg:pt-5">
          <div className="max-w-[1600px] mx-auto space-y-6">
            <section className="px-1 py-2 sm:px-2">
              <div className="flex flex-col gap-2">
                <p className="text-xs uppercase tracking-[0.28em] text-ink-dim">Workspace Manager</p>
                <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">Workspaces</h1>
                <p className="max-w-2xl text-sm sm:text-base text-ink-muted">
                  Manage folders with the same layout and behavior as the Library workspace section.
                </p>
              </div>
            </section>

            <section className="space-y-5">
              <div ref={sentinelRef} className="h-0 w-full" />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Workspaces</h2>
                  <p className="text-sm text-ink/55">Each workspace keeps its own folder gradient and a seeded collage of covers.</p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center rounded-full border border-line bg-white/5 p-1">
                    <button
                      type="button"
                      onClick={() => setWorkspaceDisplayMode("grid")}
                      className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${workspaceDisplayMode === "grid" ? "bg-accent text-ink" : "text-ink-dim hover:text-ink"}`}
                      title="Grid view"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h4a2 2 0 012 2v4a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm10 0a2 2 0 012-2h4a2 2 0 012 2v4a2 2 0 01-2 2h-4a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h4a2 2 0 012 2v4a2 2 0 01-2 2H6a2 2 0 01-2-2v-4zm10 0a2 2 0 012-2h4a2 2 0 012 2v4a2 2 0 01-2 2h-4a2 2 0 01-2-2v-4z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorkspaceDisplayMode("list")}
                      className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${workspaceDisplayMode === "list" ? "bg-accent text-ink" : "text-ink-dim hover:text-ink"}`}
                      title="List view"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                      </svg>
                    </button>
                  </div>

                  {workspaceDisplayMode === "grid" && (
                    <div className="flex items-center gap-1 rounded-full border border-line bg-white/5 p-1">
                      {[4, 8, 12, 16].map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setWorkspaceGridSize(size as 4 | 8 | 12 | 16)}
                          className={`rounded-full px-2.5 py-1 text-xs transition ${workspaceGridSize === size ? "bg-accent text-ink" : "text-ink/65 hover:text-ink hover:bg-white/10"}`}
                          title={`Show ${size} workspace cards per row`}
                          aria-label={`Show ${size} workspace cards per row`}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="relative">
                    <select
                      value={workspaceSort}
                      onChange={(event) => setWorkspaceSort(event.target.value as WorkspaceSort)}
                      className="appearance-none rounded-full border border-line bg-white/5 py-1.5 pl-3.5 pr-8 text-sm font-medium text-ink-muted outline-none transition-colors hover:bg-white/10"
                      aria-label="Sort workspaces"
                    >
                      {WORKSPACE_SORT_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value} className="bg-surface">
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <svg className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>

                  {showCreateWorkspace ? (
                    <div className="flex items-center gap-2 rounded-full border border-line bg-white/5 p-1.5">
                      <input
                        value={newWorkspaceName}
                        onChange={(event) => setNewWorkspaceName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") handleCreateWorkspace();
                          if (event.key === "Escape") {
                            setShowCreateWorkspace(false);
                            setNewWorkspaceName("");
                          }
                        }}
                        placeholder="Workspace name"
                        className="h-9 w-52 rounded-full bg-transparent px-3 text-sm text-ink placeholder:text-ink-dim outline-none"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={handleCreateWorkspace}
                        className="h-9 rounded-full bg-white px-4 text-sm font-medium text-black transition-colors hover:bg-accent-strong"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCreateWorkspace(false);
                          setNewWorkspaceName("");
                        }}
                        className="h-9 rounded-full px-4 text-sm text-ink-muted transition-colors hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCreateWorkspace(true)}
                      className="h-10 rounded-full border border-line bg-white/5 px-4 text-sm text-ink/75 transition-colors hover:bg-white/10 hover:text-ink"
                    >
                      + Create workspace
                    </button>
                  )}
                </div>
              </div>

              {loading ? (
                <div className=" border border-line bg-white/5 p-8 text-sm text-ink-muted">Loading workspaces...</div>
              ) : rootWorkspaces.length === 0 ? (
                <div className=" border border-dashed border-line bg-white/[0.03] p-8 text-sm text-ink/55">
                  No workspaces yet. Create one to start grouping tracks.
                </div>
              ) : workspaceDisplayMode === "grid" ? (
                <div className={`grid gap-4 ${workspaceGridClass}`}>
                  {rootWorkspaces.map((workspace) => {
                    const workspaceTracks = tracks.filter((track) => workspace.trackIds.includes(track.id));
                    const coverImages = getWorkspaceCoverCollage(workspace.id, workspaceTracks);
                    const gradient = getWorkspaceGradient(workspace.id, workspace.folderGradient);
                    const childCount = (childWorkspacesByParent.get(workspace.id) ?? []).length;

                    return (
                      <article
                        key={workspace.id}
                        className="group overflow-hidden rounded-[26px] border border-line bg-surface shadow-[0_18px_60px_rgba(0,0,0,0.25)]"
                      >
                        <button
                          type="button"
                          onClick={() => openWorkspace(workspace.id)}
                          className="block w-full text-left"
                        >
                          <div className="relative aspect-4/3 overflow-hidden" style={{ backgroundImage: gradient }}>
                            {coverImages.length > 0 ? (
                              <div className="absolute inset-4 grid grid-cols-2 grid-rows-2 gap-2">
                                {coverImages.slice(0, 4).map((coverUrl, index) => (
                                  <img
                                    key={`${workspace.id}-${index}`}
                                    src={coverUrl}
                                    alt={workspace.name}
                                    loading="lazy"
                                    decoding="async"
                                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                                  />
                                ))}
                              </div>
                            ) : (
                              <div className="absolute inset-0 flex items-center justify-center">
                                <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/20 bg-white/10 text-3xl text-ink-muted backdrop-blur-sm">+</div>
                              </div>
                            )}
                            <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-black/65 via-transparent to-black/10" />
                            <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4">
                              <h3 className="truncate text-lg font-semibold text-ink">
                                {workspace.name}
                              </h3>
                              <p className="text-sm text-ink/75">
                                {workspaceTracks.length} tracks{childCount > 0 ? ` · ${childCount} subfolders` : ""}
                              </p>
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center justify-between px-4 py-3">
                          <button
                            type="button"
                            onClick={() => openWorkspace(workspace.id)}
                            className="text-sm text-ink-muted transition-colors hover:text-ink"
                          >
                            Open workspace
                          </button>
                          {workspace.id === DEFAULT_WORKSPACE_ID ? (
                            <span className="text-sm text-ink-dim">Default</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => deleteWorkspace(workspace.id)}
                              className="text-sm text-ink-dim transition-colors hover:text-red-400"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {rootWorkspaces.map((workspace) => {
                    const workspaceTracks = tracks.filter((track) => workspace.trackIds.includes(track.id));
                    const coverImages = getWorkspaceCoverCollage(workspace.id, workspaceTracks);
                    const childCount = (childWorkspacesByParent.get(workspace.id) ?? []).length;

                    return (
                      <div
                        key={workspace.id}
                        className="group flex items-center gap-4  border border-line bg-surface px-4 py-3 transition-colors hover:bg-white/4"
                      >
                        <div className={`relative h-12 w-12 shrink-0 overflow-hidden  ${getWorkspaceSwatchClass(workspace.id)}`}>
                          {coverImages[0] ? (
                            <img src={coverImages[0]} alt={workspace.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <svg className="h-5 w-5 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
                              </svg>
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="whitespace-normal wrap-break-word text-base font-medium leading-snug text-ink sm:text-sm">
                            {workspace.name}
                          </p>
                          <p className="text-xs text-ink-dim">
                            {workspaceTracks.length} {workspaceTracks.length === 1 ? "track" : "tracks"}
                            {childCount > 0 ? ` • ${childCount} subfolders` : ""}
                          </p>
                        </div>

                        {workspace.id !== DEFAULT_WORKSPACE_ID && (
                          <button
                            type="button"
                            onClick={() => deleteWorkspace(workspace.id)}
                            className="shrink-0 text-sm text-ink-dim transition-colors hover:text-red-400"
                          >
                            Delete
                          </button>
                        )}

                        <svg className="h-4 w-4 shrink-0 text-ink-dim group-hover:text-ink-dim transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    );
                  })}
                </div>
              )}

              {!isTopInView && (
                <div className="sticky bottom-6 mr-2 z-40 flex justify-end pointer-events-none">
                  <button
                    type="button"
                    onClick={() => sentinelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
                    className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface/90 text-ink-muted shadow-[0_12px_40px_rgba(0,0,0,0.6)] backdrop-blur-md transition-all hover:bg-white hover:text-black hover:scale-105 active:scale-95 hover:border-line hover:shadow-[0_12px_40px_rgba(255,255,255,0.15)]"
                    title="Scroll to top"
                    aria-label="Scroll to top"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 10l7-7m0 0l7 7m-7-7v18" />
                    </svg>
                  </button>
                </div>
              )}
            </section>

            <section className=" border border-dashed border-line bg-white/[0.03] p-5 text-sm text-ink-muted">
              Click a folder to open its own page with track listing.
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
              />
            ) : (
              <div className="h-full px-5 py-6 text-ink-dim">
                <h3 className="text-sm font-medium text-ink-muted">Track Details</h3>
                <p className="text-sm mt-3">Select a track or press play to show track info and lyrics.</p>
              </div>
            )}
          </div>
        </ResizablePanel>
      </div>

    </div>
  );
}
