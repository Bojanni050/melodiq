"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import {
  useSidebarStore,
  usePlayerStore,
  useWorkspaceStore,
  usePlaylistStore,
  selectionModeFromEvent,
  DEFAULT_WORKSPACE_NAME,
  type SelectionMode,
  type Track,
} from "@/lib/store";
import { showToast } from "@/lib/toast";
import { useArchiveTracks, useHideTracks } from "@/lib/hooks/use-archive-tracks";
import type { ArchiveWarning } from "@/lib/archive-guards";
import { formatDuration } from "@/lib/track-utils";
import { isLyricsTaskSubmission } from "@/lib/parse-lyrics";
import TrackDnaPanel from "@/components/tracks/TrackDnaPanel";
import TrackOptionsMenu from "@/components/tracks/TrackOptionsMenu";
import TrackEditPanel from "@/components/tracks/TrackEditPanel";
import MoveToWorkspaceDialog from "@/components/tracks/MoveToWorkspaceDialog";
import MergeWorkspaceDialog from "@/components/tracks/MergeWorkspaceDialog";
import TrackDetail, { type TrackDetailTrack } from "@/components/TrackDetail";
import type { ReuseScope, TrackItem } from "@/components/tracks/types";
import { buildReusePayload } from "@/lib/reuse-prompt";
import ReuseConfirmDialog from "@/components/library/ReuseConfirmDialog";
import PlaylistPickerDialog from "@/components/tracks/PlaylistPickerDialog";
import CreatePlaylistDialog from "@/components/tracks/CreatePlaylistDialog";
import AlreadyInPlaylistDialog from "@/components/tracks/AlreadyInPlaylistDialog";
import ResizablePanel from "@/components/studio/ResizablePanel";

type GroupTrack = {
  id: string;
  title: string | null;
  promptSnippet: string | null;
  lyricsSnippet: string | null;
  hasCover: boolean;
  // Soft, not a lock: published / master / playlist members stay selectable,
  // the archive confirmation just spells out what would change.
  warnings: ArchiveWarning[];
  duration: number | null;
  status: string;
  releaseStatus: string | null;
  publishDate: string | null;
  playCount: number;
  lyricsTimestamps: string | null;
  instrumental: boolean;
  hasHd: boolean;
  stemsCount: number;
  mastersCount: number;
  // "up" is the heart (Favoriet).
  rating: string | null;
  // User-created playlists this track is in (system playlists excluded).
  playlistNames: string[];
  // Read by the right-hand Track Details panel, not shown in the row.
  language: string | null;
  provider: string;
  providerModel: string;
  prompt: string | null;
  createdAt: string | null;
  completedAt: string | null;
  error: string | null;
  artistName: string | null;
  composerName: string | null;
  writerName: string | null;
  // Smart Ordening: where the track currently lives. Shown as a chip so the
  // user sees what a bulk move would change. Null for Default Workspace rows
  // the server could not name (or tracks without an assignment yet).
  workspaceId: string | null;
  workspaceName: string | null;
  // Smart Archive-bescherming: true = deze track wordt bij (bulk)archiveren
  // overgeslagen. Standaard false.
  doNotArchive: boolean;
};

type SmartArchiveGroup = {
  id: string;
  score: number;
  matchedOn: string[];
  // Display label for the group's shared language, null when the members
  // disagree or none has a detected language.
  language: string | null;
  tracks: GroupTrack[];
};

const MATCH_LABELS: Record<string, string> = {
  lyrics: "Lyrics",
  prompt: "Prompt",
  audioDna: "Audio DNA",
  title: "Title",
  language: "Language",
};

// setSinkId (audio output routing) isn't in the standard DOM lib types yet.
type SinkableAudioElement = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

/** Maps a Smart Archive row to the shape the main player consumes. The page
 *  only fetches snippets, so lyrics/prompt are intentionally left empty here;
 *  playback and the player's own queue do not need them. */
function toPlayerTrack(track: GroupTrack): Track {
  return {
    id: track.id,
    title: track.title,
    provider: track.provider,
    providerModel: track.providerModel,
    prompt: track.prompt ?? "",
    status: track.status as Track["status"],
    audioUrl: null,
    audioUrlHd: null,
    s3Key: null,
    s3KeyHd: null,
    duration: track.duration,
    lyrics: null,
    createdAt: track.createdAt ?? "",
    completedAt: track.completedAt ?? null,
    error: track.error,
    coverUrl: track.hasCover ? `/api/tracks/${track.id}/cover` : null,
    s3KeyCover: null,
    rating: track.rating,
    lyricsTimestamps: track.lyricsTimestamps,
    instrumental: track.instrumental,
    artistName: track.artistName,
    composerName: track.composerName,
    writerName: track.writerName,
    releaseStatus: track.releaseStatus,
    publishDate: track.publishDate,
  };
}

/** Lightweight TrackItem stand-in for the shared dialogs. They read only the
 *  title (and the cover in the playlist picker), so the fields Smart Archive
 *  does not track are filled with neutral values. */
function groupTrackToTrackItem(track: GroupTrack): TrackItem {
  return {
    id: track.id,
    title: track.title,
    provider: track.provider,
    providerModel: track.providerModel,
    prompt: track.prompt ?? track.promptSnippet ?? "",
    lyrics: track.lyricsSnippet,
    status: "done",
    audioUrl: null,
    audioUrlHd: null,
    format: null,
    formatHd: null,
    duration: track.duration,
    createdAt: track.createdAt ?? "",
    completedAt: track.completedAt ?? null,
    error: null,
    s3KeyHd: null,
    rating: track.rating,
    coverUrl: track.hasCover ? `/api/tracks/${track.id}/cover` : null,
    instrumental: track.instrumental,
    lyricsTimestamps: track.lyricsTimestamps,
    releaseStatus: track.releaseStatus,
  };
}

function trackStatusBadge(track: GroupTrack): { color: string; label: string } | null {
  if (track.status === "pending") return { color: "bg-yellow-500/20 text-yellow-300", label: "Queued" };
  if (track.status === "generating") return { color: "bg-blue-500/20 text-blue-300", label: "Creating" };
  if (track.status === "failed") return { color: "bg-red-500/20 text-red-300", label: "Failed" };
  if (track.status === "done") {
    return track.playCount === 0
      ? { color: "bg-yellow-500/20 text-yellow-300", label: "New" }
      : { color: "bg-green-500/20 text-green-300", label: "Ready" };
  }
  return null;
}

