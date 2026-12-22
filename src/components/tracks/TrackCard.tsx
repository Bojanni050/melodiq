"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "@/components/tracks/ConfirmDialog";
import ArtistLink from "@/components/artist/ArtistLink";
import { resolveArtistSlug, useArtistSlugMap } from "@/hooks/useArtistSlugMap";
import { useT } from "@/hooks/useT";
import { isLyricsTaskSubmission } from "@/lib/parse-lyrics";
import useSWR from "swr";
import { usePlayerStore, useWorkspaceStore, useSelectionStore, useUserStore, usePlaylistStore, useArchiveLinksStore, useReleaseStore, selectionModeFromEvent, type Workspace, type SelectionMode } from "@/lib/store";
import { useRouter } from "next/navigation";
import { formatTrackDateTime, formatGenerationTime, formatDuration } from "@/lib/track-utils";
import { shortTrackId, isForExpectedTrack } from "@/lib/track-id";
import type { PlaylistOption, ReuseScope, TrackItem } from "@/components/tracks/types";
import { STEM_TYPES } from "@/lib/stem-types";
import { MASTER_VARIATIONS } from "@/lib/master-types";
import { withCdn } from "@/lib/cdn-client";
import { playlistByTrackId } from "@/lib/stores/trackIndexes";
import { normalizeTclEditorBehavior } from "@/lib/tcl/editor-behavior";
import { useSWRConfig } from "swr";

// Extracted Sub-components
import AlreadyInPlaylistDialog from "./AlreadyInPlaylistDialog";
import CreatePlaylistDialog from "./CreatePlaylistDialog";
import PlaylistPickerDialog from "./PlaylistPickerDialog";
import ReleasePickerDialog from "./ReleasePickerDialog";
import DuplicatePlaylistDialog from "./DuplicatePlaylistDialog";
import LinkToArchiveDialog from "./LinkToArchiveDialog";
import MergeWorkspaceDialog from "./MergeWorkspaceDialog";
import MoveToWorkspaceDialog from "./MoveToWorkspaceDialog";
import TrackPlayButton from "./TrackPlayButton";
import TrackRating from "./TrackRating";
import TrackActionMenu from "./TrackActionMenu";
import CreateVoiceFromTrackDialog from "./CreateVoiceFromTrackDialog";
import CoverTrackDialog from "./CoverTrackDialog";
import TranscribeLyricsConfirmDialog from "./TranscribeLyricsConfirmDialog";
import { canCloneVoiceFromTrack } from "@/lib/voice-clone-capability";
import { canCoverTrack } from "@/lib/cover-capability";
import TrackDnaPanel from "./TrackDnaPanel";
import SectionReplaceEditor from "./SectionReplaceEditor";

import { useTrackInlineEdit } from "./useTrackInlineEdit";
import { useTrackCardActions } from "./useTrackCardActions";
import StemRow from "./StemRow";
import MasterRow from "./MasterRow";

async function settingsFetcher(url: string): Promise<Record<string, string>> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(res.statusText || "Request failed");
  return res.json();
}

/** Play-only fallback used when the cover is hidden (release listings). */
function CompactPlayButton({
  track,
  isCurrentlyPlaying,
  isPlaying,
  onPlayClick,
}: {
  track: TrackItem;
  isCurrentlyPlaying: boolean;
  isPlaying: boolean;
  onPlayClick: () => void;
}) {
  const playable = track.status === "done";
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (!playable) return;
          onPlayClick();
        }}
        disabled={!playable}
        className={`flex h-9 w-9 items-center justify-center rounded-full bg-white/8 text-ink transition-colors hover:bg-white/15 disabled:opacity-40 ${
          isCurrentlyPlaying ? "ring-2 ring-accent/40" : ""
        }`}
        aria-label={isCurrentlyPlaying && isPlaying ? "Pause" : "Play"}
      >
        {isCurrentlyPlaying && isPlaying ? (
          <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
          </svg>
        ) : (
          <svg className="ml-0.5 h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24">
            <path d="M8 5v14l11-7z" />
          </svg>
        )}
      </button>
    </span>
  );
}

