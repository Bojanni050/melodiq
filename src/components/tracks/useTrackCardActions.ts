"use client";

import { useEffect, useState } from "react";
import { useSWRConfig } from "swr";
import { usePlaylistStore, useReleaseStore, useWorkspaceStore, useSelectionStore } from "@/lib/store";
import { useShallow } from "zustand/react/shallow";
import type { PlaylistOption, TrackItem } from "./types";
import { showToast } from "@/lib/toast";
import { formatDuration } from "@/lib/track-utils";

interface UseTrackCardActionsOptions {
  track: TrackItem;
  playlists?: PlaylistOption[];
  tracksById?: Map<string, TrackItem>;
  onDelete?: (trackId: string) => void;
  onDeleteTracks?: (trackIds: string[]) => Promise<void> | void;
  onAddToPlaylist?: (trackId: string, playlistId: string, options?: { allowDuplicate?: boolean }) => void;
  onMoveToWorkspace?: (trackId: string, workspaceId: string) => void;
}

export function useTrackCardActions({
  track,
  tracksById,
  onDelete,
  onDeleteTracks,
  onAddToPlaylist,
  onMoveToWorkspace: onMoveToWorkspaceProp,
}: UseTrackCardActionsOptions) {
  const createPlaylist = usePlaylistStore((state) => state.createPlaylist);
  const addTrackToPlaylist = usePlaylistStore((state) => state.addTrackToPlaylist);
  const removeTrackFromPlaylist = usePlaylistStore((state) => state.removeTrackFromPlaylist);
  const addTrackToRelease = useReleaseStore((state) => state.addTrackToRelease);
  const addTracksToRelease = useReleaseStore((state) => state.addTracksToRelease);
  const removeTrackFromRelease = useReleaseStore((state) => state.removeTrackFromRelease);
  const clearSelection = useSelectionStore((state) => state.clearSelection);
  const { createWorkspace, moveTrackToWorkspace } = useWorkspaceStore(
    useShallow((s) => ({
      createWorkspace: s.createWorkspace,
      moveTrackToWorkspace: s.moveTrackToWorkspace,
    }))
  );

  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null);
  const { mutate } = useSWRConfig();
  const [isRegeneratingCover, setIsRegeneratingCover] = useState(false);
  const [isRegeneratingTitle, setIsRegeneratingTitle] = useState(false);
  const [transcribingLyrics, setTranscribingLyrics] = useState(false);
  const [showConfirmTranscribeLyrics, setShowConfirmTranscribeLyrics] = useState(false);
  const [coverOverrideUrl, setCoverOverrideUrl] = useState<string | null>(null);
  const [currentRating, setCurrentRating] = useState<string | null>(track.rating ?? null);
  const [ratingLoading, setRatingLoading] = useState(false);
  const [currentVotedAt, setCurrentVotedAt] = useState<string | null>(track.votedAt ?? null);
  const [voteLoading, setVoteLoading] = useState(false);
  const [showCreatePlaylistDialog, setShowCreatePlaylistDialog] = useState(false);
  const [showPlaylistPickerDialog, setShowPlaylistPickerDialog] = useState(false);
  const [showDuplicatePlaylistDialog, setShowDuplicatePlaylistDialog] = useState(false);
  const [pendingPlaylistAdd, setPendingPlaylistAdd] = useState<{ id: string; name: string } | null>(null);
  const [showAlreadyInPlaylistDialog, setShowAlreadyInPlaylistDialog] = useState(false);
  const [alreadyInPlaylistInfo, setAlreadyInPlaylistInfo] = useState<{
    playlistId: string;
    playlistName: string;
    duplicateIds: string[];
    addedCount: number;
  } | null>(null);
  const [showMergeWorkspaceDialog, setShowMergeWorkspaceDialog] = useState(false);
  const [pendingWorkspaceMerge, setPendingWorkspaceMerge] = useState<{ id: string; name: string } | null>(null);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [showReleasePickerDialog, setShowReleasePickerDialog] = useState(false);
  const [uploadingWav, setUploadingWav] = useState(false);
  const [uploadWavResult, setUploadWavResult] = useState<"success" | "error" | null>(null);
  const [replacingAudio, setReplacingAudio] = useState(false);
  const [replaceAudioResult, setReplaceAudioResult] = useState<"success" | "error" | null>(null);
  // Voortgang van de bytes naar de server (0-100) en een aparte vlag voor de
  // verwerkingsfase daarna (duur, DNA, S3), zodat de UI twee duidelijke fasen
  // kan tonen in plaats van één lange stilte.
  const [replaceAudioProgress, setReplaceAudioProgress] = useState<number | null>(null);
  const [replaceAudioProcessing, setReplaceAudioProcessing] = useState(false);

  useEffect(() => {
    function handleCoverRegenerated(event: Event) {
      const e = event as CustomEvent<{ trackIds?: string[]; ts?: number }>;
      const ids = e.detail?.trackIds;
      if (!Array.isArray(ids) || !ids.includes(track.id)) return;
      const ts = typeof e.detail?.ts === "number" ? e.detail.ts : Date.now();
      setCoverOverrideUrl(`/api/tracks/${track.id}/cover?t=${ts}`);
    }
    window.addEventListener("melodiq:cover-regenerated", handleCoverRegenerated);
    return () => window.removeEventListener("melodiq:cover-regenerated", handleCoverRegenerated);
  }, [track.id]);

  async function executeDelete() {
    setConfirmDelete(false);
    setDeleting(true);
    try {
      const ids = pendingDeleteIds && pendingDeleteIds.length > 0 ? pendingDeleteIds : [track.id];
      if (onDeleteTracks) {
        await onDeleteTracks(ids);
      } else {
        for (const id of ids) {
          const res = await fetch(`/api/tracks/${id}`, { method: "DELETE" });
          if (res.ok) onDelete?.(id);
        }
      }
    } catch {
      // silently fail
    }
    setDeleting(false);
    setPendingDeleteIds(null);
  }

  // Single-track counterpart of the bulk hide in useHideTracks. Deliberately
  // not multi-select aware: hiding the first id and then dropping the rest from
  // the UI would make them vanish without ever being flagged in the database.
  // The selection pill is the one path that handles several tracks, and it
  // awaits every request. onDelete drops the row from the current list, which
  // is exactly what the archive flow does too.
  async function handleHide() {
    const res = await fetch(`/api/tracks/${track.id}/hide`, { method: "POST" });
    if (res.ok) onDelete?.(track.id);
  }

  function handleDelete(e: React.MouseEvent) {
    e.stopPropagation();
    const activeSelection = useSelectionStore.getState().selectedIds;
    if (activeSelection.size > 0 && activeSelection.has(track.id)) {
      setPendingDeleteIds(Array.from(activeSelection));
    } else {
      setPendingDeleteIds([track.id]);
    }
    setConfirmDelete(true);
  }

  async function handleRegenerateCover() {
    if (isRegeneratingCover) return;
    setIsRegeneratingCover(true);
    // Toast instead of the menu label: the menu closes on click (and the card
    // can refetch away), so "Regenerating cover..." in the item is rarely seen.
    showToast({
      tone: "info",
      title: "Cover art wordt gegenereerd…",
      message: "Dit kan tot twee minuten duren.",
    });
    try {
      const res = await fetch(`/api/tracks/${track.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerateCoverArt: true }),
      });
      if (res.status === 202) {
        const { requestedAt } = await res.json().catch(() => ({ requestedAt: Date.now() }));
        // Poll track until updatedAt is after requestedAt (cover replaced), max ~2 min
        const started = Date.now();
        const poll = async () => {
          if (Date.now() - started > 120_000) {
            setIsRegeneratingCover(false);
            showToast({
              tone: "error",
              title: "Cover art niet bijgewerkt",
              message: "De generatie duurde te lang of is mislukt. Check de Logs voor details.",
            });
            return;
          }
          try {
            const r = await fetch(`/api/tracks/${track.id}`);
            if (r.ok) {
              const data = await r.json();
              const updatedAt = data.updatedAt ? new Date(data.updatedAt).getTime() : 0;
              if (data.s3KeyCover && updatedAt >= requestedAt) {
                const ts = Date.now();
                setCoverOverrideUrl(`/api/tracks/${track.id}/cover?t=${ts}`);
                window.dispatchEvent(new CustomEvent("melodiq:cover-regenerated", { detail: { trackIds: [track.id], ts } }));
                setIsRegeneratingCover(false);
                showToast({ tone: "success", title: "Cover art bijgewerkt" });
                return;
              }
            }
          } catch { /* ignore */ }
          setTimeout(poll, 3000);
        };
        setTimeout(poll, 3000);
      } else if (res.ok) {
        setCoverOverrideUrl(`/api/tracks/${track.id}/cover?t=${Date.now()}`);
        setIsRegeneratingCover(false);
        showToast({ tone: "success", title: "Cover art bijgewerkt" });
      } else {
        const body = await res.json().catch(() => null);
        setIsRegeneratingCover(false);
        showToast({
          tone: "error",
          title: "Cover art genereren mislukt",
          message: body?.error ?? `HTTP ${res.status}`,
        });
      }
    } catch (error) {
      setIsRegeneratingCover(false);
      showToast({
        tone: "error",
        title: "Cover art genereren mislukt",
        message: error instanceof Error ? error.message : "Probeer het opnieuw.",
      });
    }
  }

  async function handleRegenerateTitle() {
    if (isRegeneratingTitle) return;
    setIsRegeneratingTitle(true);
    try {
      const res = await fetch(`/api/tracks/${track.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerateTitle: true }),
      });
      if (res.ok) {
        const data = await res.json();
        // Since track data usually comes from SWR or similar, updating might be handled globally 
        // or by a mutate() call in the parent. The new title is returned in data.track.title.
        // The component will re-render if it depends on a global store or SWR cache invalidation.
        window.dispatchEvent(new CustomEvent("melodiq:track-updated", { detail: { trackId: track.id } }));
      }
    } catch (error) {
      console.error("Failed to regenerate title:", error);
    } finally {
      setIsRegeneratingTitle(false);
    }
  }

  // Transcribe lyrics from the rendered audio with the Track DNA LLM model.
  // Existing lyrics are never overwritten without an explicit confirmation
  // (and the server enforces the same rule with a 409).
  function handleTranscribeLyricsClick() {
    if (transcribingLyrics) return;
    if (track.lyrics?.trim()) {
      setShowConfirmTranscribeLyrics(true);
      return;
    }
    void runTranscribeLyrics(false);
  }

  async function runTranscribeLyrics(overwrite: boolean) {
    if (transcribingLyrics) return;
    setTranscribingLyrics(true);
    showToast({
      tone: "info",
      title: "Songtekst transcriberen…",
      message: "De audio wordt door het Track DNA-model gehaald. Dit kan even duren.",
    });
    try {
      const res = await fetch(`/api/tracks/${track.id}/transcribe-lyrics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ overwrite }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 409 && body?.code === "LYRICS_EXIST") {
        // The track gained lyrics since the menu rendered — ask first.
        setShowConfirmTranscribeLyrics(true);
        return;
      }
      if (!res.ok) {
        showToast({
          tone: "error",
          title: "Transcriptie mislukt",
          message: body?.error ?? `HTTP ${res.status}`,
        });
        return;
      }
      showToast({
        tone: "success",
        title: "Songtekst bijgewerkt",
        message: "De lyrics zijn uit de audio getranscribeerd.",
      });
      void mutate(
        (key: unknown) => typeof key === "string" && key.startsWith("/api/tracks"),
        undefined,
        { revalidate: true }
      );
      window.dispatchEvent(new CustomEvent("tracks-changed"));
      window.dispatchEvent(new CustomEvent("melodiq:track-updated", { detail: { trackId: track.id } }));
    } catch (error) {
      showToast({
        tone: "error",
        title: "Transcriptie mislukt",
        message: error instanceof Error ? error.message : "Netwerkfout — probeer het opnieuw.",
      });
    } finally {
      setTranscribingLyrics(false);
    }
  }

  function confirmTranscribeLyrics() {
    setShowConfirmTranscribeLyrics(false);
    void runTranscribeLyrics(true);
  }

  function cancelTranscribeLyrics() {
    setShowConfirmTranscribeLyrics(false);
  }

  async function handleRating(newRating: "up") {
    const rating = currentRating === newRating ? null : newRating;
    setRatingLoading(true);
    try {
      const res = await fetch(`/api/tracks/${track.id}/rating`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating }),
      });
      if (res.ok) {
        setCurrentRating(rating);
      } else {
        const body = await res.json().catch(() => null);
        console.error(`Failed to update rating: HTTP ${res.status}`, body);
      }
    } catch (error) {
      console.error("Failed to update rating:", error);
    } finally {
      setRatingLoading(false);
    }
  }

  async function handleVote() {
    setVoteLoading(true);
    try {
      const res = await fetch(`/api/tracks/${track.id}/vote`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setCurrentVotedAt(data.track?.votedAt ?? null);
      }
    } catch (error) {
      console.error("Failed to update vote:", error);
    } finally {
      setVoteLoading(false);
    }
  }

  function handleDownload(url: string, hd = false, formatOverride?: string) {
    setDownloading(true);
    const a = document.createElement("a");
    a.href = url;
    const fmt = formatOverride ?? (hd ? (track.formatHd ?? track.format ?? "mp3") : (track.format ?? "mp3"));
    a.download = `${(track.title || "track").replace(/\s*\(2\)\s*$/, "")}${hd && !formatOverride ? "_hd" : ""}.${fmt}`;
    a.click();
    setTimeout(() => setDownloading(false), 1000);
  }

  function handleCreatePlaylist(name: string) {
    const playlistId = createPlaylist(name);
    if (playlistId) addTrackToPlaylist(playlistId, track.id);
    setShowCreatePlaylistDialog(false);
  }

  function executeAddToPlaylist(playlistId: string, options?: { allowDuplicate?: boolean }) {
    if (onAddToPlaylist) {
      onAddToPlaylist(track.id, playlistId, options);
    } else {
      addTrackToPlaylist(playlistId, track.id, options);
    }
    clearSelection();
  }

  function confirmDuplicatePlaylistAdd() {
    if (!pendingPlaylistAdd) return;
    executeAddToPlaylist(pendingPlaylistAdd.id, { allowDuplicate: true });
    setPendingPlaylistAdd(null);
    setShowDuplicatePlaylistDialog(false);
  }

  function handleAddToPlaylistClick(playlistId: string, playlistName: string, isDuplicate: boolean) {
    const activeSelection = useSelectionStore.getState().selectedIds;
    const isMultiSelect = activeSelection.size > 1 && activeSelection.has(track.id);

    if (isMultiSelect) {
      const allPlaylists = usePlaylistStore.getState().playlists;
      const playlist = allPlaylists.find((p) => p.id === playlistId);
      const existingIds = new Set(playlist?.trackIds ?? []);
      const selectedIds = Array.from(activeSelection);
      const duplicateIds = selectedIds.filter((id) => existingIds.has(id));
      const newIds = selectedIds.filter((id) => !existingIds.has(id));

      for (const id of newIds) {
        if (onAddToPlaylist) {
          onAddToPlaylist(id, playlistId);
        } else {
          addTrackToPlaylist(playlistId, id);
        }
      }

      if (duplicateIds.length > 0) {
        setAlreadyInPlaylistInfo({ playlistId, playlistName, duplicateIds, addedCount: newIds.length });
        setShowAlreadyInPlaylistDialog(true);
      } else {
        clearSelection();
      }
      return;
    }

    if (isDuplicate) {
      setPendingPlaylistAdd({ id: playlistId, name: playlistName });
      setShowDuplicatePlaylistDialog(true);
      return;
    }
    executeAddToPlaylist(playlistId);
  }

  function confirmAlreadyInPlaylistAdd() {
    if (!alreadyInPlaylistInfo) return;
    for (const id of alreadyInPlaylistInfo.duplicateIds) {
      if (onAddToPlaylist) {
        onAddToPlaylist(id, alreadyInPlaylistInfo.playlistId, { allowDuplicate: true });
      } else {
        addTrackToPlaylist(alreadyInPlaylistInfo.playlistId, id, { allowDuplicate: true });
      }
    }
    setAlreadyInPlaylistInfo(null);
    setShowAlreadyInPlaylistDialog(false);
    clearSelection();
  }

  function handleRemoveFromPlaylistClick(playlistId: string) {
    removeTrackFromPlaylist(playlistId, track.id);
  }

  function handleAddToReleaseClick(
    releaseId: string,
    _releaseName: string,
    isDuplicate: boolean,
    trackIds?: string[]
  ) {
    const activeSelection = useSelectionStore.getState().selectedIds;
    // A real multi-selection (card opened from the shared selection) wins over a
    // lone explicit id; the bulk bar always passes its full list.
    const selectionIds =
      activeSelection.size > 1 && activeSelection.has(track.id)
        ? Array.from(activeSelection)
        : null;
    const explicitIds = trackIds && trackIds.length > 0 ? trackIds : null;
    const ids = explicitIds && (explicitIds.length > 1 || !selectionIds) ? explicitIds : selectionIds;

    if (ids) {
      // Single PATCH for the whole batch — per-track add-track calls race on
      // the server's max(position) lookup and collide on the unique index.
      addTracksToRelease(releaseId, ids);
      clearSelection();
      return;
    }

    // A track already on this release is simply re-confirmed, not duplicated.
    if (isDuplicate) return;
    addTrackToRelease(releaseId, track.id);
    clearSelection();
  }

  function handleRemoveFromReleaseClick(releaseId: string) {
    removeTrackFromRelease(releaseId, track.id);
  }

  function handleMoveToWorkspace(workspaceId: string) {
    if (onMoveToWorkspaceProp) {
      onMoveToWorkspaceProp(track.id, workspaceId);
    } else {
      moveTrackToWorkspace(workspaceId, track.id);
    }
    setWorkspaceMenuOpen(false);
  }

  function confirmWorkspaceMerge() {
    if (!pendingWorkspaceMerge) return;
    if (onMoveToWorkspaceProp) {
      onMoveToWorkspaceProp(track.id, pendingWorkspaceMerge.id);
    } else {
      moveTrackToWorkspace(pendingWorkspaceMerge.id, track.id);
    }
    setPendingWorkspaceMerge(null);
    setShowMergeWorkspaceDialog(false);
    setWorkspaceMenuOpen(false);
  }

  function handleMergeWorkspaceTrigger(existingWorkspace: { id: string; name: string }) {
    setPendingWorkspaceMerge({ id: existingWorkspace.id, name: existingWorkspace.name });
    setShowMergeWorkspaceDialog(true);
  }

  function handleCreateWorkspace(name: string) {
    const workspaceId = createWorkspace(name);
    if (workspaceId) {
      if (onMoveToWorkspaceProp) {
        onMoveToWorkspaceProp(track.id, workspaceId);
      } else {
        moveTrackToWorkspace(workspaceId, track.id);
      }
    }
    setWorkspaceMenuOpen(false);
  }

  /**
   * Voegt handmatig een WAV/FLAC-versie toe aan een track zonder HD-bestand.
   * POST het bestand naar /api/tracks/[id]/upload-hd en triggert daarna een
   * re-fetch, zodat de HD-downloadknop direct verschijnt.
   */
  async function handleUploadWavFile(file: File) {
    if (uploadingWav) return;
    setUploadingWav(true);
    setUploadWavResult(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/tracks/${track.id}/upload-hd`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        console.error(`Failed to upload WAV version: HTTP ${res.status}`, await res.json().catch(() => null));
        setUploadWavResult("error");
      } else {
        setUploadWavResult("success");
        window.dispatchEvent(new CustomEvent("tracks-changed"));
        window.dispatchEvent(new CustomEvent("melodiq:track-updated", { detail: { trackId: track.id } }));
      }
    } catch (error) {
      console.error("Failed to upload WAV version:", error);
      setUploadWavResult("error");
    } finally {
      setUploadingWav(false);
      setTimeout(() => setUploadWavResult(null), 4000);
    }
  }

  /**
   * Vervangt het audiobestand van deze track. POST naar
   * /api/tracks/[id]/replace-audio; de route wist de oude audio en al zijn
   * afgeleiden, dus een re-fetch is daarna verplicht om de player de nieuwe
   * stream-URL (met nieuwe cachetoken) te laten gebruiken.
   *
   * Upload gaat via XMLHttpRequest in plaats van fetch: alleen XHR geeft
   * upload-progress. Tot de laatste byte binnen is tonen we het percentage;
   * daarna ("verwerken") rekent de server aan duur en audio-DNA en schrijft
   * hij het bestand naar S3 — daar is geen percentage voor.
   */
  async function handleReplaceAudioFile(file: File) {
    if (replacingAudio) return;
    setReplacingAudio(true);
    setReplaceAudioResult(null);
    setReplaceAudioProgress(0);
    setReplaceAudioProcessing(false);
    try {
      const result = await new Promise<{ ok: boolean; status: number; body: unknown }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `/api/tracks/${track.id}/replace-audio`);
        xhr.responseType = "json";
        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable || event.total === 0) return;
          setReplaceAudioProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        };
        xhr.upload.onload = () => {
          setReplaceAudioProgress(100);
          setReplaceAudioProcessing(true);
        };
        xhr.onload = () =>
          resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, body: xhr.response });
        xhr.onerror = () => reject(new Error("Upload mislukt door een netwerkfout"));
        xhr.onabort = () => reject(new Error("Upload afgebroken"));
        const formData = new FormData();
        formData.append("file", file);
        xhr.send(formData);
      });
      if (!result.ok) {
        console.error(`Failed to replace audio: HTTP ${result.status}`, result.body);
        setReplaceAudioResult("error");
        const apiError = (result.body as { error?: string } | null)?.error;
        showToast({
          tone: "error",
          title: "Audio vervangen mislukt",
          message: apiError ?? "De nieuwe audioversie is niet opgeslagen. Probeer het opnieuw.",
        });
      } else {
        setReplaceAudioResult("success");
        const body = result.body as { duration?: number | null } | null;
        const duration = formatDuration(body?.duration ?? null);
        showToast({
          tone: "success",
          title: "Audio vervangen",
          message:
            duration === "—"
              ? "De nieuwe audioversie is nu actief."
              : `De nieuwe audioversie is nu actief (${duration}).`,
        });
        window.dispatchEvent(new CustomEvent("tracks-changed"));
        window.dispatchEvent(new CustomEvent("melodiq:track-updated", { detail: { trackId: track.id } }));
      }
    } catch (error) {
      console.error("Failed to replace audio:", error);
      setReplaceAudioResult("error");
      showToast({
        tone: "error",
        title: "Audio vervangen mislukt",
        message: error instanceof Error ? error.message : "Probeer het opnieuw.",
      });
    } finally {
      setReplacingAudio(false);
      setReplaceAudioProgress(null);
      setReplaceAudioProcessing(false);
      setTimeout(() => setReplaceAudioResult(null), 4000);
    }
  }

  return {
    // state
    downloading, deleting, confirmDelete, setConfirmDelete,
    pendingDeleteIds, coverOverrideUrl,
    currentRating, ratingLoading,
    currentVotedAt, voteLoading,
    isRegeneratingCover,
    isRegeneratingTitle,
    transcribingLyrics,
    showConfirmTranscribeLyrics,
    showCreatePlaylistDialog, setShowCreatePlaylistDialog,
    showPlaylistPickerDialog, setShowPlaylistPickerDialog,
    showDuplicatePlaylistDialog, setShowDuplicatePlaylistDialog,
    pendingPlaylistAdd, setPendingPlaylistAdd,
    showAlreadyInPlaylistDialog, setShowAlreadyInPlaylistDialog,
    alreadyInPlaylistInfo,
    showMergeWorkspaceDialog, setShowMergeWorkspaceDialog,
    pendingWorkspaceMerge, setPendingWorkspaceMerge,
    workspaceMenuOpen, setWorkspaceMenuOpen,
    showReleasePickerDialog, setShowReleasePickerDialog,
    uploadingWav, uploadWavResult,
    replacingAudio, replaceAudioResult, replaceAudioProgress, replaceAudioProcessing,
    // handlers
    executeDelete, handleDelete, handleHide,
    handleRegenerateCover,
    handleRegenerateTitle,
    handleTranscribeLyricsClick,
    confirmTranscribeLyrics,
    cancelTranscribeLyrics,
    handleUploadWavFile,
    handleReplaceAudioFile,
    handleRating,
    handleVote,
    handleDownload,
    handleCreatePlaylist,
    confirmDuplicatePlaylistAdd,
    handleAddToPlaylistClick,
    confirmAlreadyInPlaylistAdd,
    handleRemoveFromPlaylistClick,
    handleAddToReleaseClick,
    handleRemoveFromReleaseClick,
    handleMoveToWorkspace,
    confirmWorkspaceMerge,
    handleMergeWorkspaceTrigger,
    handleCreateWorkspace,
  };
}