export default function SmartArchivePage() {
  const router = useRouter();
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const isQHD = useSidebarStore((s) => s.isQHD);
  const isDesktop = useSidebarStore((s) => s.isDesktop);

  const [groups, setGroups] = useState<SmartArchiveGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkedByGroup, setCheckedByGroup] = useState<Record<string, Set<string>>>({});
  const [confirmGroup, setConfirmGroup] = useState<SmartArchiveGroup | null>(null);
  const [reuseConfirmTrack, setReuseConfirmTrack] = useState<{ track: TrackItem; scope: ReuseScope } | null>(null);
  const [moveGroup, setMoveGroup] = useState<SmartArchiveGroup | null>(null);
  // Add-to-playlist works on the checked selection, like the workspace move:
  // the picker lists playlists, then every checked track is added at once.
  const [playlistGroup, setPlaylistGroup] = useState<SmartArchiveGroup | null>(null);
  const [playlistCreateGroup, setPlaylistCreateGroup] = useState<SmartArchiveGroup | null>(null);
  const [showCreatePlaylistDialog, setShowCreatePlaylistDialog] = useState(false);
  const [alreadyInPlaylistInfo, setAlreadyInPlaylistInfo] = useState<{
    playlistId: string;
    playlistName: string;
    duplicateIds: string[];
    addedCount: number;
  } | null>(null);
  const [showAlreadyInPlaylistDialog, setShowAlreadyInPlaylistDialog] = useState(false);
  const [showMergeWorkspaceDialog, setShowMergeWorkspaceDialog] = useState(false);
  const [pendingWorkspaceMerge, setPendingWorkspaceMerge] = useState<{ id: string; name: string } | null>(null);
  const [dnaOpenIds, setDnaOpenIds] = useState<Set<string>>(new Set());
  const [dnaMountedIds, setDnaMountedIds] = useState<Set<string>>(new Set());

  // Right-hand Track Details panel. Slim Archive owns its own track list, so the
  // shared useTrackDetailsPanel hook is given the flattened groups; it only ever
  // reads `.id`, which keeps the panel following the now-playing track exactly
  // like it does on the Library and Archive pages.
  const [detailTrackId, setDetailTrackId] = useState<string | null>(null);
  const [showDetailPanel, setShowDetailPanel] = useState(false);
  const rightPanelWidth = usePlayerStore((s) => s.rightPanelWidth);
  const setRightPanelWidth = usePlayerStore((s) => s.setRightPanelWidth);
  // Edit Track Details: the same full edit panel the Library opens from its
  // row menu. The menu entry already existed here but had no handler, so it
  // did nothing on this page.
  const [editingTrack, setEditingTrack] = useState<TrackItem | null>(null);

  const allTracks = useMemo(() => groups.flatMap((group) => group.tracks), [groups]);

  // Suggestions for the edit panel's artist/composer/writer fields, gathered
  // from the tracks this page already loaded (the Library does the same).
  const knownArtistNames = useMemo(
    () => Array.from(new Set(allTracks.map((t) => t.artistName).filter((n): n is string => Boolean(n)))),
    [allTracks]
  );
  const knownComposerNames = useMemo(
    () => Array.from(new Set(allTracks.map((t) => t.composerName).filter((n): n is string => Boolean(n)))),
    [allTracks]
  );
  const knownWriterNames = useMemo(
    () => Array.from(new Set(allTracks.map((t) => t.writerName).filter((n): n is string => Boolean(n)))),
    [allTracks]
  );

  const detailTrack = useMemo(() => {
    if (!detailTrackId) return null;
    const groupTrack = allTracks.find((t) => t.id === detailTrackId);
    if (!groupTrack) return null;
    return {
      ...groupTrack,
      createdAt: groupTrack.createdAt ?? "",
      completedAt: groupTrack.completedAt ?? null,
      prompt: groupTrack.prompt ?? "",
      // The API only returns snippets; the panel shows the full text where it
      // matters and the snippet is still useful in the prompt block.
      lyrics: groupTrack.lyricsSnippet,
      status: (groupTrack.status as TrackDetailTrack["status"]) ?? "done",
      coverUrl: groupTrack.hasCover ? `/api/tracks/${groupTrack.id}/cover` : null,
    } as unknown as TrackDetailTrack;
  }, [detailTrackId, allTracks]);

  // Shift-click range anchor, per group. Held in a ref rather than state: it is
  // read inside the same click handler that writes it, and `fetchGroups` needs to
  // read the current value without re-creating the callback on every change.
  const checkedAnchorRef = useRef<Record<string, string | null>>({});

  // Ids a Shift-click range may span, per group. Every track is selectable now
  // that archiving is a soft choice, so this is the full group membership.
  const selectableTrackIdsByGroup = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const group of groups) {
      map[group.id] = group.tracks.map((t) => t.id);
    }
    return map;
  }, [groups]);

  function toggleDna(trackId: string) {
    setDnaOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
    setDnaMountedIds((prev) => (prev.has(trackId) ? prev : new Set(prev).add(trackId)));
  }

  const { archiving, archiveResults, archiveTrackIds, clearArchiveResults } = useArchiveTracks();
  const { hiding, hideTrackIds } = useHideTracks();

  // Smart Ordening: bulk move of the checked selection to a workspace. The
  // store persists per track via PATCH /api/tracks/[id], so no new endpoint
  // is needed; groups stay visible afterwards (a workspace move does not
  // change similarity).
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const moveTracksToWorkspace = useWorkspaceStore((s) => s.moveTracksToWorkspace);
  const ensureWorkspace = useWorkspaceStore((s) => s.ensureWorkspace);
  const hydrateWorkspacesFromServer = useWorkspaceStore((s) => s.hydrateWorkspacesFromServer);

  // Add to playlist. Smart Archive keeps its own checked selection instead of
  // the global one, so the picker is handed the ids explicitly below.
  const playlists = usePlaylistStore((s) => s.playlists);
  const addTrackToPlaylist = usePlaylistStore((s) => s.addTrackToPlaylist);
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist);
  const loadPlaylists = usePlaylistStore((s) => s.loadPlaylists);

  useEffect(() => {
    void loadPlaylists();
  }, [loadPlaylists]);

  useEffect(() => {
    let active = true;
    void fetch("/api/workspaces")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.workspaces)) hydrateWorkspacesFromServer(data.workspaces);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [hydrateWorkspacesFromServer]);

  // Same derivation as TrackOptionsMenu, so the bulk dialog lists the same tree.
  const orderedWorkspaceOptions = useMemo(() => {
    const roots = workspaces.filter((w) => !w.parentWorkspaceId);
    const childrenByParent = new Map<string, typeof workspaces>();
    workspaces
      .filter((w) => w.parentWorkspaceId)
      .forEach((child) => {
        const list = childrenByParent.get(child.parentWorkspaceId!) ?? [];
        list.push(child);
        childrenByParent.set(child.parentWorkspaceId!, list);
      });
    return roots.flatMap((root) => [
      { workspace: root, depth: 0 },
      ...(childrenByParent.get(root.id) ?? []).map((child) => ({
        workspace: child,
        depth: 1,
      })),
    ]);
  }, [workspaces]);

  const workspaceDisplayNameById = useMemo(
    () => new Map(workspaces.map((w) => [w.id, w.name])),
    [workspaces]
  );
  const workspaceCoverById = useMemo(
    () => new Map<string, string | null>(workspaces.map((w) => [w.id, null])),
    [workspaces]
  );

  // Independent preview player — a separate <audio> element from the app's
  // global player, so comparing candidates doesn't interrupt whatever is
  // already playing. Optionally routed to a different output device below.
  const previewAudioRef = useRef<SinkableAudioElement | null>(null);
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  // The main player owns the row's regular play button; the preview element
  // above stays an independent second output.
  const currentTrackId = usePlayerStore((s) => s.currentTrack?.id ?? null);
  const isMainPlaying = usePlayerStore((s) => s.isPlaying);
  const [outputSupported, setOutputSupported] = useState(false);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedOutputId, setSelectedOutputId] = useState<string>("");
  const [outputMenuOpen, setOutputMenuOpen] = useState(false);
  const [outputError, setOutputError] = useState<string | null>(null);

  useEffect(() => {
    const audio: SinkableAudioElement = new Audio();
    audio.preload = "none";
    previewAudioRef.current = audio;
    setOutputSupported(typeof audio.setSinkId === "function");
    const onPlay = () => setPreviewPlaying(true);
    const onPause = () => setPreviewPlaying(false);
    const onEnded = () => setPreviewPlaying(false);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    return () => {
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.pause();
      audio.src = "";
    };
  }, []);

  // Regular play: goes through the app's global player, exactly like the
  // Library and Archive rows. The queue is scoped to the track's own group,
  // since those are the versions the user is comparing.
  function playTrackInMainPlayer(track: GroupTrack) {
    const player = usePlayerStore.getState();
    if (player.currentTrack?.id === track.id) {
      player.setIsPlaying(!player.isPlaying);
      return;
    }

    const group = groups.find((g) => g.tracks.some((t) => t.id === track.id));
    const context = (group?.tracks ?? [track])
      .filter((t) => t.status === "done")
      .map(toPlayerTrack);

    player.setPlayContext(context);
    if (player.autoPlayNext) {
      const index = context.findIndex((t) => t.id === track.id);
      if (index >= 0) player.setQueue(context.slice(index + 1));
    }
    player.playTrackFromGesture(toPlayerTrack(track));
  }

  function playTrackById(trackId: string) {
    const track = allTracks.find((t) => t.id === trackId);
    if (track) playTrackInMainPlayer(track);
  }

  function togglePreview(trackId: string) {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (previewTrackId === trackId) {
      if (audio.paused) void audio.play().catch(() => {});
      else audio.pause();
      return;
    }
    audio.pause();
    audio.src = `/api/tracks/${trackId}/stream`;
    setPreviewTrackId(trackId);
    void audio.play().catch(() => {});
  }

  async function handleOutputButtonClick() {
    if (!outputSupported) return;
    setOutputError(null);
    try {
      if (outputDevices.length === 0 || outputDevices.every((d) => !d.label)) {
        // Device labels are only exposed after a permission grant.
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        const devices = await navigator.mediaDevices.enumerateDevices();
        setOutputDevices(devices.filter((d) => d.kind === "audiooutput"));
      }
      setOutputMenuOpen((open) => !open);
    } catch {
      setOutputError("Couldn't access audio output devices — check your browser's microphone/sound permissions.");
    }
  }

  async function applyOutputDevice(deviceId: string) {
    const audio = previewAudioRef.current;
    if (!audio?.setSinkId) return;
    try {
      await audio.setSinkId(deviceId);
      setSelectedOutputId(deviceId);
    } catch {
      setOutputError("Couldn't switch to that output device.");
    }
    setOutputMenuOpen(false);
  }

  const fetchGroups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/smart-archive");
      if (res.ok) {
        const data = await res.json();
        const nextGroups: SmartArchiveGroup[] = data.groups || [];
        setGroups(nextGroups);
        // Drop anchors for groups that no longer exist, otherwise a later
        // Shift-click could resolve to an anchor from a stale group id.
        const liveGroupIds = new Set(nextGroups.map((g) => g.id));
        checkedAnchorRef.current = Object.fromEntries(
          Object.entries(checkedAnchorRef.current).filter(([groupId]) => liveGroupIds.has(groupId))
        );
        setCheckedByGroup((prev) => {
          const next: Record<string, Set<string>> = {};
          for (const group of nextGroups) {
            // Nothing is preselected — the user must explicitly check each
            // track before archiving it.
            next[group.id] = prev[group.id]
              ? new Set(Array.from(prev[group.id]).filter((id) => group.tracks.some((t) => t.id === id)))
              : new Set<string>();
          }
          return next;
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchGroups();
  }, [fetchGroups]);

  function goToTrackInLibrary(trackId: string) {
    sessionStorage.setItem("melodiq-jump-to-track", trackId);
    router.push("/library");
  }

  function toggleTrack(groupId: string, trackId: string, mode: SelectionMode) {
    setCheckedByGroup((prev) => {
      const current = new Set(prev[groupId] ?? []);
      const anchor = checkedAnchorRef.current[groupId] ?? null;

      if (mode === "range") {
        // Ranges span the group's full membership; every track is selectable
        // now that archiving warns instead of blocking.
        const selectableIds = selectableTrackIdsByGroup[groupId] ?? [];
        const anchorIndex = anchor ? selectableIds.indexOf(anchor) : -1;
        const targetIndex = selectableIds.indexOf(trackId);

        if (targetIndex >= 0) {
          if (anchorIndex < 0) {
            current.add(trackId);
          } else {
            const start = Math.min(anchorIndex, targetIndex);
            const end = Math.max(anchorIndex, targetIndex);
            selectableIds.slice(start, end + 1).forEach((id) => current.add(id));
          }
        }
      } else if (current.has(trackId)) {
        current.delete(trackId);
      } else {
        current.add(trackId);
      }

      return { ...prev, [groupId]: current };
    });

    // An additive (Ctrl/Cmd) click must not move the anchor, so a following
    // Shift-click still spans from the original row.
    if (mode !== "additive") {
      checkedAnchorRef.current = { ...checkedAnchorRef.current, [groupId]: trackId };
    }
  }

  // Selects or clears every track in one group. Early-out only when the group is
  // empty, which cannot happen for a rendered group, so this is a safety net.
  function toggleSelectAllGroup(groupId: string) {
    const selectableIds = selectableTrackIdsByGroup[groupId] ?? [];
    if (selectableIds.length === 0) return;

    setCheckedByGroup((prev) => {
      const current = prev[groupId] ?? new Set<string>();
      const allSelected = selectableIds.every((id) => current.has(id));
      const next = new Set(current);
      selectableIds.forEach((id) => (allSelected ? next.delete(id) : next.add(id)));
      return { ...prev, [groupId]: next };
    });

    // Point the anchor at the first selectable row so a following Shift-click
    // spans from the start of the group rather than from a stale position.
    checkedAnchorRef.current = { ...checkedAnchorRef.current, [groupId]: selectableIds[0] };
  }

  // Hiding needs no confirmation dialog: nothing is deleted, so there is no
  // irreversible action to warn about. The group is refetched afterwards so the
  // hidden tracks drop out of every group they appeared in.
  async function handleHideGroupClick(group: SmartArchiveGroup) {
    const ids = Array.from(checkedByGroup[group.id] ?? []);
    if (ids.length === 0) return;
    const getTitle = (trackId: string) => group.tracks.find((t) => t.id === trackId)?.title || "Untitled";
    await hideTrackIds(ids, getTitle);
    await fetchGroups();
  }

  function handleArchiveGroupClick(group: SmartArchiveGroup) {
    const ids = checkedByGroup[group.id] ?? new Set<string>();
    if (ids.size === 0) return;
    if (archivableTracksOfGroup(group).length === 0) {
      showToast({ title: "All selected tracks are marked “Do not archive”", tone: "info" });
      return;
    }
    setConfirmGroup(group);
  }

  // Smart Ordening: opens the workspace picker for the checked selection.
  // Nothing moves until the user picks a workspace (or creates one) in the
  // dialog. Groups stay visible afterwards by design.
  function handleMoveGroupClick(group: SmartArchiveGroup) {
    const ids = checkedByGroup[group.id] ?? new Set<string>();
    if (ids.size === 0) return;
    setPendingWorkspaceMerge(null);
    setShowMergeWorkspaceDialog(false);
    setMoveGroup(group);
  }

  function moveGroupSelectedIds(group: SmartArchiveGroup): string[] {
    return Array.from(checkedByGroup[group.id] ?? []);
  }

  // Add the checked tracks to a playlist. The store persists per track, exactly
  // like the library's multi-select add, so duplicates are filtered here and any
  // that remain are reported with the same dialog the library uses.
  function handlePlaylistGroupClick(group: SmartArchiveGroup) {
    if (moveGroupSelectedIds(group).length === 0) return;
    setPlaylistGroup(group);
  }

  // Playlist chips come from the API payload, so paint the new name locally
  // right away; a later refetch returns the same values.
  function markPlaylistOnGroups(trackIds: string[], playlistName: string) {
    const ids = new Set(trackIds);
    setGroups((prev) =>
      prev.map((group) => ({
        ...group,
        tracks: group.tracks.map((track) =>
          ids.has(track.id) && !track.playlistNames.includes(playlistName)
            ? { ...track, playlistNames: [...track.playlistNames, playlistName] }
            : track
        ),
      }))
    );
  }

  // Same local-paint approach for a playlist removal from the row menu:
  // drop the name from the chip right away instead of waiting for a refetch.
  function removePlaylistFromGroups(trackIds: string[], playlistName: string) {
    const ids = new Set(trackIds);
    setGroups((prev) =>
      prev.map((group) => ({
        ...group,
        tracks: group.tracks.map((track) =>
          ids.has(track.id) && track.playlistNames.includes(playlistName)
            ? { ...track, playlistNames: track.playlistNames.filter((name) => name !== playlistName) }
            : track
        ),
      }))
    );
  }

  // Workspace chips come from the API payload too. Paint the new workspace
  // locally right away: the store's PATCH is fire-and-forget, so an immediate
  // refetch can race it and paint the stale workspace back over the row.
  function markWorkspaceOnGroups(trackIds: string[], workspaceId: string | null, workspaceName: string) {
    const ids = new Set(trackIds);
    setGroups((prev) =>
      prev.map((group) => ({
        ...group,
        tracks: group.tracks.map((track) =>
          ids.has(track.id) ? { ...track, workspaceId, workspaceName } : track
        ),
      }))
    );
  }

  // Single-track row menu callbacks: patch just that track's chips so the row
  // reflects the action immediately, without reloading every group.
  function handleTrackPlaylistAdded(trackId: string, playlistName: string) {
    markPlaylistOnGroups([trackId], playlistName);
  }

  function handleTrackPlaylistRemoved(trackId: string, playlistName: string) {
    removePlaylistFromGroups([trackId], playlistName);
  }

  function handleTrackWorkspaceMoved(trackId: string, workspaceName: string) {
    const workspaceId =
      workspaces.find((w) => w.name === workspaceName)?.id ?? null;
    markWorkspaceOnGroups([trackId], workspaceId, workspaceName);
  }

  function addGroupTracksToPlaylist(
    playlistId: string,
    playlistName: string,
    trackIds: string[],
    options?: { allowDuplicate?: boolean }
  ) {
    if (trackIds.length === 0) return;
    trackIds.forEach((id) => addTrackToPlaylist(playlistId, id, options));
    markPlaylistOnGroups(trackIds, playlistName);
  }

  function handleAddGroupToPlaylist(playlistId: string, playlistName: string) {
    if (!playlistGroup) return;
    const ids = moveGroupSelectedIds(playlistGroup);
    const playlist = playlists.find((p) => p.id === playlistId);
    const existingIds = new Set(playlist?.trackIds ?? []);
    const duplicateIds = ids.filter((id) => existingIds.has(id));
    const newIds = ids.filter((id) => !existingIds.has(id));

    addGroupTracksToPlaylist(playlistId, playlistName, newIds);

    if (duplicateIds.length > 0) {
      setAlreadyInPlaylistInfo({ playlistId, playlistName, duplicateIds, addedCount: newIds.length });
      setShowAlreadyInPlaylistDialog(true);
    } else if (newIds.length > 0) {
      showToast({
        title: `Added ${newIds.length} track${newIds.length === 1 ? "" : "s"} to ${playlistName}`,
        tone: "success",
      });
    }
    setPlaylistGroup(null);
  }

  function confirmAlreadyInPlaylistAdd() {
    if (!alreadyInPlaylistInfo) return;
    addGroupTracksToPlaylist(
      alreadyInPlaylistInfo.playlistId,
      alreadyInPlaylistInfo.playlistName,
      alreadyInPlaylistInfo.duplicateIds,
      { allowDuplicate: true }
    );
    setAlreadyInPlaylistInfo(null);
    setShowAlreadyInPlaylistDialog(false);
  }

  function handleCreatePlaylistForGroup(name: string) {
    const group = playlistCreateGroup;
    setShowCreatePlaylistDialog(false);
    setPlaylistCreateGroup(null);
    if (!group) return;
    const ids = moveGroupSelectedIds(group);
    const playlistId = createPlaylist(name);
    if (!playlistId || ids.length === 0) return;
    // createPlaylist returns an existing playlist when the name already exists,
    // so filter against its current contents instead of assuming it is empty.
    const target = usePlaylistStore.getState().playlists.find((p) => p.id === playlistId);
    const existingIds = new Set(target?.trackIds ?? []);
    const newIds = ids.filter((id) => !existingIds.has(id));
    addGroupTracksToPlaylist(playlistId, name.trim(), newIds);
    if (newIds.length > 0) {
      showToast({
        title: `Added ${newIds.length} track${newIds.length === 1 ? "" : "s"} to ${name.trim()}`,
        tone: "success",
      });
    }
  }

  function handleMoveGroupToWorkspace(workspaceId: string) {
    if (!moveGroup) return;
    const ids = moveGroupSelectedIds(moveGroup);
    if (ids.length === 0) {
      setMoveGroup(null);
      return;
    }
    moveTracksToWorkspace(workspaceId, ids);
    // Paint the new workspace chip locally; a refetch could race the
    // fire-and-forget PATCH and briefly (or permanently) show the old one.
    markWorkspaceOnGroups(
      ids,
      workspaceId,
      workspaceDisplayNameById.get(workspaceId) ?? DEFAULT_WORKSPACE_NAME
    );
    setMoveGroup(null);
  }

  async function handleCreateWorkspaceForGroup(name: string) {
    if (!moveGroup) return;
    const ids = moveGroupSelectedIds(moveGroup);
    // ensureWorkspace is awaited (unlike the sync createWorkspace) so the
    // workspace exists server-side before the tracks are assigned to it.
    const workspaceId = await ensureWorkspace(name);
    if (!workspaceId) return;
    if (ids.length > 0) moveTracksToWorkspace(workspaceId, ids);
    markWorkspaceOnGroups(ids, workspaceId, name.trim());
    setMoveGroup(null);
  }

  function handleMergeWorkspaceTriggerForGroup(existingWorkspace: { id: string; name: string }) {
    setPendingWorkspaceMerge({ id: existingWorkspace.id, name: existingWorkspace.name });
    setShowMergeWorkspaceDialog(true);
  }

  function confirmWorkspaceMergeForGroup() {
    if (!moveGroup || !pendingWorkspaceMerge) return;
    const ids = moveGroupSelectedIds(moveGroup);
    if (ids.length > 0) moveTracksToWorkspace(pendingWorkspaceMerge.id, ids);
    markWorkspaceOnGroups(ids, pendingWorkspaceMerge.id, pendingWorkspaceMerge.name);
    setPendingWorkspaceMerge(null);
    setShowMergeWorkspaceDialog(false);
    setMoveGroup(null);
  }

  async function executeArchiveConfirmedGroup() {
    if (!confirmGroup) return;
    const group = confirmGroup;
    const ids = archivableTracksOfGroup(group).map((t) => t.id);
    if (ids.length === 0) {
      setConfirmGroup(null);
      return;
    }
    const getTitle = (trackId: string) => group.tracks.find((t) => t.id === trackId)?.title || "Untitled";
    await archiveTrackIds(ids, getTitle);
    setConfirmGroup(null);
    await fetchGroups();
  }

  // Reuse Prompt hands the track over to the Studio. It was missing here
  // entirely, and because the menu entry was rendered unconditionally the
  // button existed but did nothing — hence "it doesn't work from Smart Archive".
  // The dialog always opens, because it also asks the title question.
  function performReusePrompt(
    track: TrackItem,
    scope: ReuseScope,
    answers: { clearTitle: boolean; resetVoice: boolean }
  ) {
    sessionStorage.setItem("melodiq-reuse-prompt-payload", JSON.stringify(buildReusePayload(track, scope, answers)));
    router.push("/studio");
  }

  function handleReusePrompt(track: TrackItem, scope: ReuseScope) {
    setReuseConfirmTrack({ track, scope });
  }

  // Single-track hide/archive from the row's options menu. The group-level
  // buttons act on the selection; these act on one track and use the same hooks,
  // so the result reporting and the refetch stay identical.
  async function handleHideSingle(track: GroupTrack) {
    await hideTrackIds([track.id], () => track.title || "Untitled");
    await fetchGroups();
  }

  // A track can be protected from archiving with the "Do not archive" toggle.
  // Every archive path filters on it here, so the bulk dialog, the single-row
  // menu and the actual POST loop all agree on what may be archived.
  function archivableTracksOfGroup(group: SmartArchiveGroup): GroupTrack[] {
    const checked = checkedByGroup[group.id] ?? new Set<string>();
    return group.tracks.filter((t) => checked.has(t.id) && !t.doNotArchive);
  }

  // A protected track leaves the page: Smart Archive only lists cleanup
  // candidates. Removing it locally (and dropping a group that falls below two
  // members, like the API does) keeps the list honest until the next fetch.
  function removeTrackFromGroups(trackId: string) {
    setGroups((prev) =>
      prev
        .map((group) => ({
          ...group,
          tracks: group.tracks.filter((t) => t.id !== trackId),
        }))
        .filter((group) => group.tracks.length >= 2)
    );
    setCheckedByGroup((prev) => {
      const next: Record<string, Set<string>> = {};
      for (const [groupId, ids] of Object.entries(prev)) {
        if (!ids.has(trackId)) {
          next[groupId] = ids;
          continue;
        }
        const copy = new Set(ids);
        copy.delete(trackId);
        next[groupId] = copy;
      }
      return next;
    });
  }

  async function patchDoNotArchive(trackId: string, value: boolean): Promise<boolean> {
    try {
      const res = await fetch(`/api/tracks/${trackId}/do-not-archive`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doNotArchive: value }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Flip the persisted protection flag. Turning it on excludes the track from
  // Smart Archive, so the row disappears right away; the toast offers an undo
  // because there is no row left to uncheck. Turning it off only happens from
  // that undo (or a future view) and refetches, since the track has to come back.
  async function setDoNotArchive(track: GroupTrack, value: boolean) {
    if (!value) {
      const ok = await patchDoNotArchive(track.id, false);
      if (!ok) {
        showToast({ title: "Couldn't update “Do not archive”", tone: "error" });
        return;
      }
      await fetchGroups();
      return;
    }

    removeTrackFromGroups(track.id);
    const ok = await patchDoNotArchive(track.id, true);
    if (!ok) {
      showToast({ title: "Couldn't update “Do not archive”", tone: "error" });
      await fetchGroups();
      return;
    }
    showToast({
      title: "Excluded from Smart Archive",
      message: `“${track.title || "Untitled"}” is marked “Do not archive” and won't show up here.`,
      action: { label: "Undo", onClick: () => void setDoNotArchive(track, false) },
    });
  }

  function toggleDoNotArchive(track: GroupTrack) {
    void setDoNotArchive(track, !track.doNotArchive);
  }

  function handleArchiveSingle(track: GroupTrack) {
    if (track.doNotArchive) {
      showToast({ title: "This track is marked “Do not archive”", tone: "info" });
      return;
    }
    const group = groups.find((g) => g.tracks.some((t) => t.id === track.id));
    if (!group) return;
    // Reuse the existing confirmation flow by pre-selecting just this track,
    // so the user sees the same warnings and deletion summary as a bulk archive.
    setCheckedByGroup((prev) => ({ ...prev, [group.id]: new Set([track.id]) }));
    setConfirmGroup(group);
  }

  const selectedOutputLabel = outputDevices.find((d) => d.deviceId === selectedOutputId)?.label;
  const confirmTracks = confirmGroup ? archivableTracksOfGroup(confirmGroup) : [];
  // Selected tracks the user protected from archiving. The dialog mentions
  // them instead of silently dropping them from the count.
  const confirmSkippedCount = confirmGroup
    ? (checkedByGroup[confirmGroup.id]?.size ?? 0) - confirmTracks.length
    : 0;
  const moveTracks = moveGroup
    ? moveGroup.tracks.filter((t) => (checkedByGroup[moveGroup.id] ?? new Set()).has(t.id))
    : [];
  // Add-to-playlist dialog input: the checked tracks of the group it was opened
  // from, plus a title/cover stand-in for the picker's create-suggestion.
  const playlistTracks = playlistGroup
    ? playlistGroup.tracks.filter((t) => (checkedByGroup[playlistGroup.id] ?? new Set()).has(t.id))
    : [];
  const playlistDialogTrack: TrackItem | null = playlistTracks.length
    ? groupTrackToTrackItem(playlistTracks[0])
    : null;
  const playlistTrackIds = playlistTracks.map((t) => t.id);
  // Thumbnails for the playlist picker; it only reads coverUrl.
  const playlistPickerTracksById = useMemo(() => {
    const map = new Map<string, TrackItem>();
    for (const track of allTracks) map.set(track.id, groupTrackToTrackItem(track));
    return map;
  }, [allTracks]);
  // The bulk dialog only reads title/prompt for its create-field suggestion,
  // so a lightweight stand-in built from the first selected track is enough.
  const moveDialogTrack: TrackItem | null = moveTracks.length
    ? groupTrackToTrackItem(moveTracks[0])
    : null;

  return (
    <div className="relative h-screen bg-canvas overflow-hidden text-ink">
      <Sidebar credits={null} />

      <div
        className="h-[calc(100vh-var(--player-height)-var(--non-admin-header-height,0px))] flex"
        style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}
      >
        <main className="relative z-10 min-w-0 flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 pt-18.25 lg:pt-5">
          <div className="max-w-400 mx-auto space-y-6">
            <section className="px-1 py-2 sm:px-2 flex items-start justify-between gap-4 flex-wrap">
              <div>
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Smart Archive</h1>
                <p className="text-sm text-ink-dim mt-1 max-w-2xl">
                  Tracks grouped by similar lyrics, prompt, and audio DNA — play them to compare, then archive
                  them or move them to a workspace (Smart Ordening). Nothing happens automatically.
                </p>
              </div>

              {outputSupported && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={handleOutputButtonClick}
                    className="h-9 rounded-full border border-line bg-white/5 px-3 text-xs font-medium text-ink-muted hover:text-ink hover:bg-white/10 transition-colors flex items-center gap-1.5"
                    title="Choose which speaker/sound card preview playback goes through"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5L6 9H2v6h4l5 4V5zM19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07" />
                    </svg>
                    {selectedOutputLabel || "Preview output: default"}
                  </button>
                  {outputMenuOpen && (
                    <div className="absolute right-0 mt-2 w-64  border border-line bg-surface shadow-2xl py-1.5 z-20">
                      <button
                        type="button"
                        onClick={() => applyOutputDevice("")}
                        className={`w-full text-left px-3 py-1.5 text-sm hover:bg-white/5 ${selectedOutputId === "" ? "text-ink" : "text-ink-muted"}`}
                      >
                        Default output
                      </button>
                      {outputDevices.map((device) => (
                        <button
                          key={device.deviceId}
                          type="button"
                          onClick={() => applyOutputDevice(device.deviceId)}
                          className={`w-full text-left px-3 py-1.5 text-sm truncate hover:bg-white/5 ${selectedOutputId === device.deviceId ? "text-ink" : "text-ink-muted"}`}
                        >
                          {device.label || "Unnamed output device"}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {outputError && (
              <p className="text-xs text-amber-400/80 px-1">{outputError}</p>
            )}

            {archiveResults && (
              <div className=" border border-line bg-white/5 p-4 flex items-start justify-between gap-3">
                <p className="text-sm text-ink-muted">
                  Archived {archiveResults.archivedCount} track{archiveResults.archivedCount === 1 ? "" : "s"}.
                  {archiveResults.failed.length > 0 ? ` ${archiveResults.failed.length} failed.` : ""}
                </p>
                <button onClick={clearArchiveResults} className="text-ink-dim hover:text-ink-muted transition-colors shrink-0">
                  ✕
                </button>
              </div>
            )}

            {loading ? (
              <div className=" border border-line bg-white/5 p-8 flex items-center gap-3 text-sm text-ink-muted">
                <img src="/images/loader.gif" alt="" className="h-10 w-10 object-contain shrink-0" />
                <span>Scanning your library…</span>
              </div>
            ) : groups.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 gap-3 text-ink-dim">
                <p className="text-sm">No duplicate or variant tracks found.</p>
              </div>
            ) : (
              <div className="space-y-5">
                {groups.map((group) => {
                  const checked = checkedByGroup[group.id] ?? new Set<string>();
                  // Archive acts only on the checked tracks that are not protected
                  // by the "Do not archive" toggle, so the button counts those.
                  const archivableCount = group.tracks.filter((t) => checked.has(t.id) && !t.doNotArchive).length;
                  const selectableIds = selectableTrackIdsByGroup[group.id] ?? [];
                  const selectableCount = selectableIds.length;
                  const selectedSelectableCount = selectableIds.filter((id) => checked.has(id)).length;
                  const allSelected = selectableCount > 0 && selectedSelectableCount === selectableCount;
                  const someSelected = selectedSelectableCount > 0 && !allSelected;
                  return (
                    <div key={group.id} className=" border border-line bg-white/5 overflow-hidden">
                      <div className="flex items-center gap-2 flex-wrap px-4 py-3 border-b border-line">
                        {group.matchedOn.map((signal) => (
                          <span key={signal} className="text-xs rounded-full bg-accent/20 text-accent px-2.5 py-1">
                            {MATCH_LABELS[signal] ?? signal} {Math.round(group.score * 100)}%
                          </span>
                        ))}
                        {group.language && (
                          <span
                            className="text-xs rounded-full bg-white/5 text-ink-muted px-2.5 py-1"
                            title="All tracks in this group share this lyrics language"
                          >
                            {group.language}
                          </span>
                        )}
                        {selectableCount > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleSelectAllGroup(group.id)}
                            className="ml-auto inline-flex items-center gap-1.5 text-xs text-ink-dim hover:text-ink transition-colors"
                            title={allSelected ? "Deselect all tracks in this group" : "Select all tracks in this group"}
                          >
                            {/* Mirrors the main track list: a filled dot when all
                                are selected, a dimmed one for a partial
                                selection, an empty ring otherwise. */}
                            <span
                              className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                allSelected
                                  ? "bg-blue-500"
                                  : someSelected
                                    ? "bg-blue-500/50"
                                    : "border-2 border-line/20"
                              }`}
                            >
                              {(allSelected || someSelected) && (
                                <svg className="w-2.5 h-2.5 text-ink" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                </svg>
                              )}
                            </span>
                            {allSelected ? "Deselect all" : "Select all"}
                          </button>
                        )}
                      </div>

                      <div className="divide-y divide-white/5">
                        {group.tracks.map((track) => {
                          const badge = trackStatusBadge(track);
                          const isPlayable = track.status === "done";
                          // Main-player state drives the cover button and the
                          // "Now playing" chip; the preview keeps its own state.
                          const isThisPlaying = currentTrackId === track.id && isMainPlaying;
                          const isThisPreviewing = previewTrackId === track.id && previewPlaying;
                          const hasTcl = !!track.lyricsTimestamps && !isLyricsTaskSubmission(track.lyricsTimestamps);
                          const dnaOpen = dnaOpenIds.has(track.id);
                          return (
                            <div key={track.id}>
                            <div
                              className={`flex items-center gap-3 px-4 py-3 transition-colors ${
                                checked.has(track.id)
                                  ? "bg-accent/[0.06]"
                                  : track.warnings.length > 0
                                    ? "bg-amber-500/[0.04]"
                                    : ""
                              }`}
                              // Shift/Ctrl-click anywhere on the row adjusts the
                              // selection, just like a Library track card. A plain
                              // click stays neutral so the play/title/menu buttons
                              // keep their own behaviour, and the checkbox handles
                              // its own click without bubbling here.
                              onClick={(e) => {
                                const mode = selectionModeFromEvent(e);
                                if (mode === "toggle") return;
                                // Shift-click can leave a native text selection
                                // across the rows; clear it so the range highlight
                                // does not look like a broken selection.
                                window.getSelection()?.removeAllRanges();
                                toggleTrack(group.id, track.id, mode);
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked.has(track.id)}
                                // onClick rather than onChange: React's synthetic
                                // change event carries no modifier keys, and this
                                // checkbox is controlled — the state update is the
                                // only thing that decides the new checked value.
                                // readOnly keeps React from also treating it as an
                                // uncontrolled field.
                                readOnly
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleTrack(group.id, track.id, selectionModeFromEvent(e));
                                }}
                                className="shrink-0"
                                title={track.warnings.length > 0
                                  ? `Let op bij archiveren: ${track.warnings.map((w) => w.detail).join(" ")}`
                                  : "Select — hold Shift to select a range, or Ctrl/Cmd to add one track"}
                              />

                              <button
                                type="button"
                                onClick={() => isPlayable && playTrackInMainPlayer(track)}
                                disabled={!isPlayable}
                                title={isPlayable ? (isThisPlaying ? "Pause" : "Play") : "Not ready to play"}
                                className="w-10 h-10  shrink-0 overflow-hidden bg-white/5 flex items-center justify-center relative group disabled:cursor-not-allowed"
                              >
                                {track.hasCover ? (
                                  <img src={`/api/tracks/${track.id}/cover`} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                                ) : (
                                  <svg className="w-4 h-4 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                                  </svg>
                                )}
                                {isPlayable && (
                                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                    {isThisPlaying ? (
                                      <svg className="w-4 h-4 text-ink" fill="currentColor" viewBox="0 0 24 24">
                                        <rect x="6" y="4" width="4" height="16" rx="1" />
                                        <rect x="14" y="4" width="4" height="16" rx="1" />
                                      </svg>
                                    ) : (
                                      <svg className="w-4 h-4 text-ink ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                                        <path d="M8 5v14l11-7z" />
                                      </svg>
                                    )}
                                  </div>
                                )}
                              </button>

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const mode = selectionModeFromEvent(e);
                                      if (mode !== "toggle") {
                                        toggleTrack(group.id, track.id, mode);
                                        return;
                                      }
                                      if (showDetailPanel && detailTrackId === track.id) {
                                        setShowDetailPanel(false);
                                        setDetailTrackId(null);
                                      } else {
                                        setDetailTrackId(track.id);
                                        setShowDetailPanel(true);
                                      }
                                    }}
                                    title="Toggle Track Details"
                                    className="text-sm font-medium text-ink-muted truncate hover:text-ink hover:underline underline-offset-2 text-left min-w-[6rem] max-w-[60vw] sm:max-w-xs"
                                    aria-expanded={showDetailPanel && detailTrackId === track.id}
                                  >
                                    {track.title || "Untitled"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); goToTrackInLibrary(track.id); }}
                                    title="Open in Library"
                                    className="shrink-0 text-[10px] px-1.5 py-0.5 rounded border border-line-strong text-ink-dim hover:text-ink hover:border-line/30 transition-colors"
                                  >
                                    Library
                                  </button>
                                  {isPlayable && (
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); togglePreview(track.id); }}
                                      title="Preview on the alternate output — does not interrupt the main player"
                                      aria-pressed={isThisPreviewing}
                                      className={`shrink-0 inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border transition-colors ${
                                        isThisPreviewing
                                          ? "border-amber-300/50 bg-amber-400/15 text-amber-200"
                                          : "border-line-strong text-ink-dim hover:text-ink hover:border-line/30"
                                      }`}
                                    >
                                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 14v-2a8 8 0 1116 0v2M4 14a2 2 0 002 2h1v-5H6a2 2 0 00-2 2zm16 0a2 2 0 00-2-2h-1v5h1a2 2 0 002-2z" />
                                      </svg>
                                      {isThisPreviewing ? "Previewing" : "Preview"}
                                    </button>
                                  )}
                                  {isThisPlaying && (
                                    <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-accent/20 text-accent shrink-0 font-medium">
                                      <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                                      Now playing
                                    </span>
                                  )}
                                  {badge && (
                                    <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${badge.color}`}>{badge.label}</span>
                                  )}
                                  {track.status === "done" && track.releaseStatus && track.releaseStatus !== "concept" && (
                                    <span
                                      className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                                        track.releaseStatus === "published"
                                          ? "border border-green-300/30 bg-green-400/10 text-green-200"
                                          : "border border-red-300/30 bg-red-400/10 text-red-200"
                                      }`}
                                      title={
                                        track.releaseStatus === "published" && track.publishDate
                                          ? `Published ${new Date(track.publishDate).toLocaleDateString()}`
                                          : undefined
                                      }
                                    >
                                      {track.releaseStatus === "published" ? "Published" : "Unpublished"}
                                    </span>
                                  )}
                                  {hasTcl && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded border border-blue-300/30 bg-blue-400/10 text-blue-200 shrink-0 font-medium" title="Time-coded lyrics">TCL</span>
                                  )}
                                  {track.instrumental && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded border border-violet-300/30 bg-violet-400/10 text-violet-200 shrink-0" title="No vocals">Instrumental</span>
                                  )}
                                  {/* Heart, not a button: rating is owned by the library
                                      row (TrackRating), and a second toggle here would
                                      have to re-fetch the group to stay in sync. */}
                                  {track.rating === "up" && (
                                    <svg
                                      className="w-3.5 h-3.5 text-pink-400 shrink-0"
                                      fill="currentColor"
                                      stroke="currentColor"
                                      strokeWidth={2}
                                      viewBox="0 0 24 24"
                                      aria-label="Favoriet"
                                    >
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                                    </svg>
                                  )}
                                  {track.playlistNames.length > 0 ? (
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded border border-line-strong bg-white/5 text-ink-muted shrink-0 truncate max-w-[16rem]"
                                      title={`In playlist${track.playlistNames.length === 1 ? "" : "s"}: ${track.playlistNames.join(", ")}`}
                                    >
                                      {track.playlistNames.join(", ")}
                                    </span>
                                  ) : (
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded border border-dashed border-line text-ink-dim shrink-0"
                                      title="Not in any playlist"
                                    >
                                      No playlist
                                    </span>
                                  )}
                                  {(() => {
                                    // A null workspaceName means the track lives in the
                                    // Default Workspace (server truth), so always show
                                    // the effective workspace instead of nothing.
                                    const workspaceName = track.workspaceName ?? DEFAULT_WORKSPACE_NAME;
                                    const isDefault = workspaceName === DEFAULT_WORKSPACE_NAME;
                                    return (
                                      <span
                                        className={
                                          isDefault
                                            ? "text-[10px] px-1.5 py-0.5 rounded border border-line text-ink-dim shrink-0 truncate max-w-[12rem]"
                                            : "text-[10px] px-1.5 py-0.5 rounded border border-emerald-300/25 bg-emerald-400/10 text-emerald-200 shrink-0 truncate max-w-[12rem]"
                                        }
                                        title={`In workspace: ${workspaceName}`}
                                      >
                                        {workspaceName}
                                      </span>
                                    );
                                  })()}
                                  <span
                                    className="text-[10px] px-1.5 py-0.5 rounded border border-line bg-white/5 text-ink-muted shrink-0 tabular-nums"
                                    title={
                                      track.duration && track.duration > 0
                                        ? `Duration: ${formatDuration(track.duration)}`
                                        : "Duration unknown"
                                    }
                                  >
                                    {formatDuration(track.duration)}
                                  </span>
                                  <label
                                    className="inline-flex items-center gap-1 shrink-0 cursor-pointer select-none"
                                    onClick={(e) => e.stopPropagation()}
                                    title={track.doNotArchive
                                      ? "This track is skipped by archive actions."
                                      : "Exclude this track from Smart Archive: archive actions will skip it"}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={track.doNotArchive}
                                      onChange={() => void toggleDoNotArchive(track)}
                                      className="accent-amber-400"
                                    />
                                    <span className={`text-[10px] ${track.doNotArchive ? "text-amber-200" : "text-ink-dim"}`}>
                                      Do not archive
                                    </span>
                                  </label>
                                  {track.status === "done" && (
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); toggleDna(track.id); }}
                                      className="inline-flex items-center justify-center w-5 h-5 rounded text-ink-dim hover:text-accent hover:bg-accent/10 shrink-0 transition-colors"
                                      title={dnaOpen ? "Hide Track DNA" : "Show Track DNA"}
                                      aria-label={dnaOpen ? "Hide Track DNA" : "Show Track DNA"}
                                    >
                                      <svg
                                        className={`w-3 h-3 shrink-0 transition-transform ${dnaOpen ? "rotate-180" : ""}`}
                                        fill="none"
                                        stroke="currentColor"
                                        viewBox="0 0 24 24"
                                      >
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                      </svg>
                                    </button>
                                  )}
                                  {isPlayable && (
                                    <TrackOptionsMenu
                                      // The menu's own TrackItem shape needs a few
                                      // fields Slim Archive does not track, so they
                                      // are filled with neutral values here. Only
                                      // what's shown on this row is ever read.
                                      track={{
                                        id: track.id,
                                        title: track.title,
                                        provider: "",
                                        providerModel: "",
                                        prompt: track.promptSnippet ?? "",
                                        lyrics: track.lyricsSnippet,
                                        status: "done",
                                        audioUrl: null,
                                        audioUrlHd: null,
                                        format: null,
                                        formatHd: null,
                                        duration: track.duration,
                                        createdAt: "",
                                        error: null,
                                        s3KeyHd: null,
                                        rating: track.rating,
                                        coverUrl: track.hasCover ? `/api/tracks/${track.id}/cover` : null,
                                        instrumental: track.instrumental,
                                        lyricsTimestamps: track.lyricsTimestamps,
                                        releaseStatus: track.releaseStatus,
                                      }}
                                      onHideClick={() => void handleHideSingle(track)}
                                      onArchiveClick={() => handleArchiveSingle(track)}
                                      archiveDisabled={track.doNotArchive}
                                      archiveDisabledReason="This track is marked “Do not archive”"
                                      onEditDetails={() => setEditingTrack(groupTrackToTrackItem(track))}
                                      onGoToTrackClick={() => goToTrackInLibrary(track.id)}
                                      onReusePrompt={handleReusePrompt}
                                      onChanged={() => void fetchGroups()}
                                      onPlaylistAdded={handleTrackPlaylistAdded}
                                      onPlaylistRemoved={handleTrackPlaylistRemoved}
                                      onWorkspaceMoved={handleTrackWorkspaceMoved}
                                    />
                                  )}
                                </div>
                                {track.lyricsSnippet && (
                                  <p className="text-xs text-ink-dim mt-0.5 truncate">{track.lyricsSnippet}</p>
                                )}
                                {track.promptSnippet && (
                                  <p className="text-xs text-ink-dim mt-0.5 truncate">{track.promptSnippet}</p>
                                )}
                                {track.warnings.length > 0 && (
                                  <p className="text-xs text-amber-300/80 mt-1 flex items-start gap-1">
                                    <span aria-hidden>⚠</span>
                                    <span>{track.warnings.map((w) => w.detail).join(" · ")}</span>
                                  </p>
                                )}
                              </div>
                            </div>

                            <div
                              className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
                                dnaOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                              }`}
                            >
                              <div className="overflow-hidden">
                                {dnaMountedIds.has(track.id) && <TrackDnaPanel trackId={track.id} trackStatus={track.status} />}
                              </div>
                            </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-line">
                        <button
                          type="button"
                          onClick={() => handlePlaylistGroupClick(group)}
                          disabled={checked.size === 0}
                          className="h-8 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 text-sm font-medium text-violet-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-violet-500/20 transition-colors"
                          title="Add the selected tracks to a playlist"
                        >
                          Add to playlist ({checked.size})
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveGroupClick(group)}
                          disabled={checked.size === 0}
                          className="h-8 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 text-sm font-medium text-emerald-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-emerald-500/20 transition-colors"
                          title="Move the selected tracks to a workspace — Smart Ordening. Groups stay visible afterwards"
                        >
                          Move to workspace ({checked.size})
                        </button>
                        <button
                          type="button"
                          onClick={() => handleHideGroupClick(group)}
                          disabled={hiding || checked.size === 0}
                          className="h-8 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 text-sm font-medium text-sky-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-sky-500/20 transition-colors"
                          title="Hide the selected tracks — every audio file is kept, and you can restore them from the Archive tab"
                        >
                          Hide selected ({checked.size})
                        </button>
                        <button
                          type="button"
                          onClick={() => handleArchiveGroupClick(group)}
                          disabled={archiving || archivableCount === 0}
                          className="h-8 rounded-full bg-white px-3 text-sm font-medium text-black disabled:opacity-40 disabled:cursor-not-allowed hover:bg-accent-strong transition-colors"
                          title={
                            archivableCount < checked.size
                              ? "Tracks marked “Do not archive” are skipped"
                              : undefined
                          }
                        >
                          Archive selected ({archivableCount})
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </main>

        <ResizablePanel show={showDetailPanel} width={rightPanelWidth} setWidth={setRightPanelWidth}>
          <div className="h-full overflow-y-auto pb-4">
            {detailTrack ? (
              <TrackDetail
                mode="sidebar"
                track={detailTrack}
                onClose={() => {
                  setShowDetailPanel(false);
                  setDetailTrackId(null);
                }}
                // The panel is part of the regular detail UI, so its play
                // button drives the main player — previews stay on the row.
                onPlay={() => {
                  if (detailTrack.status === "done") playTrackById(detailTrack.id);
                }}
                onDownload={() => {
                  if (!detailTrack) return;
                  window.open(`/api/tracks/${detailTrack.id}/download`, "_blank", "noopener");
                }}
              />
            ) : (
              <div className="h-full px-5 py-6 text-ink-dim">
                <h3 className="text-sm font-medium text-ink-muted">Track Details</h3>
                <p className="text-sm mt-3">Select a track title to show song info and lyrics.</p>
              </div>
            )}
          </div>
        </ResizablePanel>
      </div>

      {confirmGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setConfirmGroup(null)} />          <div className="relative bg-surface border border-line  shadow-2xl p-6 w-full max-w-lg flex flex-col gap-4 max-h-[85vh] overflow-y-auto">
            <div>
              <h3 className="text-lg font-semibold text-ink">
                Archive {confirmTracks.length} track{confirmTracks.length === 1 ? "" : "s"}?
              </h3>
              <p className="text-sm text-ink-dim mt-1">
                The original MP3 and Track DNA are always kept. Anything listed below is permanently deleted.
              </p>
              {confirmSkippedCount > 0 && (
                <p className="text-sm text-amber-300/90 mt-2">
                  {confirmSkippedCount} selected track{confirmSkippedCount === 1 ? " is" : "s are"} marked
                  “Do not archive” and will be skipped.
                </p>
              )}
            </div>

            <div className="space-y-3">
              {confirmTracks.map((track) => {
                const deletions: string[] = [];
                if (track.hasHd) deletions.push("HD/WAV audio file");
                if (track.stemsCount > 0) deletions.push(`${track.stemsCount} stem${track.stemsCount === 1 ? "" : "s"}`);
                if (track.mastersCount > 0) deletions.push(`${track.mastersCount} master version${track.mastersCount === 1 ? "" : "s"}`);
                return (
                  <div key={track.id} className=" border border-line bg-white/5 p-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded shrink-0 overflow-hidden bg-white/5 flex items-center justify-center">
                        {track.hasCover ? (
                          <img src={`/api/tracks/${track.id}/cover`} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                        ) : (
                          <svg className="w-3.5 h-3.5 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                          </svg>
                        )}
                      </div>
                      <p className="text-sm text-ink-muted truncate">{track.title || "Untitled"}</p>
                    </div>
                    {deletions.length > 0 && (
                      <ul className="text-xs text-red-300/80 mt-2 list-disc list-inside space-y-0.5">
                        {deletions.map((d) => <li key={d}>{d}</li>)}
                      </ul>
                    )}
                    {track.warnings.length > 0 && (
                      <ul className="text-xs text-amber-300/90 mt-2 space-y-1">
                        {track.warnings.map((w) => (
                          <li key={w.type} className="flex items-start gap-1">
                            <span aria-hidden>⚠</span>
                            <span>{w.detail}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {deletions.length === 0 && track.warnings.length === 0 && (
                      <p className="text-xs text-ink-dim mt-2">Nothing extra to delete — just archiving.</p>
                    )}
                    <p className="text-xs text-emerald-300/70 mt-1">Kept: original MP3, Track DNA, lyrics &amp; prompt.</p>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmGroup(null)}
                disabled={archiving}
                className="px-4 py-1.5  text-sm text-ink-dim hover:text-ink-muted hover:bg-white/5 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeArchiveConfirmedGroup}
                disabled={archiving}
                className="px-4 py-1.5  text-sm bg-white hover:bg-accent-strong text-black font-medium transition-colors disabled:opacity-50"
              >
                {archiving ? "Archiving…" : `Archive ${confirmTracks.length} track${confirmTracks.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {moveGroup && moveDialogTrack && (
        <MoveToWorkspaceDialog
          isOpen
          onClose={() => setMoveGroup(null)}
          track={moveDialogTrack}
          orderedWorkspaceOptions={orderedWorkspaceOptions}
          workspaceCoverById={workspaceCoverById}
          workspaceDisplayNameById={workspaceDisplayNameById}
          workspaces={workspaces}
          onMoveToWorkspace={handleMoveGroupToWorkspace}
          onCreateWorkspace={handleCreateWorkspaceForGroup}
          onMergeWorkspaceTrigger={handleMergeWorkspaceTriggerForGroup}
        />
      )}

      <MergeWorkspaceDialog
        isOpen={showMergeWorkspaceDialog}
        onClose={() => {
          setShowMergeWorkspaceDialog(false);
          setPendingWorkspaceMerge(null);
        }}
        workspaceName={pendingWorkspaceMerge?.name || ""}
        onConfirm={confirmWorkspaceMergeForGroup}
      />

      {playlistGroup && playlistDialogTrack && (
        <PlaylistPickerDialog
          isOpen
          onClose={() => setPlaylistGroup(null)}
          track={playlistDialogTrack}
          selectedTrackIds={playlistTrackIds}
          onAddToPlaylist={(playlistId, playlistName) => handleAddGroupToPlaylist(playlistId, playlistName)}
          onCreatePlaylistClick={() => {
            // Hand the checked ids to the create dialog before the picker
            // closes, otherwise the selection is gone with the group state.
            setPlaylistCreateGroup(playlistGroup);
            setPlaylistGroup(null);
            setShowCreatePlaylistDialog(true);
          }}
          tracksById={playlistPickerTracksById}
        />
      )}

      <CreatePlaylistDialog
        isOpen={showCreatePlaylistDialog}
        onClose={() => {
          setShowCreatePlaylistDialog(false);
          setPlaylistCreateGroup(null);
        }}
        onCreate={handleCreatePlaylistForGroup}
      />

      <AlreadyInPlaylistDialog
        isOpen={showAlreadyInPlaylistDialog}
        onClose={() => {
          setShowAlreadyInPlaylistDialog(false);
          setAlreadyInPlaylistInfo(null);
        }}
        playlistName={alreadyInPlaylistInfo?.playlistName ?? ""}
        duplicateTitles={(alreadyInPlaylistInfo?.duplicateIds ?? []).map(
          (id) => allTracks.find((t) => t.id === id)?.title || "Untitled"
        )}
        addedCount={alreadyInPlaylistInfo?.addedCount ?? 0}
        totalCount={
          alreadyInPlaylistInfo
            ? alreadyInPlaylistInfo.duplicateIds.length + alreadyInPlaylistInfo.addedCount
            : undefined
        }
        onAddAnyway={confirmAlreadyInPlaylistAdd}
      />

      {editingTrack && (
        <TrackEditPanel
          track={editingTrack}
          knownArtistNames={knownArtistNames}
          knownComposerNames={knownComposerNames}
          knownWriterNames={knownWriterNames}
          onClose={() => setEditingTrack(null)}
          onSaved={(updated) => {
            // The row shows the title and the prompt/lyrics snippets from the
            // group payload, so fold the saved values back in; a refetch then
            // refreshes everything derived from the full track row.
            setGroups((prev) =>
              prev.map((group) => ({
                ...group,
                tracks: group.tracks.map((t) =>
                  t.id === updated.id
                    ? {
                        ...t,
                        title: updated.title,
                        promptSnippet: updated.prompt ? updated.prompt.slice(0, 200) : t.promptSnippet,
                        lyricsSnippet: updated.lyrics ? updated.lyrics.slice(0, 200) : t.lyricsSnippet,
                      }
                    : t
                ),
              }))
            );
            void fetchGroups();
          }}
        />
      )}

      {reuseConfirmTrack && (
        <ReuseConfirmDialog
          hasVoice={Boolean(reuseConfirmTrack.track.voiceId)}
          onConfirm={({ clearTitle, resetVoice }) => {
            const pending = reuseConfirmTrack;
            setReuseConfirmTrack(null);
            if (pending) performReusePrompt(pending.track, pending.scope, { clearTitle, resetVoice });
          }}
          onCancel={() => setReuseConfirmTrack(null)}
        />
      )}
    </div>
  );
}