const TrackCard = memo(function TrackCard({
  track,
  onPlay,
  onSelect,
  onDelete,
  onDeleteTracks,
  onReusePrompt,
  onAddToQueue,
  onAddToPlaylist,
  onMoveToWorkspace: onMoveToWorkspaceProp,
  playlists,
  tracksById,
  onTitleUpdate,
  onArtistUpdate,
  workspaceById: workspaceByIdProp,
  orderedWorkspaceOptions: orderedWorkspaceOptionsProp,
  workspaceDisplayNameById: workspaceDisplayNameByIdProp,
  workspaceCoverById: workspaceCoverByIdProp,
  onToggleSelection,
  onEditDetails,
  isDetailSelected = false,
  isOwner = true,
  relaxed = false,
  hideCover = false,
  showGenerationMeta = false,
  trackNumber,
}: {
  track: TrackItem;
  onPlay: (track: TrackItem) => void;
  onSelect: (track: TrackItem) => void;
  onDelete?: (trackId: string) => void;
  onDeleteTracks?: (trackIds: string[]) => Promise<void> | void;
  onReusePrompt?: (track: TrackItem, scope: ReuseScope) => void;
  onAddToQueue?: (track: TrackItem) => void;
  onAddToPlaylist?: (
    trackId: string,
    playlistId: string,
    options?: { allowDuplicate?: boolean }
  ) => void;
  onMoveToWorkspace?: (trackId: string, workspaceId: string) => void;
  playlists?: PlaylistOption[];
  tracksById?: Map<string, TrackItem>;
  onTitleUpdate?: (trackId: string, newTitle: string) => void;
  onArtistUpdate?: (trackId: string, artistName: string | null) => void;
  workspaceById?: Map<string, Workspace>;
  orderedWorkspaceOptions?: { workspace: Workspace; depth: number }[];
  workspaceDisplayNameById?: Map<string, string>;
  workspaceCoverById?: Map<string, string | null>;
  onToggleSelection?: (trackId: string, mode: SelectionMode) => void;
  onEditDetails?: (track: TrackItem) => void;
  isDetailSelected?: boolean;
  isOwner?: boolean;
  /** Relax mode: render only cover, title, artist, heart, playtime and DNA. */
  relaxed?: boolean;
  /** Hide the cover artwork (e.g. release listings, where the release cover leads). A compact play button takes its place. */
  hideCover?: boolean;
  /** Show how the track was generated (Suno Max, cloned voice) — Studio recent tracks and the Library. */
  showGenerationMeta?: boolean;
  /** 1-based position shown in front of the row (release track listings). */
  trackNumber?: number;
}) {
  const isSelected = useSelectionStore((state) => state.selectedIds.has(track.id));
  const user = useUserStore((state) => state.user);
  const isListenerRole = user?.role === "listener" || user?.role == null;
  const artistAlias = useUserStore((state) => state.user?.artistAlias);
  const t = useT();
  const allPlaylists = usePlaylistStore((state) => state.playlists);
  const setSelectedPlaylistId = usePlaylistStore((state) => state.setSelectedPlaylistId);
  const router = useRouter();
  const artistSlugMap = useArtistSlugMap();
  const artistPageSlug = resolveArtistSlug(artistSlugMap, track.artistName || artistAlias);
  // Indexed lookup rather than a scan per card — see trackIndexes.ts.
  const trackPlaylist = usePlaylistStore(
    (state) => playlistByTrackId(state.playlists).get(track.id) ?? null
  );
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const archiveLinkKind = useArchiveLinksStore((state) => state.links[track.id]);
  const loadArchiveLinks = useArchiveLinksStore((state) => state.load);
  useEffect(() => {
    loadArchiveLinks();
  }, [loadArchiveLinks]);
  const setIsPlaying = usePlayerStore((state) => state.setIsPlaying);
  const isCurrentlyPlaying = currentTrack?.id === track.id;
  const playClickCooldownRef = useRef(0);

  const [optimisticPlayCount, setOptimisticPlayCount] = useState(track.playCount ?? 0);
  const [optimisticOthersPlayCount, setOptimisticOthersPlayCount] = useState(track.othersPlayCount ?? 0);
  const [dnaOpen, setDnaOpen] = useState(false);
  // Keep the panel in the DOM after first open so the fetch doesn't repeat
  // every time the card is toggled — the animation wrapper hides it instead.
  const [dnaMounted, setDnaMounted] = useState(false);
  useEffect(() => { if (dnaOpen) setDnaMounted(true); }, [dnaOpen]);
  const [stemsOpen, setStemsOpen] = useState(false);
  const [stemsMounted, setStemsMounted] = useState(false);
  useEffect(() => { if (stemsOpen) setStemsMounted(true); }, [stemsOpen]);
  const [masteringOpen, setMasteringOpen] = useState(false);
  const [masteringMounted, setMasteringMounted] = useState(false);
  useEffect(() => { if (masteringOpen) setMasteringMounted(true); }, [masteringOpen]);
  const [editSectionOpen, setEditSectionOpen] = useState(false);
  const [editSectionMounted, setEditSectionMounted] = useState(false);
  useEffect(() => { if (editSectionOpen) setEditSectionMounted(true); }, [editSectionOpen]);
  const { mutate } = useSWRConfig();
  const [showLinkToArchiveDialog, setShowLinkToArchiveDialog] = useState(false);
  const [reanalyzingAudio, setReanalyzingAudio] = useState(false);
  const [dnaRefreshKey, setDnaRefreshKey] = useState(0);
  const [retryingWav, setRetryingWav] = useState(false);
  const [retryWavResult, setRetryWavResult] = useState<"success" | "error" | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [recoverResult, setRecoverResult] = useState<"success" | "error" | "pending" | null>(null);
  const [convertingMp3, setConvertingMp3] = useState(false);
  const [convertMp3Result, setConvertMp3Result] = useState<"success" | "error" | null>(null);
  const [localS3KeyMp3, setLocalS3KeyMp3] = useState<string | null>(track.s3KeyMp3 ?? null);

  useEffect(() => {
    setLocalS3KeyMp3(track.s3KeyMp3 ?? null);
  }, [track.s3KeyMp3]);
  const [localS3KeyOgg, setLocalS3KeyOgg] = useState<string | null>(track.s3KeyOgg ?? null);
  const [localFormat, setLocalFormat] = useState<string | null>(track.format ?? null);

  useEffect(() => {
    setLocalS3KeyOgg(track.s3KeyOgg ?? null);
  }, [track.s3KeyOgg]);

  useEffect(() => {
    setLocalFormat(track.format ?? null);
  }, [track.format]);

  const effectiveS3KeyMp3 = localS3KeyMp3 ?? track.s3KeyMp3 ?? null;
  const effectiveS3KeyOgg = localS3KeyOgg ?? track.s3KeyOgg ?? null;
  const effectiveFormat = localFormat ?? track.format ?? "mp3";
  const [togglingPublish, setTogglingPublish] = useState(false);
  // Local mirror of the publish status so the Released/Unreleased label flips
  // immediately after a toggle, without waiting for the parent list to refetch.
  const [localReleaseStatus, setLocalReleaseStatus] = useState<string | null>(track.releaseStatus ?? null);
  useEffect(() => {
    setLocalReleaseStatus(track.releaseStatus ?? null);
  }, [track.releaseStatus]);
  const [generatingTcl, setGeneratingTcl] = useState(false);
  const [tclError, setTclError] = useState<string | null>(null);
  const [confirmRegenerateTcl, setConfirmRegenerateTcl] = useState(false);
  const [showTclDoneDialog, setShowTclDoneDialog] = useState(false);
  const [showCreateVoiceDialog, setShowCreateVoiceDialog] = useState(false);
  const [showCoverDialog, setShowCoverDialog] = useState(false);
  // Local mirror of "this track now has a TCL document", so the TCL badge (and
  // the menu's Open/Regenerate entries) flip the moment the poll reports done.
  // Relying on the parent list refetch alone isn't enough: pages that don't
  // listen for tracks-changed (Studio, Workspaces, Releases) only pick it up on
  // their next full fetch, and the alignment row is marked done just before
  // tracks.lyricsTimestamps is written, so a refetch fired at that instant can
  // still carry the old row.
  const [tclReadyLocally, setTclReadyLocally] = useState(false);
  const { data: appSettings } = useSWR<Record<string, string>>("/api/settings", settingsFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 60000,
  });
  const tclEditorBehavior = normalizeTclEditorBehavior(appSettings?.TCL_AUTO_JUMP_EDITOR);

  function failTclGeneration(message: string) {
    setGeneratingTcl(false);
    setTclError(message);
    setTimeout(() => setTclError(null), 5000);
  }

  async function handleGenerateTclClick() {
    setGeneratingTcl(true);
    setTclError(null);
    try {
      const res = await fetch(`/api/tracks/${track.id}/generate-tcl`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        failTclGeneration(body?.error || "Time-coded lyrics generation failed");
        return;
      }
      if (!isForExpectedTrack(body?.trackId, track.id, "generate-tcl")) {
        failTclGeneration("Generation started for the wrong track — please retry.");
        return;
      }
    } catch (error) {
      console.error("Failed to start time-coded lyrics generation:", error);
      failTclGeneration("Network error — could not reach the server.");
      return;
    }

    // QuickLRC alignment runs in the background (can take up to ~90s) — poll
    // trackAlignments.status instead of blocking on the HTTP request, which
    // would otherwise risk tripping a reverse-proxy gateway timeout.
    const startedAt = Date.now();
    const poll = async () => {
      if (Date.now() - startedAt > 180_000) {
        failTclGeneration("Time-coded lyrics generation is taking longer than expected — check back shortly.");
        return;
      }
      try {
        const res = await fetch(`/api/tracks/${track.id}/generate-tcl`);
        const data = await res.json().catch(() => null);
        if (!isForExpectedTrack(data?.trackId, track.id, "generate-tcl poll")) {
          setTimeout(poll, 4000);
          return;
        }
        if (data?.status === "done") {
          setGeneratingTcl(false);
          setTclReadyLocally(true);
          void mutate("/api/tracks");
          window.dispatchEvent(new CustomEvent("tracks-changed"));
          if (tclEditorBehavior === "always") router.push(`/timecoded-editor/${track.id}`);
          else if (tclEditorBehavior === "ask") setShowTclDoneDialog(true);
          return;
        }
        if (data?.status === "failed") {
          failTclGeneration(data?.error || "Time-coded lyrics generation failed");
          return;
        }
      } catch {
        // transient network hiccup — keep polling rather than aborting the wait
      }
      setTimeout(poll, 4000);
    };
    setTimeout(poll, 4000);
  }

      async function handleReanalyzeAudio() {
        setReanalyzingAudio(true);
        try {
          const res = await fetch(`/api/tracks/${track.id}/reanalyze-audio`, { method: "POST" });
          const body = await res.json().catch(() => null);
          if (!res.ok) {
            console.error(`Failed to re-analyze audio: HTTP ${res.status}`, body);
            return;
          }
          if (!isForExpectedTrack(body?.trackId, track.id, "reanalyze-audio")) return;
          setDnaRefreshKey((key) => key + 1);
        } catch (error) {
          console.error("Failed to re-analyze audio:", error);
        } finally {
          setReanalyzingAudio(false);
        }
      }

      const [advancedDnaRunning, setAdvancedDnaRunning] = useState(false);
      const [advancedDnaResult, setAdvancedDnaResult] = useState<{ summary: string | null; lyricsAnalysis: string | null; compositionAnalysis: string | null; tips: string[]; compositionScore?: number | null; vocalScore?: number | null; productionScore?: number | null; overallScore?: number | null } | null>(() => {
        if (!track.advancedDna) return null;
        try { return JSON.parse(track.advancedDna); } catch { return null; }
      });
      // The track list sends `hasAdvancedDna` instead of the analysis body, so
      // the 🧬 badge reads the flag while the text itself is fetched only when
      // the DNA panel is actually opened.
      const hasAdvancedDna = Boolean(advancedDnaResult) || Boolean(track.hasAdvancedDna);
      // True while the stored analysis is being pulled in, so the panel can say
      // "loading" instead of showing the empty state and inviting a re-run.
      const [advancedDnaLoading, setAdvancedDnaLoading] = useState(false);
      const [advancedDnaLoaded, setAdvancedDnaLoaded] = useState(false);
      const [advancedDnaError, setAdvancedDnaError] = useState<string | null>(null);

      // Pull the stored analysis body the first time the panel is opened.
      // Runs for every track, not just the ones the list flagged: the flag is a
      // convenience for the badge, and hydrating regardless keeps the panel
      // correct when the list payload is stale (e.g. analysis generated in this
      // session or in another tab).
      useEffect(() => {
        if (!dnaMounted || advancedDnaResult || advancedDnaLoaded) return;
        let active = true;
        setAdvancedDnaLoading(true);
        (async () => {
          try {
            const res = await fetch(`/api/tracks/${track.id}/analyze-advanced`);
            if (!res.ok || !active) return;
            const payload = await res.json();
            if (!active) return;
            setAdvancedDnaLoaded(true);
            if (payload?.analysis) setAdvancedDnaResult(payload.analysis);
          } catch (error) {
            console.error("Failed to load stored advanced DNA:", error);
          } finally {
            if (active) setAdvancedDnaLoading(false);
          }
        })();
        return () => { active = false; };
      }, [dnaMounted, advancedDnaResult, advancedDnaLoaded, track.id]);

      async function handleAdvancedDna() {
        setAdvancedDnaRunning(true);
        setAdvancedDnaError(null);
        try {
          const url = hasAdvancedDna
            ? `/api/tracks/${track.id}/analyze-advanced?refresh=true`
            : `/api/tracks/${track.id}/analyze-advanced`;
          const res = await fetch(url, { method: "POST" });
          if (!res.ok) {
            const body = await res.json().catch(() => null);
            setAdvancedDnaError(
              typeof body?.error === "string" ? body.error : `Advanced analysis failed (HTTP ${res.status}).`
            );
            return;
          }
          const data = await res.json();
          if (!isForExpectedTrack(data?.trackId, track.id, "analyze-advanced")) return;
          setAdvancedDnaResult(data);
          setDnaRefreshKey((key) => key + 1);
        } catch (error) {
          console.error("Failed advanced DNA analysis:", error);
          setAdvancedDnaError("Advanced analysis failed — see the server log.");
        } finally {
          setAdvancedDnaRunning(false);
        }
      }

      async function handleRetryWav() {
        setRetryingWav(true);
        setRetryWavResult(null);
    try {
      const res = await fetch("/api/tracks/retry-wav", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackId: track.id }),
      });
      const body = await res.json().catch(() => null);
      // Scoped by trackId in the request, so every result the server returns
      // should be for this track — flag it if that ever isn't true.
      const results = Array.isArray(body?.results) ? body.results : [];
      const scopedCorrectly = results.length === 0 || results.every((r: { trackId?: string }) => isForExpectedTrack(r?.trackId, track.id, "retry-wav"));
      if (!res.ok || !body?.retried || !scopedCorrectly) {
        console.error(`Failed to retry WAV: HTTP ${res.status}`, body);
        setRetryWavResult("error");
      } else {
        setRetryWavResult("success");
      }
    } catch (error) {
      console.error("Failed to retry WAV:", error);
      setRetryWavResult("error");
    } finally {
      setRetryingWav(false);
      setTimeout(() => setRetryWavResult(null), 4000);
    }
  }

  async function handleRecover() {
    setRecovering(true);
    setRecoverResult(null);
    try {
      const res = await fetch(`/api/tracks/${track.id}/recover`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (res.status === 409) {
        // Provider is still working on it — not an error, just early.
        setRecoverResult("pending");
        return;
      }
      if (!res.ok || !body?.track || !isForExpectedTrack(body.track.id, track.id, "recover")) {
        console.error(`Failed to recover generation: HTTP ${res.status}`, body);
        setRecoverResult("error");
        return;
      }
      setRecoverResult(body.track.status === "done" ? "success" : "error");
      mutate((key: any) => typeof key === "string" && key.startsWith("/api/tracks"), undefined, { revalidate: true });
      window.dispatchEvent(new CustomEvent("tracks-changed"));
    } catch (error) {
      console.error("Failed to recover generation:", error);
      setRecoverResult("error");
    } finally {
      setRecovering(false);
      setTimeout(() => setRecoverResult(null), 6000);
    }
  }

  async function handleConvertMp3() {    setConvertingMp3(true);
    setConvertMp3Result(null);
    try {
      const res = await fetch(`/api/tracks/${track.id}/convert-mp3`, {
        method: "POST",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) {
        console.error(`Failed to convert to MP3: HTTP ${res.status}`, body);
        setConvertMp3Result("error");
      } else if (!isForExpectedTrack(body?.trackId, track.id, "convert-mp3")) {
        setConvertMp3Result("error");
      } else {
        setConvertMp3Result("success");
        const nextMp3Key = body.s3KeyMp3 || `tracks/${track.id}/audio.mp3`;
        setLocalS3KeyMp3(nextMp3Key);
        mutate((key: any) => typeof key === "string" && key.startsWith("/api/tracks"), undefined, { revalidate: true });
        window.dispatchEvent(new CustomEvent("tracks-changed"));
        const cur = usePlayerStore.getState().currentTrack;
        if (cur && cur.id === track.id) {
          usePlayerStore.getState().setCurrentTrack({
            ...cur,
            s3KeyMp3: nextMp3Key,
          });
        }
      }
    } catch (error) {
      console.error("Failed to convert to MP3:", error);
      setConvertMp3Result("error");
    } finally {
      setConvertingMp3(false);
      setTimeout(() => setConvertMp3Result(null), 4000);
    }
  }

  async function handleTogglePublish() {
    if (track.status !== "done") return;
    const isCurrentlyPublished = localReleaseStatus === "published";
    const nextStatus = isCurrentlyPublished ? "unpublished" : "published";
    const nextPublishDate = isCurrentlyPublished ? null : new Date().toISOString();
    setTogglingPublish(true);
    try {
      const res = await fetch(`/api/tracks/${track.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          releaseStatus: nextStatus,
          publishDate: nextPublishDate,
        }),
      });
      if (!res.ok) {
        console.error(`Failed to update publish status: HTTP ${res.status}`);
        return;
      }
      setLocalReleaseStatus(nextStatus);
      // Publishing auto-creates a single release and unpublishing unpublishes
      // it server-side — reload so release-derived UI (Releases page, release
      // pickers, badges) matches.
      void useReleaseStore.getState().loadReleases();
      void mutate("/api/tracks");
      window.dispatchEvent(new CustomEvent("tracks-changed"));
    } catch (error) {
      console.error("Failed to toggle publish:", error);
    } finally {
      setTogglingPublish(false);
    }
  }

  async function handleArchive() {
    if (track.status !== "done") return;
    const trackTitle = track.title || track.prompt?.substring(0, 60) || "Deze track";

    // Soft warnings, fetched before confirming: the server no longer refuses
    // these tracks, so the only place the user learns "this one is published /
    // a Master Track / on a playlist" is right here. Fetched up front because
    // window.confirm is synchronous and cannot await mid-dialog.
    let warningLines: string[] = [];
    try {
      const warnRes = await fetch(`/api/tracks/${track.id}/archive`, { method: "GET" });
      if (warnRes.ok) {
        const body = await warnRes.json().catch(() => null);
        if (Array.isArray(body?.warnings)) {
          warningLines = body.warnings.map((w: { detail: string }) => `- ${w.detail}`);
        }
      }
    } catch {
      // A failed warning lookup must not block archiving; the archive itself
      // still returns its own warnings in the POST response.
    }

    const confirmArchive = window.confirm(
      `Weet je zeker dat je "${trackTitle}" wilt archiveren?\n\n` +
      `- Alleen de originele mp3 wordt bewaard (s3Key)\n` +
      `- De HD/WAV-versie, alle stems en alle masters worden permanently verwijderd van S3\n` +
      `- Track DNA en lyrics worden behouden` +
      (warningLines.length > 0 ? `\n\nLet op bij deze track:\n${warningLines.join("\n")}` : "")
    );
    if (!confirmArchive) return;
    try {
      const res = await fetch(`/api/tracks/${track.id}/archive`, { method: "POST" });
      if (!res.ok) {
        console.error(`Failed to archive track: HTTP ${res.status}`);
        return;
      }
      void mutate("/api/tracks");
      window.dispatchEvent(new CustomEvent("tracks-changed"));
    } catch (error) {
      console.error("Failed to archive track:", error);
    }
  }

  useEffect(() => {
    setOptimisticPlayCount(track.playCount ?? 0);
  }, [track.playCount]);

  useEffect(() => {
    setOptimisticOthersPlayCount(track.othersPlayCount ?? 0);
  }, [track.othersPlayCount]);

  useEffect(() => {
    function handleTrackPlayed(event: Event) {
      const e = event as CustomEvent<{ trackId?: string; playCount?: number; othersPlayCount?: number }>;
      if (e.detail?.trackId !== track.id) return;
      const nextCount = e.detail?.playCount;
      const nextOthersCount = e.detail?.othersPlayCount;
      if (typeof nextCount === "number" && Number.isFinite(nextCount)) {
        setOptimisticPlayCount(nextCount);
      } else if (typeof nextOthersCount !== "number") {
        setOptimisticPlayCount((count) => Math.max(1, count + 1));
      }
      if (typeof nextOthersCount === "number" && Number.isFinite(nextOthersCount)) {
        setOptimisticOthersPlayCount(nextOthersCount);
      }
    }
    window.addEventListener("melodiq:track-played", handleTrackPlayed);
    return () => window.removeEventListener("melodiq:track-played", handleTrackPlayed);
  }, [track.id]);

  const edit = useTrackInlineEdit(track, onTitleUpdate, onArtistUpdate);
  // Inline editing is owner-only. publicSource marks tracks served by the
  // public catalogue APIs (Discover/Releases, public playlists, the logged-out
  // library view): those rows are read-only no matter who is looking at them.
  const canManage = isOwner && !track.publicSource;
  const actions = useTrackCardActions({ track, tracksById, onDelete, onDeleteTracks, onAddToPlaylist, onMoveToWorkspace: onMoveToWorkspaceProp });

  // Workspace derived data (computed once in TrackList and passed as props)
  const workspaces = useMemo(() => {
    return workspaceByIdProp ? Array.from(workspaceByIdProp.values()) : [];
  }, [workspaceByIdProp]);
  const workspaceById = useMemo(
    () => workspaceByIdProp ?? new Map(workspaces.map((w) => [w.id, w])),
    [workspaceByIdProp, workspaces]
  );
  const orderedWorkspaceOptions = useMemo(() => {
    if (orderedWorkspaceOptionsProp) return orderedWorkspaceOptionsProp;
    const roots = workspaces.filter((w) => !w.parentWorkspaceId);
    const childrenByParent = new Map<string, typeof workspaces>();
    workspaces.filter((w) => Boolean(w.parentWorkspaceId)).forEach((w) => {
      const parentId = w.parentWorkspaceId as string;
      childrenByParent.set(parentId, [...(childrenByParent.get(parentId) ?? []), w]);
    });
    return roots.flatMap((root) => {
      const children = childrenByParent.get(root.id) ?? [];
      return [{ workspace: root, depth: 0 }, ...children.map((child) => ({ workspace: child, depth: 1 }))];
    });
  }, [orderedWorkspaceOptionsProp, workspaces]);
  const workspaceDisplayNameById = useMemo(() => {
    if (workspaceDisplayNameByIdProp) return workspaceDisplayNameByIdProp;
    const map = new Map<string, string>();
    workspaces.forEach((w) => {
      if (!w.parentWorkspaceId) { map.set(w.id, w.name); return; }
      const parentName = workspaceById.get(w.parentWorkspaceId)?.name;
      map.set(w.id, parentName ? `${parentName} / ${w.name}` : w.name);
    });
    return map;
  }, [workspaceDisplayNameByIdProp, workspaceById, workspaces]);
  // Unambiguous by construction: a workspace is only ever matched via
  // track.workspaceId — never by scanning trackIds membership.
  const assignedWorkspaceName = useMemo(() => {
    if (!track.workspaceId) return null;
    const assigned = workspaces.find((w) => !w.isDefault && w.id === track.workspaceId);
    return assigned?.name ?? null;
  }, [track.workspaceId, workspaces]);
  const workspaceCoverById = workspaceCoverByIdProp ?? new Map<string, string | null>();

  // Derived display values
  const playCount = optimisticPlayCount;
  const othersPlayCount = optimisticOthersPlayCount;
  const isNewUnplayed = track.status === "done" && playCount === 0;
  const statusConfig = {
    pending: { color: "bg-yellow-500/20 text-yellow-300", label: "Queued" },
    generating: { color: "bg-blue-500/20 text-blue-300", label: "Creating" },
    done: isNewUnplayed
      ? { color: "bg-yellow-500/20 text-yellow-300", label: "New" }
      : { color: "bg-green-500/20 text-green-300", label: "Ready" },
    failed: { color: "bg-red-500/20 text-red-300", label: "Failed" },
  };
  const baseStatus = statusConfig[track.status];
  const status = isCurrentlyPlaying
    ? isPlaying
      ? { color: "bg-accent/20 text-accent border border-accent/30", label: "Now playing" }
      : { color: "bg-white/5 text-ink-muted border border-line", label: "Paused" }
    : baseStatus;
  const statusAnimationClass = track.status === "generating" ? "animate-[pulse_2.2s_ease-in-out_infinite]" : "";
  const createdAt = formatTrackDateTime(new Date(track.createdAt));
  const generationTime = formatGenerationTime(track.createdAt, track.completedAt);
  const title = (track.title || track.prompt.substring(0, 50)).replace(/\s*\(2\)\s*$/, "");
  const styleDesc = track.prompt.length > 80 ? track.prompt.substring(0, 80) + "..." : track.prompt;
  const mp3Label = (effectiveFormat ?? "mp3").toUpperCase();
  const hdLabel = track.formatHd ? track.formatHd.toUpperCase() : "HD";
  const isUploadedTrack = track.provider === "upload";
  // Generation provenance labels only where the caller opts in (Studio recent
  // tracks and the Library), so releases/workspaces/discover stay unchanged.
  const showSunoMax = showGenerationMeta && track.sunoMaxMode === true;
  // "Which voice sang this" — only when a cloned voice was actually used. The
  // name comes from the track's own snapshot (voice_name), which survives the
  // cloned voice being deleted; older rows have none, so fall back to a generic
  // label rather than hiding the fact that a voice was used.
  const generationVoiceName =
    showGenerationMeta && track.voiceId
      ? track.voiceName?.trim() || t("common.clonedVoice")
      : null;
  const hasTcl =
    (!!track.lyricsTimestamps && !isLyricsTaskSubmission(track.lyricsTimestamps)) ||
    !!track.hasLyricsTimings ||
    tclReadyLocally;
  // The editor works on the alignment document, not on lyricsTimestamps —
  // provider-supplied timings (APIMart) fill the latter without producing
  // anything editable — so the menu keys off hasTclDocument. A track with
  // provider timings and no document therefore still offers "Generate", which
  // is what gives it editable timings.
  const hasTclDocument = !!track.hasTclDocument || tclReadyLocally;
  // Alignment needs finished audio and lyrics either way; whether this reads as
  // a first run or a re-run is just whether a document already exists.
  const tclAlignmentPossible =
    track.status === "done" && !!track.lyrics?.trim() && !!(track.audioUrl || track.s3KeyHd);
  const canGenerateTcl = tclAlignmentPossible && !hasTclDocument;
  const canRegenerateTcl = tclAlignmentPossible && hasTclDocument;
  // Any finished track with vocals and stored audio works: the route clips a
  // 120-second window itself, so the provider that made the track is irrelevant.
  const canCreateVoiceFromTrack = canCloneVoiceFromTrack(track);
  // A cover needs the APIMart task that produced this track; stored audio is not enough.
  const canCover = canCoverTrack(track);
  const rawCoverUrl = actions.coverOverrideUrl ?? track.coverUrl ?? null;
  const effectiveCoverUrl = rawCoverUrl && (rawCoverUrl.startsWith("http") || rawCoverUrl.startsWith("/"))
    ? rawCoverUrl
    : null;
  const audioDna = useMemo<{ compositionScore?: number | null; lyricsScore?: number | null; tempo?: number | null } | null>(() => {
    if (!track.audioDna) return null;
    try {
      return JSON.parse(track.audioDna);
    } catch {
      return null;
    }
  }, [track.audioDna]);
  const hasLyricsAnalysis = audioDna?.lyricsScore != null;
  const bpm = audioDna?.tempo ?? null;
  const generationCompletedOn = track.status === "done" && track.completedAt
    ? new Date(track.completedAt).toLocaleDateString("nl-NL", { day: "2-digit", month: "2-digit", year: "numeric" })
    : null;
  const effectiveThumbUrl = actions.coverOverrideUrl
    ? `${actions.coverOverrideUrl}&thumb=1`
    : track.publicSource
      ? withCdn(`/api/discover/${track.id}/cover?thumb=1`)
      : track.s3KeyCoverThumb
        ? `/api/tracks/${track.id}/cover?thumb=1`
        : effectiveCoverUrl;
  const deleteCount = actions.pendingDeleteIds && actions.pendingDeleteIds.length > 0 ? actions.pendingDeleteIds.length : 1;
  const deleteMessage = deleteCount === 1
    ? "Delete this song? This cannot be undone."
    : `Delete ${deleteCount} selected songs? This cannot be undone.`;

  if (relaxed) {
    return (
      <>
        <div className="group flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-white/5">
          {hideCover ? (
            <CompactPlayButton
              track={track}
              isCurrentlyPlaying={isCurrentlyPlaying}
              isPlaying={isPlaying}
              onPlayClick={() => {
                const now = Date.now();
                if (now - playClickCooldownRef.current < 350) return;
                playClickCooldownRef.current = now;
                if (isCurrentlyPlaying) setIsPlaying(!isPlaying);
                else onPlay(track);
              }}
            />
          ) : (
            <TrackPlayButton
              track={track}
              isCurrentlyPlaying={isCurrentlyPlaying}
              isPlaying={isPlaying}
              effectiveCoverUrl={effectiveCoverUrl}
              effectiveThumbUrl={effectiveThumbUrl}
              isAnalyzing={advancedDnaRunning}
              onPlayClick={() => {
                const now = Date.now();
                if (now - playClickCooldownRef.current < 350) return;
                playClickCooldownRef.current = now;
                if (isCurrentlyPlaying) setIsPlaying(!isPlaying);
                else onPlay(track);
              }}
            />
          )}
          {trackNumber != null && (
            <span className="w-6 shrink-0 text-right font-mono text-xs text-ink-dim tabular-nums" aria-hidden="true">
              {trackNumber}
            </span>
          )}
          <div className="min-w-0 flex-1 cursor-pointer" onClick={() => onSelect(track)}>
            <h3 className={`truncate text-sm font-medium ${isCurrentlyPlaying ? "text-accent" : "text-ink"}`}>
              {title}
            </h3>
            <p className="truncate text-xs text-ink-dim">
              {track.artistName || artistAlias ? (
                <ArtistLink name={track.artistName || artistAlias} className="hover:text-accent transition-colors" />
              ) : (
                <span className="italic opacity-50">no artist</span>
              )}
              {showSunoMax && (
                <span className="ml-2 text-[10px] text-amber-200" title="Generated with Suno Max mode (APIMart)">
                  · Suno Max
                </span>
              )}
              {generationVoiceName && (
                <span className="ml-2 text-[10px] text-fuchsia-200" title={t("common.clonedVoiceTitle", { name: generationVoiceName })}>
                  · {generationVoiceName}
                </span>
              )}
            </p>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-ink-dim tabular-nums">
            {formatDuration(track.duration)}
          </span>
          {track.status === "done" && (
            <TrackRating
              rating={actions.currentRating}
              ratingLoading={actions.ratingLoading}
              onRate={actions.handleRating}
            />
          )}
          {track.status === "done" && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setDnaOpen((v) => !v); }}
              className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-ink-dim transition-colors hover:bg-accent/10 hover:text-accent"
              title={dnaOpen ? "Hide Track DNA" : "Show Track DNA"}
              aria-label={dnaOpen ? "Hide Track DNA" : "Show Track DNA"}
            >
              DNA
              <svg className={`h-3 w-3 shrink-0 transition-transform ${dnaOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          )}
        </div>

        <div
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
            dnaOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="overflow-hidden">
            {dnaMounted && (
              <TrackDnaPanel
                trackId={track.id}
                refreshKey={dnaRefreshKey}
                advancedDnaResult={advancedDnaResult}
                advancedDnaRunning={advancedDnaRunning}
                advancedDnaLoading={advancedDnaLoading}
                advancedDnaError={advancedDnaError}
                onRunAdvancedDna={isListenerRole ? undefined : handleAdvancedDna}
                trackStatus={track.status}
                onReanalyzeAudio={isListenerRole ? undefined : handleReanalyzeAudio}
                reanalyzingAudio={reanalyzingAudio}
              />
            )}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {actions.confirmDelete && (
        <ConfirmDialog
          message={deleteMessage}
          onConfirm={actions.executeDelete}
          onCancel={() => actions.setConfirmDelete(false)}
        />
      )}

      <TranscribeLyricsConfirmDialog
        isOpen={actions.showConfirmTranscribeLyrics}
        onCancel={actions.cancelTranscribeLyrics}
        onConfirm={actions.confirmTranscribeLyrics}
      />

      {confirmRegenerateTcl && (
        <ConfirmDialog
          message="Regenerate time-coded lyrics for this track? The existing timings will be replaced and any edits you made to them will be lost."
          confirmLabel="Regenerate"
          onConfirm={() => {
            setConfirmRegenerateTcl(false);
            void handleGenerateTclClick();
          }}
          onCancel={() => setConfirmRegenerateTcl(false)}
        />
      )}

      {showCreateVoiceDialog && (
        <CreateVoiceFromTrackDialog
          isOpen={showCreateVoiceDialog}
          onClose={() => setShowCreateVoiceDialog(false)}
          track={track}
        />
      )}

      {showCoverDialog && (
        <CoverTrackDialog
          isOpen={showCoverDialog}
          onClose={() => setShowCoverDialog(false)}
          track={track}
        />
      )}

      {showTclDoneDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setShowTclDoneDialog(false)}>
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Time-coded lyrics ready"
            className="relative w-full max-w-[420px]  border border-line bg-surface p-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-ink">Time-coded lyrics are ready</h3>
            <p className="mt-2 text-sm text-ink-muted">
              &ldquo;{track.title || "Untitled"}&rdquo; now has time-coded lyrics. Open it in the Timecoded
              Lyrics Editor?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTclDoneDialog(false)}
                className="h-10 rounded-full bg-white/8 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/14"
              >
                Stay here
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowTclDoneDialog(false);
                  router.push(`/timecoded-editor/${track.id}`);
                }}
                className="h-10 rounded-full bg-white px-4 text-sm font-medium text-black transition-colors hover:bg-accent-strong"
              >
                Open in editor
              </button>
            </div>
          </div>
        </div>
      )}

      <CreatePlaylistDialog
        isOpen={actions.showCreatePlaylistDialog}
        onClose={() => actions.setShowCreatePlaylistDialog(false)}
        onCreate={actions.handleCreatePlaylist}
      />

      <MoveToWorkspaceDialog
        isOpen={actions.workspaceMenuOpen}
        onClose={() => actions.setWorkspaceMenuOpen(false)}
        track={track}
        orderedWorkspaceOptions={orderedWorkspaceOptions}
        workspaceCoverById={workspaceCoverById}
        workspaceDisplayNameById={workspaceDisplayNameById}
        workspaces={workspaces}
        onMoveToWorkspace={actions.handleMoveToWorkspace}
        onCreateWorkspace={actions.handleCreateWorkspace}
        onMergeWorkspaceTrigger={actions.handleMergeWorkspaceTrigger}
      />

      <DuplicatePlaylistDialog
        isOpen={actions.showDuplicatePlaylistDialog}
        onClose={() => {
          actions.setShowDuplicatePlaylistDialog(false);
          actions.setPendingPlaylistAdd(null);
        }}
        playlistName={actions.pendingPlaylistAdd?.name || ""}
        onConfirm={actions.confirmDuplicatePlaylistAdd}
      />

      <AlreadyInPlaylistDialog
        isOpen={actions.showAlreadyInPlaylistDialog}
        onClose={() => actions.setShowAlreadyInPlaylistDialog(false)}
        playlistName={actions.alreadyInPlaylistInfo?.playlistName ?? ""}
        duplicateTitles={(actions.alreadyInPlaylistInfo?.duplicateIds ?? []).map(
          (id) => tracksById?.get(id)?.title || id
        )}
        addedCount={actions.alreadyInPlaylistInfo?.addedCount ?? 0}
        totalCount={
          actions.alreadyInPlaylistInfo
            ? actions.alreadyInPlaylistInfo.duplicateIds.length +
              actions.alreadyInPlaylistInfo.addedCount
            : undefined
        }
        onAddAnyway={actions.confirmAlreadyInPlaylistAdd}
      />

      <PlaylistPickerDialog
        isOpen={actions.showPlaylistPickerDialog}
        onClose={() => actions.setShowPlaylistPickerDialog(false)}
        track={track}
        onAddToPlaylist={actions.handleAddToPlaylistClick}
        onCreatePlaylistClick={() => {
          actions.setShowPlaylistPickerDialog(false);
          actions.setShowCreatePlaylistDialog(true);
        }}
        tracksById={tracksById}
      />

      <ReleasePickerDialog
        isOpen={actions.showReleasePickerDialog}
        onClose={() => actions.setShowReleasePickerDialog(false)}
        track={track}
        onAddToRelease={actions.handleAddToReleaseClick}
      />

      <LinkToArchiveDialog
        isOpen={showLinkToArchiveDialog}
        track={track}
        onClose={() => setShowLinkToArchiveDialog(false)}
      />

      <MergeWorkspaceDialog
        isOpen={actions.showMergeWorkspaceDialog}
        onClose={() => {
          actions.setShowMergeWorkspaceDialog(false);
          actions.setPendingWorkspaceMerge(null);
        }}
        workspaceName={actions.pendingWorkspaceMerge?.name || ""}
        onConfirm={actions.confirmWorkspaceMerge}
      />

      <div
        role="button"
        tabIndex={0}
        className={`group flex flex-wrap items-center gap-3 px-3 py-2.5  transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 ${
          isCurrentlyPlaying
            ? "bg-white/[0.03] border border-line border-l-2 border-l-accent"
            : isDetailSelected
              ? "bg-white/[0.11] border border-line-strong"
              : track.status === "generating" || track.status === "pending"
                ? "bg-accent-strong/5 border border-accent-strong/20"
                : "hover:bg-white/5"
        } ${isCurrentlyPlaying ? `now-playing ${isPlaying ? "is-playing" : "is-paused"}` : ""}`}
        data-now-playing={isCurrentlyPlaying ? "true" : undefined}
        data-playing={isCurrentlyPlaying ? (isPlaying ? "true" : "false") : undefined}
        onClick={(e) => {
          // Shift extends the selection from the anchor row, Ctrl/Cmd adds or
          // removes just this row. A modifier-held click must never open the
          // track detail — otherwise every Shift-click would also navigate.
          const mode = selectionModeFromEvent(e);
          if (mode !== "toggle") {
            e.preventDefault();
            onToggleSelection?.(track.id, mode);
            return;
          }
          onSelect(track);
        }}
        onKeyDown={(e) => {
          // Space is claimed globally by the player hotkey (play/pause). If the
          // row also handled it, it would restart playback in the same keydown
          // and the store would fall out of sync with the audio element.
          if (e.key === "Enter") {
            e.preventDefault();
            if (track.status === "done") onPlay(track);
            else onSelect(track);
          }
        }}
      >
        {/* Selection dot */}
        <button
          onClick={(e) => { e.stopPropagation(); onToggleSelection?.(track.id, selectionModeFromEvent(e)); }}
          onDoubleClick={(e) => e.stopPropagation()}
          className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors"
          title="Select track — hold Shift to select a range, or Ctrl/Cmd to add one track"
        >
          {isSelected ? (
            <div className="w-4 h-4 rounded-full bg-blue-500 flex items-center justify-center">
              <svg className="w-3 h-3 text-ink" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
            </div>
          ) : isCurrentlyPlaying ? (
            <div className="w-4 h-4 rounded-full bg-accent/25 border border-accent/35 flex items-center justify-center animate-[pulse_1.8s_ease-in-out_infinite]">
              <div className="w-1.5 h-1.5 rounded-full bg-accent" />
            </div>
          ) : (
            <div className="w-4 h-4 rounded-full border-2 border-[#db2777]/20 group-hover:border-[#db2777]/40 transition-colors" />
          )}
        </button>

        {/* Play button / artwork — on mobile the cover spans full width above the title */}
        {hideCover ? (
          <CompactPlayButton
            track={track}
            isCurrentlyPlaying={isCurrentlyPlaying}
            isPlaying={isPlaying}
            onPlayClick={() => {
              const now = Date.now();
              if (now - playClickCooldownRef.current < 350) return;
              playClickCooldownRef.current = now;
              if (isCurrentlyPlaying) {
                setIsPlaying(!isPlaying);
              } else {
                onPlay(track);
              }
            }}
          />
        ) : (
          <TrackPlayButton
            track={track}
            isCurrentlyPlaying={isCurrentlyPlaying}
            isPlaying={isPlaying}
            effectiveCoverUrl={effectiveCoverUrl}
            effectiveThumbUrl={effectiveThumbUrl}
            isAnalyzing={advancedDnaRunning}
            className="max-sm:order-first max-sm:h-48 max-sm:w-full max-sm:basis-full"
            onPlayClick={() => {
              const now = Date.now();
              if (now - playClickCooldownRef.current < 350) return;
              playClickCooldownRef.current = now;
              if (isCurrentlyPlaying) {
                setIsPlaying(!isPlaying);
              } else {
                onPlay(track);
              }
            }}
          />
        )}
        {trackNumber != null && (
          <span className="w-6 shrink-0 text-right font-mono text-xs text-ink-dim tabular-nums" aria-hidden="true">
            {trackNumber}
          </span>
        )}

        {/* Track info */}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 w-full">
            {isNewUnplayed && (
              <span
                className="h-2.5 w-2.5 rounded-full bg-yellow-300 shadow-[0_0_0_2px_rgba(253,224,71,0.25),0_0_10px_rgba(253,224,71,0.85)]"
                title="New track"
                aria-label="New unplayed track"
              />
            )}
            {canManage && edit.isEditingTitle ? (
              <div className="flex items-center gap-1 min-w-0 max-w-full" onClick={(e) => e.stopPropagation()}>
                <input
                  ref={edit.titleInputRef}
                  type="text"
                  value={edit.editTitle}
                  onChange={(e) => edit.setEditTitle(e.target.value)}
                  onKeyDown={edit.handleTitleKeyDown}
                  onBlur={edit.discardTitle}
                  aria-label="Edit track title"
                  placeholder="Track title"
                  className="field-sizing-content w-auto min-w-[10ch] max-w-[55vw] sm:max-w-[40ch] text-sm font-medium bg-white/10 border border-accent/40 rounded px-2 py-0.5 focus:outline-none focus:border-accent"
                  maxLength={200}
                  draggable={false}
                  onDragStart={(e) => e.stopPropagation()}
                />
                <button type="button" onMouseDown={(e) => { e.preventDefault(); edit.saveTitle(); }} className="shrink-0 p-0.5 text-green-400 hover:text-green-300 transition-colors" title="Save title (Enter)">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                </button>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); edit.discardTitle(); }} className="shrink-0 p-0.5 text-red-400 hover:text-red-300 transition-colors" title="Discard changes (Esc)">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            ) : (
              <h3
                className={`text-sm font-medium truncate flex-1 min-w-[6rem] ${isCurrentlyPlaying ? "text-accent" : ""} ${canManage ? "cursor-text" : ""}`}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={canManage ? edit.handleTitleDoubleClick : undefined}
                title={canManage ? "Double-click to edit" : undefined}
              >
                {title}
              </h3>
            )}
            <span
              className="shrink-0 font-mono text-[10px] leading-none text-ink-dim"
              title={`Track ID: ${track.id}`}
            >
              #{shortTrackId(track.id)}
            </span>
            {hasAdvancedDna && (
              <span
                className="shrink-0 text-xs leading-none"
                title="Advanced DNA analysis available"
                aria-label="Advanced DNA analysis available"
              >
                🧬
              </span>
            )}
            {hasLyricsAnalysis && (
              <span className="shrink-0 text-xs leading-none" title="Lyrics analysis available" aria-label="Lyrics analysis available">
                📝
              </span>
            )}
            {generatingTcl && (
              <span
                className="inline-flex shrink-0 items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-blue-300/30 bg-blue-400/10 text-blue-200"
                title="Generating time-coded lyrics — this can take a bit longer than usual"
                aria-label="Generating time-coded lyrics"
              >
                <span className="flex items-end gap-0.5 h-3">
                  <span className="w-0.5 bg-blue-300 rounded-full animate-wave-bar" />
                  <span className="w-0.5 bg-blue-300 rounded-full animate-wave-bar animation-delay-150" />
                  <span className="w-0.5 bg-blue-300 rounded-full animate-wave-bar animation-delay-300" />
                </span>
                Generating TCL…
              </span>
            )}
            {archiveLinkKind && (
              <span
                className="shrink-0"
                title={archiveLinkKind === "original" ? "Master Tracks: single source of truth" : "Master Tracks: translation"}
              >
                <svg
                  className={`w-3.5 h-3.5 ${archiveLinkKind === "original" ? "text-amber-400" : "text-sky-400"}`}
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M5 18h14l1.5-9-4.5 3-4-5-4 5-4.5-3L5 18zm-.5 2h15a.5.5 0 010 1h-15a.5.5 0 010-1z" />
                </svg>
              </span>
            )}
            <span className={`${status.label === "Ready" ? "hidden sm:inline-flex" : "inline-flex"} text-[10px] px-1.5 py-0.5 rounded ${status.color} ${statusAnimationClass} shrink-0`}>
              {status.label}
            </span>
            {/* Publish state is an owner-side concept: every track on a public
                page (discover/release/artist) is published by definition, and
                those public payloads carry no releaseStatus — which used to
                render a nonsensical "Unreleased" tag on every row. */}
            {track.status === "done" && !track.publicSource && (
              <span
                className={`hidden sm:inline-flex text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                  localReleaseStatus === "published"
                    ? "border border-green-300/30 bg-green-400/10 text-green-200"
                    : "border border-line-strong bg-white/[0.05] text-ink-dim"
                }`}
              >
                {localReleaseStatus === "published" ? "Released" : "Unreleased"}
              </span>
            )}
            {track.status === "done" && hasTcl && (
              <span className="inline-flex text-[10px] px-1.5 py-0.5 rounded border border-blue-300/30 bg-blue-400/10 text-blue-200 shrink-0 font-medium cursor-help" title="timecodedlyrics">TCL</span>
            )}
            {track.instrumental && (
              <span className="hidden sm:inline-flex text-[10px] px-1.5 py-0.5 rounded border border-violet-300/30 bg-violet-400/10 text-violet-200 shrink-0" title="No vocals">Instrumental</span>
            )}
            {track.isCollaboration && (
              <span className="hidden sm:inline-flex text-[10px] px-1.5 py-0.5 rounded border border-cyan-300/30 bg-cyan-400/10 text-cyan-200 shrink-0" title="Made together with another artist">Collaboration</span>
            )}
            {isUploadedTrack && (
              <span className="hidden sm:inline-flex text-[10px] px-1.5 py-0.5 rounded border border-emerald-300/30 bg-emerald-400/10 text-emerald-200 shrink-0">Uploaded</span>
            )}
            {showSunoMax && (
              <span
                className="hidden sm:inline-flex text-[10px] px-1.5 py-0.5 rounded border border-amber-300/30 bg-amber-400/10 text-amber-200 shrink-0"
                title="Generated with Suno Max mode (APIMart)"
              >
                Suno Max
              </span>
            )}
            {generationVoiceName && (
              <span
                className="hidden sm:inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-fuchsia-300/30 bg-fuchsia-400/10 text-fuchsia-200 truncate max-w-[140px] shrink-0"
                title={t("common.clonedVoiceTitle", { name: generationVoiceName })}
              >
                <svg className="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 3a3 3 0 013 3v6a3 3 0 01-6 0V6a3 3 0 013-3z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v1a7 7 0 01-14 0v-1M12 17v4M8 21h8" />
                </svg>
                {generationVoiceName}
              </span>
            )}
            {assignedWorkspaceName && (
              <span
                className="hidden sm:inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-line bg-white/5 text-ink/65 truncate max-w-[140px] shrink-0"
                title={`Workspace: ${assignedWorkspaceName}`}
              >
                <svg className="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
                </svg>
                {assignedWorkspaceName}
              </span>
            )}
            {track.status === "done" && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setDnaOpen((v) => !v); }}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 transition-colors ${
                  dnaOpen
                    ? "bg-accent/85 text-ink"
                    : "border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20"
                }`}
                title={dnaOpen ? "Hide Track DNA" : "Show Track DNA"}
                aria-label={dnaOpen ? "Hide Track DNA" : "Show Track DNA"}
                aria-expanded={dnaOpen}
              >
                <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                  <path d="M4 4c4 0 4 5 8 5s4-5 8-5" />
                  <path d="M4 15c4 0 4 5 8 5s4-5 8-5" />
                  <path d="M7 7.5 17 13.5" opacity="0.5" />
                  <path d="M17 7.5 7 13.5" opacity="0.5" />
                </svg>
                DNA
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
          </div>

          {/* Artist name row */}
          {canManage && edit.isEditingArtist ? (
            <div className="flex items-center gap-1 mt-0.5 min-w-0" onClick={(e) => e.stopPropagation()}>
              <input
                ref={edit.artistInputRef}
                type="text"
                value={edit.editArtist}
                onChange={(e) => edit.setEditArtist(e.target.value)}
                onKeyDown={edit.handleArtistKeyDown}
                onBlur={edit.discardArtist}
                aria-label="Edit artist name"
                placeholder="Artist name"
                className="field-sizing-content w-auto min-w-[10ch] max-w-[55vw] sm:max-w-[40ch] text-sm bg-white/10 border border-accent/40 rounded px-2 py-0.5 focus:outline-none focus:border-accent text-ink-muted"
                maxLength={255}
                draggable={false}
                onDragStart={(e) => e.stopPropagation()}
              />
              <button type="button" onMouseDown={(e) => { e.preventDefault(); edit.saveArtist(); }} className="shrink-0 p-0.5 text-green-400 hover:text-green-300 transition-colors" title="Save (Enter)">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
              </button>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); edit.discardArtist(); }} className="shrink-0 p-0.5 text-red-400 hover:text-red-300 transition-colors" title="Discard (Esc)">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
          ) : (
            <div
              className={`text-xs text-ink-dim mt-0.5 truncate select-none transition-colors ${artistPageSlug ? "cursor-pointer hover:text-accent" : "cursor-default"}`}
              onDoubleClick={canManage ? (e) => { e.stopPropagation(); edit.setIsEditingArtist(true); } : undefined}
              title={
                !canManage
                  ? artistPageSlug
                    ? "Click to view artist page"
                    : undefined
                  : artistPageSlug
                    ? "Click to view artist page · double-click to edit"
                    : track.artistName || artistAlias
                      ? "Double-click to edit"
                      : "Double-click to add artist name"
              }
            >
              {track.artistName || artistAlias ? (
                <ArtistLink
                  name={track.artistName || artistAlias}
                  className="hover:text-accent transition-colors"
                />
              ) : (
                <span className="italic opacity-50">{canManage ? "no artist — double-click to add" : "no artist"}</span>
              )}
            </div>
          )}

          {/* Mobile Download Buttons Row */}
          {track.status === "done" && (
            <div className="flex sm:hidden items-center gap-2 mt-1.5">
              {/* Two identical labels (e.g. FLAC + FLAC when the upload itself
                  is FLAC and the HD slot holds the provider's original FLAC)
                  read as a glitch — deduplicate: an HD badge in the same
                  format already covers the download, so the primary only
                  shows when it's a different format. */}
              {track.audioUrl && (hdLabel !== mp3Label) && (
                <button
                  onClick={(e) => { e.stopPropagation(); actions.handleDownload(track.audioUrl!); }}
                  disabled={actions.downloading}
                  className="px-2 py-0.5 text-[10px] font-medium rounded bg-white/5 text-ink-dim hover:text-ink-muted active:bg-white/10 transition-all shrink-0"
                  title={`Download ${mp3Label}`}
                >
                  📥 {mp3Label}
                </button>
              )}
              {effectiveS3KeyOgg && effectiveFormat !== "ogg" && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    actions.handleDownload(`/api/tracks/${track.id}/download?format=ogg`, false, "ogg");
                  }}
                  disabled={actions.downloading}
                  className="px-2 py-0.5 text-[10px] font-medium rounded bg-white/5 text-ink-dim hover:text-ink-muted active:bg-white/10 transition-all shrink-0"
                  title="Download OGG"
                >
                  📥 OGG
                </button>
              )}
              {track.s3KeyHd && track.audioUrlHd && (
                <button
                  onClick={(e) => { e.stopPropagation(); actions.handleDownload(track.audioUrlHd!, true); }}
                  disabled={actions.downloading}
                  className="px-2 py-0.5 text-[10px] font-medium rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/25 active:scale-95 transition-all shrink-0"
                  title={`Download ${hdLabel}`}
                >
                  📥 {hdLabel}
                </button>
              )}
            </div>
          )}

          {track.status !== "generating" && track.status !== "pending" && (
            <>
              <p className="hidden sm:block text-xs text-ink-dim truncate mt-0.5">{styleDesc}</p>
              {generationCompletedOn && generationTime && (
                <p className="hidden sm:block text-[10px] text-ink-dim mt-0.5" title="Time from generation start to completion">
                  Generation completed on {generationCompletedOn} in {generationTime}
                </p>
              )}
              <p className="hidden sm:block text-[10px] text-ink-dim mt-0.5 uppercase tracking-[0.12em]">
                {bpm != null && <>{bpm} BPM · </>}
                {playCount} {playCount === 1 ? "play" : "plays"} by you
                {othersPlayCount > 0 && (
                  <> · {othersPlayCount} {othersPlayCount === 1 ? "play" : "plays"} by others</>
                )}
              </p>
            </>
          )}
          {trackPlaylist && (
            <p className="text-[10px] text-ink-dim mt-0.5 truncate">
              <span className="opacity-60">in</span>{" "}
              <button
                className="hover:text-ink-muted transition-colors underline-offset-2 hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedPlaylistId(trackPlaylist.id);
                  router.push("/library");
                }}
              >
                {trackPlaylist.name}
              </button>
            </p>
          )}
          {track.error && (
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <p className="text-sm text-red-400">{track.error}</p>
              {/* A generation the timeout sweep gave up on can still be sitting
                  finished at the provider — offer to fetch it instead of making
                  the user pay for a re-generation. */}
              {canManage && track.status === "failed" && track.jobId && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleRecover();
                  }}
                  disabled={recovering}
                  className="px-2 py-0.5 text-[10px] font-medium rounded border border-line bg-white/5 text-ink-muted hover:text-ink hover:bg-white/10 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {recovering
                    ? "Herstellen…"
                    : recoverResult === "pending"
                      ? "Nog bezig bij de provider"
                      : "Herstel generatie"}
                </button>
              )}
            </div>
          )}
          {tclError && (
            <p className="text-sm text-red-400 mt-0.5">{tclError}</p>
          )}
        </div>

        {/* Time + actions */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Release rows (hideCover) carry no cover, so their only natural
              duration spot is here, ahead of the metadata block — better than
              parking it next to the small play button where it read as part
              of the player. */}
          {hideCover && track.status === "done" && track.duration != null && (
            <span className="font-mono text-[11px] text-ink-dim tabular-nums whitespace-nowrap">
              {formatDuration(track.duration)}
            </span>
          )}
          <div className="mr-1 text-right leading-tight">
            <p className="hidden sm:block text-[11px] text-ink-dim whitespace-nowrap">{createdAt.date}</p>
            <p className="hidden sm:block text-[10px] text-ink-dim whitespace-nowrap">{createdAt.time}</p>
          </div>
          {track.status === "done" && (
            <TrackRating
              rating={actions.currentRating}
              ratingLoading={actions.ratingLoading}
              onRate={actions.handleRating}
            />
          )}
          {track.status === "done" && (
            <>
              {/* Same dedupe as the mobile row above: an HD badge in the same
                  format as the primary covers that download, so the primary
                  badge only shows when it's a different format. */}
              {track.audioUrl && (hdLabel !== mp3Label) && (
                <button
                  onClick={(e) => { e.stopPropagation(); actions.handleDownload(track.audioUrl!); }}
                  disabled={actions.downloading}
                  className="hidden sm:inline-flex px-1.5 py-0.5 text-[10px] rounded bg-white/5 text-ink-dim hover:text-ink-muted hover:bg-white/10 transition-colors"
                  title={`Download ${mp3Label}`}
                >
                  {mp3Label}
                </button>
              )}
              {effectiveS3KeyOgg && effectiveFormat !== "ogg" && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    actions.handleDownload(`/api/tracks/${track.id}/download?format=ogg`, false, "ogg");
                  }}
                  disabled={actions.downloading}
                  className="hidden sm:inline-flex px-1.5 py-0.5 text-[10px] rounded bg-white/5 text-ink-dim hover:text-ink-muted hover:bg-white/10 transition-colors"
                  title="Download OGG"
                >
                  OGG
                </button>
              )}
              {track.s3KeyHd && track.audioUrlHd && (
                <button
                  onClick={(e) => { e.stopPropagation(); actions.handleDownload(track.audioUrlHd!, true); }}
                  disabled={actions.downloading}
                  className="hidden sm:inline-flex px-1.5 py-0.5 text-[10px] rounded bg-white/5 text-ink-dim hover:text-ink-muted hover:bg-white/10 transition-colors"
                  title={`Download ${hdLabel}`}
                >
                  {hdLabel}
                </button>
              )}
            </>
          )}
          {track.status === "done" && canManage && (
            <TrackActionMenu
              track={track}
              playlists={playlists}
              onReusePrompt={onReusePrompt}
              onRegenerateCover={actions.handleRegenerateCover}
              isRegeneratingCover={actions.isRegeneratingCover}
              onRegenerateTitle={actions.handleRegenerateTitle}
              isRegeneratingTitle={actions.isRegeneratingTitle}
              onMoveToWorkspaceClick={() => actions.setWorkspaceMenuOpen(true)}
              onAddToQueue={onAddToQueue}
              onCreatePlaylistClick={() => actions.setShowCreatePlaylistDialog(true)}
              onAddToPlaylistClick={actions.handleAddToPlaylistClick}
              onOpenPlaylistPicker={() => actions.setShowPlaylistPickerDialog(true)}
              onRemoveFromPlaylistClick={actions.handleRemoveFromPlaylistClick}
              onOpenReleasePicker={() => actions.setShowReleasePickerDialog(true)}
              onRemoveFromReleaseClick={actions.handleRemoveFromReleaseClick}
              onEditDetails={() => onEditDetails?.(track)}
              onLinkToArchiveClick={() => setShowLinkToArchiveDialog(true)}
              onArchiveClick={track.status === "done" && !isListenerRole ? handleArchive : undefined}
              // Hiding needs no archive guards and no finished status — it only
              // flips a flag, so it stays available for pending/failed rows too.
              onHideClick={canManage ? actions.handleHide : undefined}
              onAdvancedDnaClick={track.status === "done" ? handleAdvancedDna : undefined}
                            advancedDnaRunning={advancedDnaRunning}
                            onAnalyzeAudioClick={handleReanalyzeAudio}
                            analyzingAudio={reanalyzingAudio}
              onRetryWavClick={
                (track.provider === "poyo" || track.provider === "apimart") && !track.s3KeyHd
                  ? handleRetryWav
                  : undefined
              }
              retryingWav={retryingWav}
              retryWavResult={retryWavResult}
              onUploadWavFile={
                track.status === "done" && !track.s3KeyHd
                  ? actions.handleUploadWavFile
                  : undefined
              }
              uploadingWav={actions.uploadingWav}
              uploadWavResult={actions.uploadWavResult}
              onReplaceAudioFile={
                track.status === "done" ? actions.handleReplaceAudioFile : undefined
              }
              replacingAudio={actions.replacingAudio}
              replaceAudioResult={actions.replaceAudioResult}
              replaceAudioProgress={actions.replaceAudioProgress}
              replaceAudioProcessing={actions.replaceAudioProcessing}
              onConvertMp3Click={
                track.status === "done" && !effectiveS3KeyMp3 && effectiveFormat !== "mp3"
                  ? handleConvertMp3
                  : undefined
              }
              convertingMp3={convertingMp3}
              convertMp3Result={convertMp3Result}
              canExtractStems={track.provider === "apimart" && !!track.jobId}
              onStemsClick={() => setStemsOpen((v) => !v)}
              onMasteringClick={() => setMasteringOpen((v) => !v)}
              onEditSectionClick={() => setEditSectionOpen((v) => !v)}
              isPublished={localReleaseStatus === "published"}
              onTogglePublish={track.status === "done" ? handleTogglePublish : undefined}
              togglingPublish={togglingPublish}
              onTranscribeLyricsClick={
                track.status === "done" && !track.instrumental
                  ? actions.handleTranscribeLyricsClick
                  : undefined
              }
              transcribingLyrics={actions.transcribingLyrics}
              onGenerateTclClick={canGenerateTcl ? handleGenerateTclClick : undefined}
              onOpenTclEditorClick={
                hasTclDocument ? () => router.push(`/timecoded-editor/${track.id}`) : undefined
              }
              onRegenerateTclClick={canRegenerateTcl ? () => setConfirmRegenerateTcl(true) : undefined}
              generatingTcl={generatingTcl}
              onCreateVoiceFromTrack={
                canCreateVoiceFromTrack ? () => setShowCreateVoiceDialog(true) : undefined
              }
              onCoverTrack={canCover ? () => setShowCoverDialog(true) : undefined}
              isListener={isListenerRole}
              onGoToArtist={
                artistPageSlug ? () => router.push(`/artist/${artistPageSlug}`) : undefined
              }
            />
          )}
          {canManage && (
            <button
              onClick={actions.handleDelete}
              disabled={actions.deleting}
              className="p-1.5 rounded hover:bg-red-500/10 text-ink-dim hover:text-red-400 transition-colors [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
              title={actions.deleting ? "Deleting..." : "Delete track"}
            >
              {actions.deleting ? (
                <div className="w-4 h-4 rounded-full border-2 border-red-400/30 border-t-red-400 animate-spin" />
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Animated expand/collapse wrapper using the CSS grid trick.
          grid-template-rows: 0fr → 1fr transitions height smoothly for any
          content size without needing JS measurements. */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
          dnaOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          {dnaMounted && (
            <TrackDnaPanel
              trackId={track.id}
              refreshKey={dnaRefreshKey}
              advancedDnaResult={advancedDnaResult}
              advancedDnaRunning={advancedDnaRunning}
              advancedDnaLoading={advancedDnaLoading}
              advancedDnaError={advancedDnaError}
              onRunAdvancedDna={isListenerRole ? undefined : handleAdvancedDna}
              trackStatus={track.status}
              onReanalyzeAudio={isListenerRole ? undefined : handleReanalyzeAudio}
              reanalyzingAudio={reanalyzingAudio}
            />
          )}
        </div>
      </div>

      {/* Inline Stems panel */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
          stemsOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          {stemsMounted && (
            <div className="mt-1  border border-line bg-canvas p-3 space-y-1.5">
              <div className="flex items-center justify-between mb-1">
                <p className="text-xs font-semibold text-ink-muted uppercase tracking-wider">Stems</p>
                <button type="button" onClick={() => setStemsOpen(false)} className="text-xs text-ink-dim hover:text-ink-muted">Close</button>
              </div>
              {STEM_TYPES.map((stemDef) => {
                // Stem data lives in the right-sidebar store; here we render a standalone extraction UI.
                return (
                  <StemRow key={stemDef.value} stemDef={stemDef} trackId={track.id} />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Inline Mastering panel */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
          masteringOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          {masteringMounted && (
            <div className="mt-1  border border-line bg-canvas p-3 space-y-1.5">
              <div className="flex items-center justify-between mb-1">
                <p className="text-xs font-semibold text-ink-muted uppercase tracking-wider">Mastering</p>
                <button type="button" onClick={() => setMasteringOpen(false)} className="text-xs text-ink-dim hover:text-ink-muted">Close</button>
              </div>
              {MASTER_VARIATIONS.map((variationDef) => (
                <MasterRow key={variationDef.value} variationDef={variationDef} trackId={track.id} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Inline Edit (Section replace) panel */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
          editSectionOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          {editSectionMounted && (
            <div className="mt-1  border border-line bg-canvas p-3">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-ink-muted uppercase tracking-wider">Edit</p>
                <button type="button" onClick={() => setEditSectionOpen(false)} className="text-xs text-ink-dim hover:text-ink-muted">Close</button>
              </div>
              <SectionReplaceEditor track={track} onSubmitted={() => { void mutate("/api/tracks"); }} />
            </div>
          )}
        </div>
      </div>
          </>
        );
}, (prevProps, nextProps) => {
  return (
    prevProps.track.id === nextProps.track.id &&
    prevProps.track.title === nextProps.track.title &&
    prevProps.track.prompt === nextProps.track.prompt &&
    prevProps.track.lyrics === nextProps.track.lyrics &&
    prevProps.track.status === nextProps.track.status &&
    prevProps.track.playCount === nextProps.track.playCount &&
    prevProps.track.othersPlayCount === nextProps.track.othersPlayCount &&
    prevProps.track.coverUrl === nextProps.track.coverUrl &&
    prevProps.track.rating === nextProps.track.rating &&
    prevProps.track.artistName === nextProps.track.artistName &&
    prevProps.track.s3KeyHd === nextProps.track.s3KeyHd &&
    prevProps.track.lyricsTimestamps === nextProps.track.lyricsTimestamps &&
    prevProps.track.hasLyricsTimings === nextProps.track.hasLyricsTimings &&
    prevProps.track.hasLyricsTimestamps === nextProps.track.hasLyricsTimestamps &&
    prevProps.track.instrumental === nextProps.track.instrumental &&
    prevProps.track.isCollaboration === nextProps.track.isCollaboration &&
    prevProps.track.sunoMaxMode === nextProps.track.sunoMaxMode &&
    prevProps.track.voiceId === nextProps.track.voiceId &&
    prevProps.track.voiceName === nextProps.track.voiceName &&
    prevProps.showGenerationMeta === nextProps.showGenerationMeta &&
    prevProps.playlists?.length === nextProps.playlists?.length &&
    prevProps.workspaceById?.size === nextProps.workspaceById?.size &&
    prevProps.relaxed === nextProps.relaxed
  );
});

export default TrackCard;
