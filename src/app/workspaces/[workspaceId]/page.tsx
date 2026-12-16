"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import TrackList from "@/components/TrackList";
import TrackDetail from "@/components/TrackDetail";
import ResizablePanel from "@/components/studio/ResizablePanel";
import DeleteWorkspaceDialog from "@/components/tracks/DeleteWorkspaceDialog";
import { getWorkspaceCoverCollage } from "@/lib/track-utils";
import { DEFAULT_WORKSPACE_ID, usePlayerStore, usePlaylistStore, useReleaseStore, useSidebarStore, useWorkspaceStore, type Workspace } from "@/lib/store";
import type { TrackItem } from "@/components/tracks/types";
import { useTrackDetailsPanel } from "@/hooks/useTrackDetailsPanel";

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

export default function WorkspaceDetailPage() {
  const params = useParams<{ workspaceId: string }>();
  const router = useRouter();
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const isQHD = useSidebarStore((s) => s.isQHD);
  const isDesktop = useSidebarStore((s) => s.isDesktop);
  const workspaceId = params?.workspaceId;

  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const rightPanelWidth = usePlayerStore((state) => state.rightPanelWidth);
  const setRightPanelWidth = usePlayerStore((state) => state.setRightPanelWidth);
  const { playlists, addTrackToPlaylist, loadPlaylists } = usePlaylistStore();
  const loadReleases = useReleaseStore((state) => state.loadReleases);
  const {
    workspaces,
    setSelectedWorkspaceId,
    createWorkspaceFolder,
    deleteWorkspace,
    hydrateWorkspacesFromServer,
  } = useWorkspaceStore();

  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [newFolderName, setNewFolderName] = useState("");
  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [pendingDeleteWorkspace, setPendingDeleteWorkspace] = useState<Workspace | null>(null);

  const {
    selectedTrack,
    showTrackDetailsPanel,
    openTrackDetails,
    closeTrackDetails,
  } = useTrackDetailsPanel<TrackItem>(tracks);

  useEffect(() => {
    if (workspaceId) {
      setSelectedWorkspaceId(workspaceId);
    }
  }, [setSelectedWorkspaceId, workspaceId]);

  useEffect(() => {
    let active = true;

    async function fetchTracks() {
      const res = await fetch("/api/tracks");
      if (!active) return;

      if (res.ok) {
        const data = await res.json();
        const cleanedTracks = (data.tracks || [])
          .filter((track: TrackItem) => track.status === "done")
          .map((t: TrackItem) => ({
            ...t,
            title: t.title ? t.title.replace(/\s*\(2\)\s*$/, "") : t.title,
          }));
        setTracks(cleanedTracks);
        if (Array.isArray(data.workspaces)) {
          hydrateWorkspacesFromServer(data.workspaces);
        }
      }

      if (active) setLoading(false);
    }

    fetchTracks();
    void loadPlaylists();
    void loadReleases();

    return () => {
      active = false;
    };
  }, [loadPlaylists, loadReleases, workspaceId]);

  useEffect(() => {
    document.documentElement.style.setProperty("--right-panel-width", `${rightPanelWidth}px`);
  }, [rightPanelWidth]);

  const selectedWorkspace = useMemo(
    () => (workspaceId ? workspaces.find((workspace) => workspace.id === workspaceId) ?? null : null),
    [workspaceId, workspaces],
  );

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

  const selectedWorkspaceChildren = useMemo(() => {
    if (!selectedWorkspace) return [];
    return childWorkspacesByParent.get(selectedWorkspace.id) ?? [];
  }, [childWorkspacesByParent, selectedWorkspace]);

  const selectedWorkspaceParent = useMemo(() => {
    if (!selectedWorkspace?.parentWorkspaceId) return null;
    return (
      workspaces.find((workspace) => workspace.id === selectedWorkspace.parentWorkspaceId) ?? null
    );
  }, [selectedWorkspace, workspaces]);

  const selectedWorkspaceTracks = useMemo(
    () => (selectedWorkspace ? tracks.filter((track) => selectedWorkspace.trackIds.includes(track.id)) : []),
    [selectedWorkspace, tracks],
  );

  const defaultSortedWorkspaceTracks = useMemo(() => {
    const list = [...selectedWorkspaceTracks];
    list.sort((left, right) => {
      const leftTime = Number(new Date(left.createdAt));
      const rightTime = Number(new Date(right.createdAt));
      if (Number.isNaN(leftTime) || Number.isNaN(rightTime)) return 0;
      return rightTime - leftTime;
    });
    return list;
  }, [selectedWorkspaceTracks]);

  const headerCoverUrl = useMemo(() => {
    const coverUrlForTrack = (track: { id: string; coverUrl?: string | null; s3KeyCover?: string | null } | null) =>
      track?.coverUrl || (track?.s3KeyCover ? `/api/tracks/${track.id}/cover` : null);

    const firstTrack = defaultSortedWorkspaceTracks[0] ?? null;

    if (currentTrack && selectedWorkspace?.trackIds.includes(currentTrack.id)) {
      return coverUrlForTrack(currentTrack);
    }

    return coverUrlForTrack(firstTrack);
  }, [currentTrack, defaultSortedWorkspaceTracks, selectedWorkspace?.trackIds]);

  function backToFolderView() {
    if (selectedWorkspaceParent) {
      router.push(`/workspaces/${selectedWorkspaceParent.id}`);
      return;
    }

    router.push("/workspaces");
  }

  function openWorkspace(nextWorkspaceId: string) {
    setSelectedWorkspaceId(nextWorkspaceId);
    router.push(`/workspaces/${nextWorkspaceId}`);
  }

  function handleCreateFolder() {
    if (!selectedWorkspace || selectedWorkspace.parentWorkspaceId) return;
    const trimmed = newFolderName.trim();
    if (!trimmed) return;

    const folderId = createWorkspaceFolder(selectedWorkspace.id, trimmed);
    if (!folderId) return;

    setNewFolderName("");
    setShowCreateFolder(false);
    openWorkspace(folderId);
  }

  function handleDeleteTrack(trackId: string) {
    setTracks((current) => current.filter((track) => track.id !== trackId));
  }

  function handlePlayTrack(url: string) {
    if (!selectedTrack) return;

    const player = usePlayerStore.getState();
    const playContext = selectedWorkspaceTracks
      .filter((track) => track.status === "done")
      .map((track) => ({
        id: track.id,
        title: track.title,
        provider: track.provider,
        providerModel: track.providerModel,
        prompt: track.prompt,
        status: track.status,
        audioUrl: track.audioUrl,
        audioUrlHd: track.audioUrlHd,
        format: track.format,
        formatHd: track.formatHd,
        s3Key: track.s3Key ?? null,
        s3KeyHd: track.s3KeyHd ?? null,
        s3KeyMp3: track.s3KeyMp3 ?? null,
        s3KeyOgg: track.s3KeyOgg ?? null,
        duration: track.duration,
        lyrics: track.lyrics,
        lyricsTimestamps: track.lyricsTimestamps,
        createdAt: track.createdAt,
        completedAt: track.completedAt ?? null,
        error: track.error,
        coverUrl: track.coverUrl ?? null,
        s3KeyCover: track.s3KeyCover ?? null,
        rating: track.rating ?? null,
        playCount: track.playCount ?? null,
        othersPlayCount: track.othersPlayCount ?? null,
      }));

    player.setPlayContext(playContext);

    if (player.autoPlayNext) {
      const index = playContext.findIndex((track) => track.id === selectedTrack.id);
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
      s3Key: selectedTrack.s3Key ?? null,
      s3KeyHd: selectedTrack.s3KeyHd ?? null,
      s3KeyMp3: selectedTrack.s3KeyMp3 ?? null,
      s3KeyOgg: selectedTrack.s3KeyOgg ?? null,
      duration: selectedTrack.duration,
      lyrics: selectedTrack.lyrics,
      lyricsTimestamps: selectedTrack.lyricsTimestamps,
      createdAt: selectedTrack.createdAt,
      completedAt: selectedTrack.completedAt ?? null,
      error: selectedTrack.error,
      coverUrl: selectedTrack.coverUrl ?? null,
      s3KeyCover: selectedTrack.s3KeyCover ?? null,
      rating: selectedTrack.rating ?? null,
      playCount: selectedTrack.playCount ?? null,
      othersPlayCount: selectedTrack.othersPlayCount ?? null,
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

  if (!selectedWorkspace) {
    return (
      <div className="h-screen bg-canvas overflow-hidden text-ink">
        <Sidebar credits={null} />
        <div className="h-[calc(100vh-var(--player-height))] flex items-center justify-center px-6" style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}>
          <div className=" border border-line bg-white/5 p-8 text-center">
            <p className="text-sm text-ink-muted">Workspace not found.</p>
            <button
              type="button"
              onClick={() => router.push("/workspaces")}
              className="mt-4 rounded-full border border-line bg-white/8 px-4 py-2 text-sm text-ink-muted transition-colors hover:bg-white/12 hover:text-ink"
            >
              Back to folders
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
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 pt-[73px] lg:pt-5">
          <div className="max-w-[1600px] mx-auto space-y-6">
            <section className="relative overflow-hidden px-1 py-2 sm:px-2">
              {headerCoverUrl ? (
                <div aria-hidden="true" className="absolute inset-0">
                  <img
                    src={headerCoverUrl}
                    alt=""
                    className="h-full w-full object-cover scale-125 blur-2xl opacity-55"
                    draggable={false}
                  />
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,255,255,0.12),transparent_45%),linear-gradient(135deg,rgba(9,9,13,0.35)_0%,rgba(9,9,13,0.86)_70%,rgba(9,9,13,0.98)_100%)]" />
                </div>
              ) : null}

              <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-[0.28em] text-ink-dim">
                    {selectedWorkspace.parentWorkspaceId ? "Subfolder" : "Workspace"}
                  </p>
                  <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight truncate">{selectedWorkspace.name}</h1>
                  <p className="text-sm text-ink-muted mt-1">
                    {selectedWorkspaceTracks.length} {selectedWorkspaceTracks.length === 1 ? "track" : "tracks"} in this folder.
                  </p>
                </div>

                {selectedWorkspace.id === DEFAULT_WORKSPACE_ID ? (
                  <span className="rounded-full border border-line bg-white/5 px-3 py-1 text-xs text-ink-dim">Default workspace</span>
                ) : null}
              </div>
            </section>

            <div className="flex items-center">
              <button
                type="button"
                onClick={backToFolderView}
                className="inline-flex items-center gap-1.5 text-sm text-ink/55 transition-colors hover:text-ink"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
                Back to folders
              </button>
            </div>

            <section className="space-y-4">
              <h2 className="text-base font-semibold">Tracks</h2>
              {loading ? (
                <div className=" border border-line bg-white/5 p-8 text-sm text-ink-muted">Loading tracks...</div>
              ) : selectedWorkspaceTracks.length > 0 ? (
                <TrackList
                  tracks={selectedWorkspaceTracks}
                  autoQueueAfterPlay
                  onSelect={openTrackDetails}
                  onDelete={handleDeleteTrack}
                  onAddToPlaylist={(trackId, playlistId, options) => addTrackToPlaylist(playlistId, trackId, options)}
                  playlists={playlists.map((playlist) => ({ id: playlist.id, name: playlist.name }))}
                  onTitleUpdate={(trackId, newTitle) =>
                    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, title: newTitle } : t)))
                  }
                  onArtistUpdate={(trackId, artistName) =>
                    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, artistName } : t)))
                  }
                />
              ) : (
                <div className=" border border-dashed border-line bg-white/[0.03] p-8 text-sm text-ink/55">
                  This {selectedWorkspace.parentWorkspaceId ? "subfolder" : "workspace"} has no tracks yet. Use track actions and choose Move To Workspace.
                </div>
              )}
            </section>

            {!selectedWorkspace.parentWorkspaceId && (
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">Subfolders</h2>
                  {showCreateFolder ? (
                    <div className="flex items-center gap-2 rounded-full border border-line bg-white/5 p-1.5">
                      <input
                        value={newFolderName}
                        onChange={(event) => setNewFolderName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") handleCreateFolder();
                          if (event.key === "Escape") {
                            setShowCreateFolder(false);
                            setNewFolderName("");
                          }
                        }}
                        placeholder="Subfolder name"
                        className="h-9 w-44 rounded-full bg-transparent px-3 text-sm text-ink placeholder:text-ink-dim outline-none"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={handleCreateFolder}
                        className="h-9 rounded-full bg-white px-4 text-sm font-medium text-black transition-colors hover:bg-accent-strong"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCreateFolder(false);
                          setNewFolderName("");
                        }}
                        className="h-9 rounded-full px-4 text-sm text-ink-muted transition-colors hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCreateFolder(true)}
                      className="rounded-full border border-line bg-white/5 px-3 py-1 text-sm text-ink-muted transition-colors hover:bg-white/10 hover:text-ink"
                    >
                      + Add Subfolder
                    </button>
                  )}
                </div>

                {selectedWorkspaceChildren.length > 0 ? (
                  <div className=" border border-line bg-white/[0.03] p-3">
                    <div className="space-y-1.5">
                      {selectedWorkspaceChildren.map((childWorkspace) => {
                        const childTracks = tracks.filter((track) => childWorkspace.trackIds.includes(track.id));
                        const childCover = getWorkspaceCoverCollage(childWorkspace.id, childTracks)[0];
                        return (
                          <div
                            key={childWorkspace.id}
                            className="group flex w-full items-center gap-3  border border-line bg-surface px-3 py-2 text-left transition-colors hover:bg-white/4"
                          >
                            <button
                              type="button"
                              onClick={() => openWorkspace(childWorkspace.id)}
                              className="flex min-w-0 flex-1 items-center gap-3 text-left"
                            >
                              <div className={`relative h-9 w-9 shrink-0 overflow-hidden  ${getWorkspaceSwatchClass(childWorkspace.id)}`}>
                                {childCover ? (
                                  <img src={childCover} alt={childWorkspace.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center">
                                    <svg className="h-4 w-4 text-ink-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-2v13M9 19a3 3 0 11-6 0 3 3 0 016 0zM21 17a3 3 0 11-6 0 3 3 0 016 0z" />
                                    </svg>
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-ink">{childWorkspace.name}</p>
                              </div>
                              <span className="text-xs text-ink-dim">{childTracks.length} tracks</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteWorkspace(childWorkspace)}
                              className="shrink-0 text-sm text-ink-dim transition-colors hover:text-red-400"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => openWorkspace(childWorkspace.id)}
                              className="shrink-0"
                              aria-label={`Open ${childWorkspace.name}`}
                            >
                              <svg className="h-4 w-4 text-ink-dim group-hover:text-ink-dim transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                              </svg>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className=" border border-dashed border-line bg-white/[0.03] p-5 text-sm text-ink/55">
                    No subfolders yet.
                  </div>
                )}
              </section>
            )}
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
                <p className="text-sm mt-3">Select a track to show track info and lyrics.</p>
              </div>
            )}
          </div>
        </ResizablePanel>
      </div>


      {pendingDeleteWorkspace && (
        <DeleteWorkspaceDialog
          workspaceName={pendingDeleteWorkspace.name}
          trackCount={pendingDeleteWorkspace.trackIds.length}
          onDeleteFolderOnly={() => {
            deleteWorkspace(pendingDeleteWorkspace.id);
            setPendingDeleteWorkspace(null);
          }}
          onDeleteFolderAndTracks={() => {
            deleteWorkspace(pendingDeleteWorkspace.id, { deleteTracks: true });
            setPendingDeleteWorkspace(null);
          }}
          onCancel={() => setPendingDeleteWorkspace(null)}
        />
      )}
    </div>
  );
}
