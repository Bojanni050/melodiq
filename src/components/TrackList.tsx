"use client";

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/components/tracks/ConfirmDialog";
import TrackCard from "@/components/tracks/TrackCard";
import TrackListHeader from "@/components/tracks/TrackListHeader";
import SelectionActionPill from "@/components/tracks/SelectionActionPill";
import type { PlaylistOption, ReuseScope, TrackItem } from "@/components/tracks/types";
import { usePlayerStore, useWorkspaceStore, useSelectionStore, type SelectionMode } from "@/lib/store";
import { useArchiveTracks, useHideTracks } from "@/lib/hooks/use-archive-tracks";
import { scrollToTrackRow } from "@/hooks/useJumpToCurrentTrack";
import {
  readPersistedTrackOrder,
  writePersistedTrackOrder,
  readPersistedSortOrder,
  writePersistedSortOrder,
  type SortOrder,
  type DropPosition,
} from "@/components/tracks/trackListOrder";

export default memo(function TrackList({
  tracks,
  isGenerating,
  autoQueueAfterPlay,
  enableDragReorder = false,
  enableInspoDrag = false,
  onSelect,
  onDelete,
  onReusePrompt,
  onAddToQueue,
  onAddToPlaylist,
  onMoveToWorkspace,
  playlists,
  onTitleUpdate,
  onArtistUpdate,
  onManualOrderChange,
  onTrackMoved,
  onEditDetails,
  selectedTrackId,
  dragOrderKey,
  hideCovers = false,
  showTrackNumbers = false,
  relaxed = false,
  showGenerationMeta = false,
}: {
  tracks: TrackItem[];
  isGenerating?: boolean;
  autoQueueAfterPlay?: boolean;
  enableDragReorder?: boolean;
  /** Rows are draggable (e.g. to drop onto the Studio inspiration box) without enabling reorder. */
  enableInspoDrag?: boolean;
  dragOrderKey?: string;
  onSelect: (track: TrackItem) => void;
  onDelete?: (trackId: string) => void;
  onReusePrompt?: (track: TrackItem, scope: ReuseScope) => void;
  onAddToQueue?: (track: TrackItem) => void;
  onAddToPlaylist?: (
    trackId: string,
    playlistId: string,
    options?: { allowDuplicate?: boolean }
  ) => void;
  onMoveToWorkspace?: (trackId: string, workspaceId: string) => void;
  playlists?: PlaylistOption[];
  onTitleUpdate?: (trackId: string, newTitle: string) => void;
  onArtistUpdate?: (trackId: string, artistName: string | null) => void;
  onManualOrderChange?: (orderedTrackIds: string[]) => void;
  onTrackMoved?: (trackId: string, toIndex: number) => void;
  onEditDetails?: (track: TrackItem) => void;
  selectedTrackId?: string | null;
  /** Relax mode: pass through to TrackCard's minimal row. */
  relaxed?: boolean;
  /** Hide per-track covers (release listings — the release cover leads). */
  hideCovers?: boolean;
  /** Number rows 1-based in display order (release track listings). */
  showTrackNumbers?: boolean;
  /** Show generation provenance (Suno Max, cloned voice) on each row. */
  showGenerationMeta?: boolean;
}) {
  const { playTrackFromGesture, setQueue, setPlayContext, autoPlayNext } = usePlayerStore();
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const [currentTrackVisible, setCurrentTrackVisible] = useState(true);
  const moveTrackToWorkspace = useWorkspaceStore((state) => state.moveTrackToWorkspace);
  const workspaces = useWorkspaceStore((state) => state.workspaces);
  const router = useRouter();

  const workspaceById = useMemo(
    () => new Map(workspaces.map((w) => [w.id, w])),
    [workspaces]
  );
  const orderedWorkspaceOptions = useMemo(() => {
    const roots = workspaces.filter((w) => !w.parentWorkspaceId);
    const childrenByParent = new Map<string, typeof workspaces>();
    workspaces
      .filter((w) => Boolean(w.parentWorkspaceId))
      .forEach((w) => {
        const list = childrenByParent.get(w.parentWorkspaceId!) ?? [];
        childrenByParent.set(w.parentWorkspaceId!, [...list, w]);
      });
    return roots.flatMap((root) => {
      const children = childrenByParent.get(root.id) ?? [];
      return [{ workspace: root, depth: 0 }, ...children.map((child) => ({ workspace: child, depth: 1 }))];
    });
  }, [workspaces]);
  const workspaceDisplayNameById = useMemo(() => {
    const map = new Map<string, string>();
    workspaces.forEach((w) => {
      if (!w.parentWorkspaceId) { map.set(w.id, w.name); return; }
      const parentName = workspaceById.get(w.parentWorkspaceId)?.name;
      map.set(w.id, parentName ? `${parentName} / ${w.name}` : w.name);
    });
    return map;
  }, [workspaces, workspaceById]);

  // Optimistic workspace chip: the store's trackIds membership updates
  // instantly on move, while the page-owned track objects only learn their
  // new workspaceId on the next refetch. Overlaying here makes the chip on
  // the row appear immediately, without touching TrackCard's rule that a
  // workspace is only ever matched via track.workspaceId. Server truth still
  // wins on refetch (track.workspaceId short-circuits the overlay).
  const optimisticWorkspaceOverlayById = useMemo(() => {
    const membership = new Map<string, string>();
    for (const workspace of workspaces) {
      if (workspace.isDefault) continue;
      for (const id of workspace.trackIds) {
        if (!membership.has(id)) membership.set(id, workspace.id);
      }
    }
    const overlay = new Map<string, TrackItem>();
    for (const track of tracks) {
      if (!track.workspaceId) {
        const workspaceId = membership.get(track.id);
        if (workspaceId) overlay.set(track.id, { ...track, workspaceId });
      }
    }
    return overlay;
  }, [tracks, workspaces]);

  // Connect to Zustand Selection Store stable actions
  const setSelectedIds = useSelectionStore((state) => state.setSelectedIds);

  // Geen auto-scroll: alleen handmatig via "Huidige track"-knop of scroll-to-track events.
  const [sortOrder, setSortOrderState] = useState<SortOrder>(() => readPersistedSortOrder() ?? "newest");
  const setSortOrder = useCallback((order: SortOrder) => {
    setSortOrderState(order);
    writePersistedSortOrder(order);
  }, []);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchLyrics, setSearchLyrics] = useState(false);
  const [manualOrderIds, setManualOrderIds] = useState<string[] | null>(null);
  const [hasLoadedPersistedManualOrder, setHasLoadedPersistedManualOrder] = useState(false);
  const draggedTrackIdRef = useRef<string | null>(null);
  const dragHoverRef = useRef<{ targetId: string; position: DropPosition } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmMassDelete, setConfirmMassDelete] = useState(false);

  const [visibleCount, setVisibleCount] = useState(30);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  // Only reset the "load more" window when the set of tracks actually changes
  // (added/removed/reordered) — not on every background poll where individual
  // fields (cover art, lyrics timing, status) update but the id sequence
  // doesn't. Keying on `tracks` itself reset the scroll position on every
  // such poll, causing the list to visibly jump back to the top.
  const trackIdsKey = useMemo(() => tracks.map((t) => t.id).join(","), [tracks]);

  useEffect(() => {
    setVisibleCount(30);
  }, [searchQuery, trackIdsKey]);

  // Sentinel and Intersection Observer for detecting when generating tracks scroll out of view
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

  const hasGeneratingTracks = useMemo(() => {
    return tracks.some((t) => t.status === "generating" || t.status === "pending");
  }, [tracks]);

  const scrollToTop = useCallback(() => {
    sentinelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  const scrollToCurrentTrack = useCallback(() => {
    if (!currentTrack) return;
    window.dispatchEvent(new CustomEvent("melodiq:scroll-to-track", { detail: { trackId: currentTrack.id } }));
  }, [currentTrack]);

  const sortedTracks = useMemo(() => {
    // In playlist mode the tracks prop arrives pre-ordered by server position — don't re-sort.
    if (dragOrderKey) return tracks;

    const withTime = tracks.map((t) => ({ t, time: Number(new Date(t.createdAt)) }));

    withTime.sort(({ t: left, time: leftTime }, { t: right, time: rightTime }) => {
      if (sortOrder === "title-asc" || sortOrder === "title-desc") {
        const leftTitle = (left.title || left.prompt || "").trim();
        const rightTitle = (right.title || right.prompt || "").trim();
        const titleComparison = leftTitle.localeCompare(rightTitle, undefined, { sensitivity: "base" });
        if (titleComparison !== 0) return sortOrder === "title-asc" ? titleComparison : -titleComparison;
      }

      if (Number.isNaN(leftTime) || Number.isNaN(rightTime)) return 0;
      if (sortOrder === "oldest") return leftTime - rightTime;
      return rightTime - leftTime;
    });

    return withTime.map(({ t }) => t);
  }, [sortOrder, tracks, dragOrderKey]);

  const orderedTracks = useMemo(() => {
    // In playlist mode the store is authoritative — sortedTracks already carries
    // the correct order (updated synchronously by localMovePlaylistTrack on drop).
    // Using manualOrderIds here causes a race: Zustand re-renders before React
    // applies the setManualOrderIds update, so the effect fires with stale state
    // and overwrites the drag order.
    if (dragOrderKey) return sortedTracks;

    if (!manualOrderIds) {
      return sortedTracks;
    }

    const trackMap = new Map(sortedTracks.map((track) => [track.id, track]));
    return manualOrderIds
      .map((id) => trackMap.get(id))
      .filter((track): track is TrackItem => Boolean(track));
  }, [enableDragReorder, manualOrderIds, sortedTracks, dragOrderKey]);

  useEffect(() => {
    if (!enableDragReorder) {
      setHasLoadedPersistedManualOrder(true);
      return;
    }

    // When a dragOrderKey is provided (playlist mode), seed from the incoming tracks order
    // (which comes from the server) so the server is the source of truth.
    // localStorage is only a fallback for the generic non-playlist drag case.
    if (dragOrderKey) {
      setManualOrderIds(null); // will be seeded from sortedTracks via the next effect
      setHasLoadedPersistedManualOrder(true);
    } else {
      const persistedOrder = readPersistedTrackOrder("default");
      setManualOrderIds(persistedOrder ?? []);
      setHasLoadedPersistedManualOrder(true);
    }
  }, [enableDragReorder, dragOrderKey]);

  useEffect(() => {
    if (!enableDragReorder) {
      return;
    }

    if (!hasLoadedPersistedManualOrder) {
      return;
    }

    const sortedIds = sortedTracks.map((track) => track.id);
    setManualOrderIds((current) => {
      if (!current) return sortedIds;

      const sortedIdSet = new Set(sortedIds);
      const retainedIds = current.filter((id) => sortedIdSet.has(id));
      const retainedIdSet = new Set(retainedIds);
      const newIds = sortedIds.filter((id) => !retainedIdSet.has(id));
      const next = [...retainedIds, ...newIds];

      if (next.length === current.length && next.every((id, index) => id === current[index])) {
        return current;
      }

      return next;
    });
  }, [enableDragReorder, hasLoadedPersistedManualOrder, sortedTracks]);

  useEffect(() => {
    if (!enableDragReorder || !hasLoadedPersistedManualOrder || !manualOrderIds || dragOrderKey) {
      return;
    }

    writePersistedTrackOrder("default", manualOrderIds);
  }, [enableDragReorder, hasLoadedPersistedManualOrder, manualOrderIds, dragOrderKey]);

  // Lowercasing every track's lyrics on each keystroke was the expensive part
  // of searching a large library. Fold each track down to one lowercase
  // haystack when the track list changes, so a keystroke is just a substring
  // scan, and defer the query so typing never blocks on the filter. Lyrics
  // are kept in a separate haystack — searching them is opt-in (the "Lyrics"
  // toggle) since a lyric snippet can match many unrelated tracks by
  // coincidence in a large library.
  const searchHaystackById = useMemo(() => {
    const haystacks = new Map<string, string>();
    for (const track of orderedTracks) {
      haystacks.set(
        track.id,
        [track.title ?? "", track.artistName ?? "", track.prompt, track.provider, track.providerModel]
          .join("\n")
          .toLowerCase()
      );
    }
    return haystacks;
  }, [orderedTracks]);

  const lyricsHaystackById = useMemo(() => {
    const haystacks = new Map<string, string>();
    for (const track of orderedTracks) {
      haystacks.set(track.id, (track.lyrics ?? "").toLowerCase());
    }
    return haystacks;
  }, [orderedTracks]);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const displayedTracks = useMemo(() => {
    const normalizedQuery = deferredSearchQuery.trim().toLowerCase();
    if (!normalizedQuery) {
      return orderedTracks;
    }

    return orderedTracks.filter((track) => {
      if ((searchHaystackById.get(track.id) ?? "").includes(normalizedQuery)) return true;
      return searchLyrics && (lyricsHaystackById.get(track.id) ?? "").includes(normalizedQuery);
    });
  }, [orderedTracks, deferredSearchQuery, searchHaystackById, lyricsHaystackById, searchLyrics]);

  // Keep a ref of the displayed tracks so callbacks can read them without changing their dependency references
  const displayedTracksRef = useRef(displayedTracks);
  useEffect(() => {
    displayedTracksRef.current = displayedTracks;
  }, [displayedTracks]);

  const tracksById = useMemo(
    () => new Map(displayedTracks.map((t) => [t.id, t])),
    [displayedTracks]
  );

  const paginatedTracks = useMemo(() => {
    return displayedTracks.slice(0, visibleCount);
  }, [displayedTracks, visibleCount]);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry.isIntersecting && visibleCount < displayedTracks.length) {
          setVisibleCount((prev) => Math.min(prev + 30, displayedTracks.length));
        }
      },
      { rootMargin: "200px" }
    );

    observer.observe(sentinel);
    return () => {
      observer.unobserve(sentinel);
    };
  }, [displayedTracks.length, visibleCount]);

  // Pre-calculate and memoize workspace cover map in a stable manner
  const workspaceCoversKey = useMemo(() => {
    return tracks.map((t) => `${t.id}:${t.coverUrl ?? ""}`).join("|");
  }, [tracks]);

  const workspaceCoverById = useMemo(() => {
    const coverByTrackId = new Map(tracks.map((t) => [t.id, t.coverUrl ?? null]));
    const coverMap = new Map<string, string | null>();
    workspaces.forEach((workspace) => {
      const firstCover = workspace.trackIds.find((id) => coverByTrackId.get(id)) ?? null;
      coverMap.set(workspace.id, firstCover ? (coverByTrackId.get(firstCover) ?? null) : null);
    });
    return coverMap;
  }, [workspaceCoversKey, workspaces]);

  // Stable shift-click / selection callback
  const handleToggleSelection = useCallback((trackId: string, mode: SelectionMode) => {
    useSelectionStore.getState().toggleSelection(
      trackId,
      displayedTracksRef.current.map((t) => t.id),
      { mode }
    );
  }, []);

  // Pagination only renders the first `visibleCount` tracks — a track sorted
  // past that window has no DOM node yet, so scrollIntoView would silently
  // no-op. Expand the visible window to include it before scrolling.
  const revealTrackInPagination = useCallback((trackId: string) => {
    const index = displayedTracksRef.current.findIndex((t) => t.id === trackId);
    if (index === -1) return false;
    setVisibleCount((prev) => (index < prev ? prev : Math.min(index + 30, displayedTracksRef.current.length)));
    return true;
  }, []);

  const currentTrackId = currentTrack?.id ?? null;

  // Track whether the current track DOM element is in the viewport
  useEffect(() => {
    if (!currentTrackId) { setCurrentTrackVisible(true); return; }
    // Find the scrollable container (parent page's overflow-y-auto div)
    const container = sentinelRef.current?.closest<HTMLElement>('[class*="overflow-y-auto"]') ?? null;
    const el = document.querySelector(`[data-track-id="${currentTrackId}"]`);
    if (!el) { setCurrentTrackVisible(false); return; }
    const observer = new IntersectionObserver(
      ([entry]) => setCurrentTrackVisible(entry.isIntersecting),
      { root: container, rootMargin: "0px 0px -72px 0px", threshold: 0 },
    );
    observer.observe(el);
    // Immediate check in case element is already out of view (ook boven de viewport)
    const rect = el.getBoundingClientRect();
    const rootRect = container?.getBoundingClientRect();
    const top = rootRect?.top ?? 0;
    const bottom = rootRect?.bottom ?? window.innerHeight;
    setCurrentTrackVisible(rect.top >= top && rect.top < bottom);
    return () => observer.disconnect();
  }, [currentTrackId, paginatedTracks]);

  useEffect(() => {
    function scrollToEl(trackId: string) {
      return scrollToTrackRow(trackId);
    }
    function handleScrollToTrack(event: Event) {
      const trackId = (event as CustomEvent<{ trackId: string }>).detail?.trackId;
      if (!trackId) return;
      const wasRevealed = revealTrackInPagination(trackId);
      if (scrollToEl(trackId)) return;
      if (!wasRevealed) return;
      // Newly-revealed rows need render passes before they exist in the DOM.
      let attempts = 0;
      const retry = () => {
        if (scrollToEl(trackId)) return;
        if (attempts < 8) {
          attempts += 1;
          window.setTimeout(retry, 100);
        }
      };
      window.setTimeout(retry, 100);
    }
    window.addEventListener("melodiq:scroll-to-track", handleScrollToTrack);
    return () => window.removeEventListener("melodiq:scroll-to-track", handleScrollToTrack);
  }, [revealTrackInPagination]);

  useEffect(() => {
    const availableIds = new Set(tracks.map((track) => track.id));
    const current = useSelectionStore.getState().selectedIds;
    const next = new Set(Array.from(current).filter((id) => availableIds.has(id)));
    if (next.size !== current.size) {
      setSelectedIds(next);
    }
  }, [tracks, setSelectedIds]);

  // Clean selection on component unmount
  useEffect(() => {
    return () => {
      useSelectionStore.getState().clearSelection();
    };
  }, []);

  const deleteTrackIds = useCallback(async (trackIds: string[]) => {
    if (trackIds.length === 0) return;
    setDeleting(true);
    // Optimistic: remove from UI immediately
    trackIds.forEach((id) => onDelete?.(id));
    setSelectedIds(new Set());
    try {
      for (const id of trackIds) {
        await fetch(`/api/tracks/${id}`, { method: "DELETE" });
      }
    } catch {
      // silently fail — track will reappear on next refresh if server failed
    } finally {
      setDeleting(false);
    }
  }, [onDelete, setSelectedIds]);

  async function handleMassDelete() {
    const activeSelected = useSelectionStore.getState().selectedIds;
    if (activeSelected.size === 0) return;
    setConfirmMassDelete(true);
  }

  async function executeMassDelete() {
    setConfirmMassDelete(false);
    const activeSelected = useSelectionStore.getState().selectedIds;
    await deleteTrackIds(Array.from(activeSelected));
  }

  const { archiving, archiveResults, archiveTrackIds, clearArchiveResults } = useArchiveTracks();
  const { hiding, hideResults, hideTrackIds, clearHideResults } = useHideTracks();
  const [confirmMassHide, setConfirmMassHide] = useState(false);

  const handleMassHide = useCallback(async () => {
    const activeSelected = useSelectionStore.getState().selectedIds;
    if (activeSelected.size === 0) return;
    setConfirmMassHide(true);
  }, []);

  const executeMassHide = useCallback(async () => {
    setConfirmMassHide(false);
    const activeSelected = useSelectionStore.getState().selectedIds;
    if (activeSelected.size === 0) return;
    const ids = Array.from(activeSelected);
    const getTitle = (id: string) => tracks.find((t) => t.id === id)?.title || "Untitled";
    const hiddenIds = new Set<string>();
    await hideTrackIds(ids, getTitle, (id) => {
      hiddenIds.add(id);
      onDelete?.(id);
    });
    // Only drop successfully hidden tracks from the selection — failed ones stay
    // selected so the user can retry after resolving the issue.
    setSelectedIds(new Set(Array.from(activeSelected).filter((id) => !hiddenIds.has(id))));
  }, [tracks, hideTrackIds, onDelete, setSelectedIds]);

  const handleMassArchive = useCallback(async () => {
    const activeSelected = useSelectionStore.getState().selectedIds;
    if (activeSelected.size === 0) return;
    const ids = Array.from(activeSelected);

    // Soft warnings, fetched up front because the confirmation is synchronous.
    // Per track (no batch endpoint exists) but in parallel, so the latency is
    // one round trip rather than N. A failed lookup silently drops that track's
    // warning — archiving is no longer refused on status, so this only affects
    // how well the user is informed, never whether it happens.
    const warnedTracks = (await Promise.all(
      ids.map(async (id) => {
        try {
          const res = await fetch(`/api/tracks/${id}/archive`, { method: "GET" });
          if (!res.ok) return null;
          const body = await res.json().catch(() => null);
          if (!Array.isArray(body?.warnings) || body.warnings.length === 0) return null;
          return { id, title: tracks.find((t) => t.id === id)?.title || "Untitled", warnings: body.warnings as { detail: string }[] };
        } catch {
          return null;
        }
      })
    )).filter((w): w is NonNullable<typeof w> => w !== null);

    const warningText =
      warnedTracks.length > 0
        ? `\n\nLet op bij ${warnedTracks.length} van deze tracks:\n` +
          warnedTracks.map((w) => `- ${w.title}: ${w.warnings.map((x) => x.detail).join(" ")}`).join("\n")
        : "";

    if (!window.confirm(
      `Weet je zeker dat je ${ids.length} track${ids.length === 1 ? "" : "s"} wilt archiveren?\n\n` +
      `- Alleen de originele mp3 wordt bewaard\n` +
      `- HD/WAV, alle stems en alle masters worden permanent verwijderd van S3` +
      warningText
    )) return;

    const getTitle = (id: string) => tracks.find((t) => t.id === id)?.title || "Untitled";
    const archivedIds = new Set<string>();
    await archiveTrackIds(ids, getTitle, (id) => {
      archivedIds.add(id);
      onDelete?.(id);
    });
    // Only drop successfully archived tracks from the selection — failed ones
    // stay selected so the user can retry after resolving the issue.
    const remaining = new Set(Array.from(activeSelected).filter((id) => !archivedIds.has(id)));
    setSelectedIds(remaining);
  }, [tracks, archiveTrackIds, onDelete, setSelectedIds]);

  /**
   * Bulk-remove every failed track in the whole library, not just the visible
   * slice. Failed tracks never form a Smart Archive group (no audio DNA to match
   * on, and a group needs two members), so they are only ever seen here — which
   * is why this lives in the Library and not on that page.
   *
   * Soft delete: every track lands in the recycle bin and can be restored from
   * the Prullenbak tab. The confirmation says so, because "verwijder alles"
   * reading as permanent would be wrong.
   */
  const [confirmPurgeFailed, setConfirmPurgeFailed] = useState(false);
  const [purgingFailed, setPurgingFailed] = useState(false);

  const failedTrackCount = useMemo(
    () => tracks.filter((t) => t.status === "failed").length,
    [tracks]
  );

  const executePurgeFailed = useCallback(async () => {
    setConfirmPurgeFailed(false);
    const failed = tracks.filter((t) => t.status === "failed");
    if (failed.length === 0) return;
    setPurgingFailed(true);
    try {
      // Sequential rather than parallel: these are all writes to the same user,
      // and a burst of parallel DELETEs only makes the failure harder to read.
      for (const track of failed) {
        try {
          const res = await fetch(`/api/tracks/${track.id}`, { method: "DELETE" });
          if (res.ok) onDelete?.(track.id);
        } catch {
          // Leave the rest: a single unreachable track must not abort the sweep.
        }
      }
    } finally {
      setPurgingFailed(false);
    }
  }, [tracks, onDelete]);

  const handleMoveToWorkspace = useCallback((sourceTrackId: string, workspaceId: string) => {
    const activeSelection = useSelectionStore.getState().selectedIds;
    const moveIds = activeSelection.size > 0 && activeSelection.has(sourceTrackId)
      ? Array.from(activeSelection)
      : [sourceTrackId];

    moveIds.forEach((trackId) => {
      moveTrackToWorkspace(workspaceId, trackId);
    });

    // Call once for page-level handling (e.g. Studio selects the workspace)
    onMoveToWorkspace?.(sourceTrackId, workspaceId);

    if (moveIds.length > 1) {
      setSelectedIds(new Set());
    }

    // Show the change and where the track went: select the workspace and
    // navigate to it, so the moved track is visible there right away.
    useWorkspaceStore.getState().setSelectedWorkspaceId(workspaceId);
    router.push(`/workspaces/${workspaceId}`);
  }, [moveTrackToWorkspace, onMoveToWorkspace, setSelectedIds, router]);

  const handlePlay = useCallback((track: TrackItem) => {
    if (autoQueueAfterPlay) {
      const orderedPlayContext = displayedTracksRef.current
        .filter((t) => t.status === "done")
        .map((t) => ({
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
          s3Key: t.s3Key ?? null,
          s3KeyHd: t.s3KeyHd ?? null,
          s3KeyMp3: t.s3KeyMp3 ?? null,
          s3KeyOgg: t.s3KeyOgg ?? null,
          duration: t.duration,
          lyrics: t.lyrics,
          lyricsTimestamps: t.lyricsTimestamps,
          hasLyricsTimestamps: t.hasLyricsTimestamps,
          createdAt: t.createdAt,
          completedAt: t.completedAt ?? null,
          error: t.error,
          coverUrl: t.coverUrl,
          s3KeyCover: t.s3KeyCover,
          s3KeyCoverThumb: t.s3KeyCoverThumb,
          publicSource: t.publicSource,
          artistName: t.artistName ?? null,
          composerName: t.composerName ?? null,
          writerName: t.writerName ?? null,
          rating: t.rating ?? null,
        }));

      setPlayContext(orderedPlayContext);

      if (autoPlayNext) {
        const index = orderedPlayContext.findIndex((t) => t.id === track.id);
        if (index >= 0) {
          const nextQueue = orderedPlayContext.slice(index + 1);
          setQueue(nextQueue);
        }
      }
    }

    playTrackFromGesture({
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
      hasLyricsTimestamps: track.hasLyricsTimestamps,
      createdAt: track.createdAt,
      completedAt: track.completedAt ?? null,
      error: track.error,
      coverUrl: track.coverUrl,
      s3KeyCover: track.s3KeyCover,
      s3KeyCoverThumb: track.s3KeyCoverThumb,
      publicSource: track.publicSource,
      artistName: track.artistName ?? null,
      composerName: track.composerName ?? null,
      writerName: track.writerName ?? null,
      rating: track.rating ?? null,
    });
  }, [autoQueueAfterPlay, setPlayContext, autoPlayNext, setQueue, playTrackFromGesture]);

  function moveTrackInManualOrder(sourceId: string, targetId: string, position: DropPosition) {
    // In playlist mode orderedTracks follows sortedTracks (the Zustand store), not
    // manualOrderIds. Compute reorder from sortedTracks directly and skip the
    // setManualOrderIds call to avoid the race where Zustand re-renders before React
    // applies the state update, causing the effect to overwrite the drag order.
    if (dragOrderKey) {
      const source = sortedTracks.map((t) => t.id);
      const fromIndex = source.indexOf(sourceId);
      const toIndex = source.indexOf(targetId);
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
      const next = [...source];
      const [moved] = next.splice(fromIndex, 1);
      let insertIndex = toIndex;
      if (fromIndex < toIndex) insertIndex -= 1;
      if (position === "after") insertIndex += 1;
      const clampedIndex = Math.max(0, Math.min(insertIndex, next.length));
      next.splice(clampedIndex, 0, moved);
      onManualOrderChange?.(next);
      onTrackMoved?.(sourceId, clampedIndex);
      return;
    }

    let nextOrder: string[] | null = null;
    let finalIndex = -1;

    setManualOrderIds((current) => {
      const source = current ?? sortedTracks.map((track) => track.id);
      const fromIndex = source.indexOf(sourceId);
      const toIndex = source.indexOf(targetId);

      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) {
        return current;
      }

      const next = [...source];
      const [moved] = next.splice(fromIndex, 1);

      // Calculate insertion index relative to original target track.
      let insertIndex = toIndex;
      if (fromIndex < toIndex) {
        insertIndex -= 1;
      }
      if (position === "after") {
        insertIndex += 1;
      }

      const clampedIndex = Math.max(0, Math.min(insertIndex, next.length));
      next.splice(clampedIndex, 0, moved);
      nextOrder = next;
      finalIndex = clampedIndex;
      return next;
    });

    if (nextOrder) {
      onManualOrderChange?.(nextOrder);
      if (finalIndex >= 0) {
        onTrackMoved?.(sourceId, finalIndex);
      }
    }
  }

  function clearDropIndicator(container: HTMLElement | null) {
    if (!container) return;
    container.querySelectorAll(".melodiq-drop-before, .melodiq-drop-after").forEach((element) => {
      element.classList.remove(
        "melodiq-drop-before",
        "melodiq-drop-after",
        "border-t-2",
        "border-b-2",
        "border-blue-400/70",
        "bg-blue-500/5"
      );
    });
  }

  function setDropIndicator(target: HTMLElement, position: DropPosition) {
    const container = target.parentElement;
    clearDropIndicator(container);

    target.classList.add("bg-blue-500/5", "border-blue-400/70");
    if (position === "before") {
      target.classList.add("melodiq-drop-before", "border-t-2");
      target.classList.remove("melodiq-drop-after", "border-b-2");
      return;
    }

    target.classList.add("melodiq-drop-after", "border-b-2");
    target.classList.remove("melodiq-drop-before", "border-t-2");
  }

  function handleTrackDragStart(event: React.DragEvent<HTMLDivElement>, trackId: string) {
    const target = event.target as HTMLElement;
    if (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.closest("input") ||
      target.closest("textarea")
    ) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", trackId);
    draggedTrackIdRef.current = trackId;
    event.currentTarget.classList.add("opacity-45");
  }

  function handleTrackDragOver(event: React.DragEvent<HTMLDivElement>, trackId: string) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    if (!canDragReorder || !draggedTrackIdRef.current || draggedTrackIdRef.current === trackId) {
      return;
    }

    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    const pointerOffset = event.clientY - rect.top;
    const position: DropPosition = pointerOffset <= rect.height / 2 ? "before" : "after";

    const previous = dragHoverRef.current;
    if (previous?.targetId === trackId && previous.position === position) {
      return;
    }

    dragHoverRef.current = { targetId: trackId, position };
    setDropIndicator(target, position);
  }

  function handleTrackDragEnter(event: React.DragEvent<HTMLDivElement>, trackId: string) {
    event.preventDefault();
    handleTrackDragOver(event, trackId);
  }

  function handleTrackDragLeave(event: React.DragEvent<HTMLDivElement>) {
    const relatedTarget = event.relatedTarget as Node | null;
    if (relatedTarget && event.currentTarget.contains(relatedTarget)) {
      return;
    }

    event.currentTarget.classList.remove(
      "melodiq-drop-before",
      "melodiq-drop-after",
      "border-t-2",
      "border-b-2",
      "border-blue-400/70",
      "bg-blue-500/5"
    );

    if (dragHoverRef.current?.targetId === event.currentTarget.dataset.trackId) {
      dragHoverRef.current = null;
    }
  }

  function handleTrackDrop(event: React.DragEvent<HTMLDivElement>, trackId: string) {
    event.preventDefault();
    clearDropIndicator(event.currentTarget.parentElement);
    // Inspo-only drag sources must never reorder the list.
    if (!canDragReorder) {
      draggedTrackIdRef.current = null;
      dragHoverRef.current = null;
      return;
    }
    const sourceId = draggedTrackIdRef.current ?? event.dataTransfer.getData("text/plain");
    const dropPosition = dragHoverRef.current?.targetId === trackId
      ? dragHoverRef.current.position
      : "before";

    if (sourceId && sourceId !== trackId) {
      moveTrackInManualOrder(sourceId, trackId, dropPosition);
    }

    draggedTrackIdRef.current = null;
    dragHoverRef.current = null;
  }

  function handleTrackDragEnd(event: React.DragEvent<HTMLDivElement>) {
    event.currentTarget.classList.remove("opacity-45");
    draggedTrackIdRef.current = null;
    dragHoverRef.current = null;
    
    // Cleanup any orphaned styles
    const container = event.currentTarget.parentElement;
    clearDropIndicator(container);
  }

  const canDragReorder = enableDragReorder && searchQuery.trim().length === 0;

  return (
    <>
      {confirmMassDelete && (
        <ConfirmDialog
          message={`Delete ${useSelectionStore.getState().selectedIds.size} track${useSelectionStore.getState().selectedIds.size > 1 ? "s" : ""}? This cannot be undone.`}
          onConfirm={executeMassDelete}
          onCancel={() => setConfirmMassDelete(false)}
        />
      )}
      {archiveResults && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-md w-[calc(100%-2rem)]  border border-line bg-surface shadow-2xl p-4 flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-ink-muted">
              Archived {archiveResults.archivedCount} track{archiveResults.archivedCount === 1 ? "" : "s"}.
              {archiveResults.failed.length > 0 && ` ${archiveResults.failed.length} failed.`}
            </p>
            <button
              onClick={clearArchiveResults}
              className="text-ink-dim hover:text-ink-muted transition-colors shrink-0"
            >
              ✕
            </button>
          </div>
          {archiveResults.failed.length > 0 && (
            <ul className="text-xs text-ink-dim space-y-1">
              {archiveResults.failed.map((f) => (
                <li key={f.trackId}>
                  {f.title}: {f.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {hideResults && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-md w-[calc(100%-2rem)]  border border-line bg-surface shadow-2xl p-4 flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-ink-muted">
              Hid {hideResults.hiddenCount} track{hideResults.hiddenCount === 1 ? "" : "s"}. All audio files kept — restore them from the Archive tab.
              {hideResults.failed.length > 0 && ` ${hideResults.failed.length} failed.`}
            </p>
            <button
              onClick={clearHideResults}
              className="text-ink-dim hover:text-ink-muted transition-colors shrink-0"
            >
              ✕
            </button>
          </div>
          {hideResults.failed.length > 0 && (
            <ul className="text-xs text-ink-dim space-y-1">
              {hideResults.failed.map((f) => (
                <li key={f.trackId}>
                  {f.title}: {f.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {confirmMassHide && (
        <ConfirmDialog
          message={`Hide ${useSelectionStore.getState().selectedIds.size} track${useSelectionStore.getState().selectedIds.size > 1 ? "s" : ""}? They disappear from your lists but keep all audio files, and you can restore them from the Archive tab.`}
          onConfirm={executeMassHide}
          onCancel={() => setConfirmMassHide(false)}
        />
      )}
      {confirmPurgeFailed && (
        <ConfirmDialog
          message={`Verwijder ${failedTrackCount} mislukte track${failedTrackCount === 1 ? "" : "s"}? Ze gaan naar de prullenbak, niet permanent weg — je herstelt ze volledig vanuit het Prullenbak-tabblad.`}
          confirmLabel="Verwijderen"
          onConfirm={executePurgeFailed}
          onCancel={() => setConfirmPurgeFailed(false)}
        />
      )}
      <div className="space-y-1">
        <TrackListHeader
          displayedTracks={displayedTracks}
          sortOrder={sortOrder}
          setSortOrder={setSortOrder}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          searchLyrics={searchLyrics}
          setSearchLyrics={setSearchLyrics}
          enableDragReorder={enableDragReorder}
          hideSortOptions={!!dragOrderKey}
          showJumpToCurrent={!!currentTrack && !currentTrackVisible}
          onJumpToCurrent={scrollToCurrentTrack}
          // Only offered when there is something to purge — a dead button on
          // every healthy library is noise.
          failedTrackCount={failedTrackCount}
          purgingFailed={purgingFailed}
          onPurgeFailed={() => setConfirmPurgeFailed(true)}
        />

        <SelectionActionPill
          displayedTracks={displayedTracks}
          deleting={deleting}
          onMassDelete={handleMassDelete}
          archiving={archiving}
          onMassArchive={handleMassArchive}
          hiding={hiding}
          onMassHide={handleMassHide}
        />

        <div ref={sentinelRef} className="h-0 w-full" />

        {/* Floating "New tracks generating" notification */}
        {!isTopInView && hasGeneratingTracks && (
          <div className="sticky top-[42px] z-20 flex justify-center w-full pointer-events-none animate-[slideDown_0.2s_ease-out]">
            <button
              type="button"
              onClick={scrollToTop}
              className="pointer-events-auto flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-accent text-ink text-sm font-semibold shadow-xl hover:bg-accent-strong transition-all hover:scale-105 active:scale-95 border border-accent/40"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-white"></span>
              </span>
              <span>Nieuwe tracks in aanmaak • Klik om omhoog te scrollen</span>
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 10l7-7m0 0l7 7m-7-7v18" />
              </svg>
            </button>
          </div>
        )}

        {paginatedTracks.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <svg className="w-12 h-12 text-ink-dim mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
            </svg>
            <p className="text-ink-dim text-sm">
              {tracks.length > 0 && searchQuery.trim().length > 0 ? "No tracks match your search" : "No tracks yet"}
            </p>
          </div>
        ) : (
          <>
            {paginatedTracks.map((track, index) => {
              return (
                <div
                  key={track.id}
                  data-track-id={track.id}
                  draggable={canDragReorder || enableInspoDrag}
                  onDragStart={(event) => handleTrackDragStart(event, track.id)}
                  onDragOver={(event) => handleTrackDragOver(event, track.id)}
                  onDragEnter={(event) => handleTrackDragEnter(event, track.id)}
                  onDragLeave={handleTrackDragLeave}
                  onDrop={(event) => handleTrackDrop(event, track.id)}
                  onDragEnd={handleTrackDragEnd}
                  className={canDragReorder ? " border border-transparent transition-colors" : undefined}
                >
                  <TrackCard
                    track={optimisticWorkspaceOverlayById.get(track.id) ?? track}
                    onPlay={handlePlay}
                    onSelect={onSelect}
                    onDelete={onDelete}
                    onDeleteTracks={deleteTrackIds}
                    onReusePrompt={onReusePrompt}
                    onAddToQueue={onAddToQueue}
                    onAddToPlaylist={onAddToPlaylist}
                    onMoveToWorkspace={handleMoveToWorkspace}
                    playlists={playlists}
                    tracksById={tracksById}
                    onTitleUpdate={onTitleUpdate}
                    onArtistUpdate={onArtistUpdate}
                    workspaceById={workspaceById}
                    orderedWorkspaceOptions={orderedWorkspaceOptions}
                    workspaceDisplayNameById={workspaceDisplayNameById}
                    workspaceCoverById={workspaceCoverById}
                    onToggleSelection={handleToggleSelection}
                    onEditDetails={onEditDetails}
                    isDetailSelected={selectedTrackId === track.id}
                    relaxed={relaxed}
                    hideCover={hideCovers}
                    showGenerationMeta={showGenerationMeta}
                    trackNumber={showTrackNumbers ? index + 1 : undefined}
                  />
                </div>
              );
            })}

            {/* Sentinel for infinite scroll */}
            {visibleCount < displayedTracks.length && (
              <div ref={loadMoreSentinelRef} className="h-8 w-full flex items-center justify-center py-4">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-line/20 border-t-white/60" />
              </div>
            )}
          </>
        )}
      </div>

      {!isTopInView && (
        <div className="sticky bottom-6 mr-2 z-40 flex justify-end pointer-events-none">
          <button
            type="button"
            onClick={scrollToTop}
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
    </>
  );
});
