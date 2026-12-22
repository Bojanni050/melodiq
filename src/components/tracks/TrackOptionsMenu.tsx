"use client";

import { useEffect, useMemo, useState } from "react";
import { useWorkspaceStore } from "@/lib/store";

import TrackActionMenu from "./TrackActionMenu";
import { useTrackCardActions } from "./useTrackCardActions";
import AlreadyInPlaylistDialog from "./AlreadyInPlaylistDialog";
import CreatePlaylistDialog from "./CreatePlaylistDialog";
import CreateVoiceFromTrackDialog from "./CreateVoiceFromTrackDialog";
import CoverTrackDialog from "./CoverTrackDialog";
import TranscribeLyricsConfirmDialog from "./TranscribeLyricsConfirmDialog";
import { canCloneVoiceFromTrack } from "@/lib/voice-clone-capability";
import { canCoverTrack } from "@/lib/cover-capability";
import DuplicatePlaylistDialog from "./DuplicatePlaylistDialog";
import MergeWorkspaceDialog from "./MergeWorkspaceDialog";
import MoveToWorkspaceDialog from "./MoveToWorkspaceDialog";
import PlaylistPickerDialog from "./PlaylistPickerDialog";
import ReleasePickerDialog from "./ReleasePickerDialog";
import type { ReuseScope, TrackItem } from "./types";

interface TrackOptionsMenuProps {
  track: TrackItem;
  /** Cover shown before the track has one, and used by the picker's thumbnails. */
  tracksById?: Map<string, TrackItem>;
  onAddToQueue?: (track: TrackItem) => void;
  onReusePrompt?: (track: TrackItem, scope: ReuseScope) => void;
  onHideClick?: () => void;
  onArchiveClick?: () => void;
  /** Disables only the Archive entry (e.g. the track is marked do-not-archive). */
  archiveDisabled?: boolean;
  archiveDisabledReason?: string;
  onEditDetails?: () => void;
  onGoToTrackClick?: () => void;
  /**
   * Fired after a menu action changed something the parent displays. Slim
   * Archive owns its own copy of the track list and would otherwise keep showing
   * a stale cover, rating or playlist chip after an action changed it.
   */
  onChanged?: () => void;
  /**
   * Fired right after this track was added to / removed from a playlist, and
   * after it was moved to a workspace, so a parent showing its own copy of
   * the track (Smart Archive) can paint the new playlist/workspace chip
   * immediately instead of waiting for a refetch.
   */
  onPlaylistAdded?: (trackId: string, playlistName: string) => void;
  onPlaylistRemoved?: (trackId: string, playlistName: string) => void;
  onWorkspaceMoved?: (trackId: string, workspaceName: string) => void;
}

/**
 * The library track options menu plus every dialog it opens, in one component.
 *
 * TrackCard already composes all of this, but it does so inline — roughly 60
 * lines of dialog plumbing that any second page wanting the same menu has to
 * copy. Smart Archive is that second page. This wrapper exists so the menu
 * behaves identically there without duplicating the wiring, and so a fix to the
 * shared dialogs lands in both places at once.
 */
export default function TrackOptionsMenu({
  track,
  tracksById,
  onAddToQueue,
  onReusePrompt,
  onHideClick,
  onArchiveClick,
  archiveDisabled,
  archiveDisabledReason,
  onEditDetails,
  onGoToTrackClick,
  onChanged,
  onPlaylistAdded,
  onPlaylistRemoved,
  onWorkspaceMoved,
}: TrackOptionsMenuProps) {
  const actions = useTrackCardActions({ track, tracksById });
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const [showCreateVoiceDialog, setShowCreateVoiceDialog] = useState(false);
  const [showCoverDialog, setShowCoverDialog] = useState(false);

  // Same gate as TrackCard: a finished vocal track with audio on S3, whichever
  // provider generated it.
  const canCreateVoiceFromTrack = canCloneVoiceFromTrack(track);
  // A cover needs the APIMart task that produced the track, not its audio.
  const canCover = canCoverTrack(track);

  // Same derivation as TrackCard, so the workspace dialog lists the same tree.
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
  // Workspace has no cover image, only a folder gradient — the dialog accepts
  // a cover URL map, so pass nulls rather than inventing a field it lacks.
  const workspaceCoverById = useMemo(
    () => new Map<string, string | null>(workspaces.map((w) => [w.id, null])),
    [workspaces]
  );

  // Notify wrappers: run the shared action first, then tell the parent what
  // changed so its copy of the track stays current without a refetch. The
  // duplicate-add path adds nothing yet (that's its confirm dialog's job),
  // so it must not notify here.
  function handleAddToPlaylist(playlistId: string, playlistName: string, isDuplicate: boolean) {
    actions.handleAddToPlaylistClick(playlistId, playlistName, isDuplicate);
    if (!isDuplicate) onPlaylistAdded?.(track.id, playlistName);
  }

  function handleConfirmDuplicatePlaylistAdd() {
    const pending = actions.pendingPlaylistAdd;
    actions.confirmDuplicatePlaylistAdd();
    if (pending) onPlaylistAdded?.(track.id, pending.name);
  }

  function handleConfirmAlreadyInPlaylistAdd() {
    const playlistName = actions.alreadyInPlaylistInfo?.playlistName;
    actions.confirmAlreadyInPlaylistAdd();
    if (playlistName) onPlaylistAdded?.(track.id, playlistName);
  }

  function handleCreatePlaylistAndNotify(name: string) {
    actions.handleCreatePlaylist(name);
    onPlaylistAdded?.(track.id, name.trim());
  }

  function handleRemoveFromPlaylist(playlistId: string, playlistName: string) {
    actions.handleRemoveFromPlaylistClick(playlistId);
    onPlaylistRemoved?.(track.id, playlistName);
  }

  function handleMoveToWorkspaceAndNotify(workspaceId: string) {
    actions.handleMoveToWorkspace(workspaceId);
    const workspaceName = workspaceDisplayNameById.get(workspaceId);
    if (workspaceName) onWorkspaceMoved?.(track.id, workspaceName);
  }

  function handleCreateWorkspaceAndNotify(name: string) {
    actions.handleCreateWorkspace(name);
    onWorkspaceMoved?.(track.id, name.trim());
  }

  function handleConfirmWorkspaceMergeAndNotify() {
    const pending = actions.pendingWorkspaceMerge;
    actions.confirmWorkspaceMerge();
    if (pending) onWorkspaceMoved?.(track.id, pending.name);
  }

  /** Hidden listener: the cover is regenerated on the server and announced with
   *  a window event, so a page showing its own copy of the track has to be told
   *  to re-fetch. The same goes for a track whose lyrics were transcribed or
   *  title regenerated. Renders nothing. */
  function CoverRefreshSignal({ onChange }: { onChange: () => void }) {
    useEffect(() => {
      function handleCover(event: Event) {
        const trackIds = (event as CustomEvent<{ trackIds?: string[] }>).detail?.trackIds;
        if (Array.isArray(trackIds) && trackIds.includes(track.id)) onChange();
      }
      function handleTrackUpdated(event: Event) {
        const trackId = (event as CustomEvent<{ trackId?: string }>).detail?.trackId;
        if (trackId === track.id) onChange();
      }
      window.addEventListener("melodiq:cover-regenerated", handleCover);
      window.addEventListener("melodiq:track-updated", handleTrackUpdated);
      return () => {
        window.removeEventListener("melodiq:cover-regenerated", handleCover);
        window.removeEventListener("melodiq:track-updated", handleTrackUpdated);
      };
    }, [track.id, onChange]);
    return null;
  }

  return (
    <>
      {/* The menu's own handlers cover actions that only affect the dialogs. The
          one that visibly changes this row is the cover, which is written by the
          server and only observed here through the re-fetch. */}
      {onChanged && <CoverRefreshSignal onChange={onChanged} />}

      <CreatePlaylistDialog
        isOpen={actions.showCreatePlaylistDialog}
        onClose={() => actions.setShowCreatePlaylistDialog(false)}
        onCreate={handleCreatePlaylistAndNotify}
      />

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
          onStarted={onChanged}
        />
      )}

      <TranscribeLyricsConfirmDialog
        isOpen={actions.showConfirmTranscribeLyrics}
        onCancel={actions.cancelTranscribeLyrics}
        onConfirm={actions.confirmTranscribeLyrics}
      />

      <MoveToWorkspaceDialog
        isOpen={actions.workspaceMenuOpen}
        onClose={() => actions.setWorkspaceMenuOpen(false)}
        track={track}
        orderedWorkspaceOptions={orderedWorkspaceOptions}
        workspaceCoverById={workspaceCoverById}
        workspaceDisplayNameById={workspaceDisplayNameById}
        workspaces={workspaces}
        onMoveToWorkspace={handleMoveToWorkspaceAndNotify}
        onCreateWorkspace={handleCreateWorkspaceAndNotify}
        onMergeWorkspaceTrigger={actions.handleMergeWorkspaceTrigger}
      />

      <MergeWorkspaceDialog
        isOpen={actions.showMergeWorkspaceDialog}
        onClose={() => {
          actions.setShowMergeWorkspaceDialog(false);
          actions.setPendingWorkspaceMerge(null);
        }}
        workspaceName={actions.pendingWorkspaceMerge?.name || ""}
        onConfirm={handleConfirmWorkspaceMergeAndNotify}
      />

      <DuplicatePlaylistDialog
        isOpen={actions.showDuplicatePlaylistDialog}
        onClose={() => {
          actions.setShowDuplicatePlaylistDialog(false);
          actions.setPendingPlaylistAdd(null);
        }}
        playlistName={actions.pendingPlaylistAdd?.name || ""}
        onConfirm={handleConfirmDuplicatePlaylistAdd}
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
        onAddAnyway={handleConfirmAlreadyInPlaylistAdd}
      />

      <PlaylistPickerDialog
        isOpen={actions.showPlaylistPickerDialog}
        onClose={() => actions.setShowPlaylistPickerDialog(false)}
        track={track}
        onAddToPlaylist={handleAddToPlaylist}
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

      <TrackActionMenu
        track={track}
        onRegenerateCover={actions.handleRegenerateCover}
        isRegeneratingCover={actions.isRegeneratingCover}
        onRegenerateTitle={actions.handleRegenerateTitle}
        isRegeneratingTitle={actions.isRegeneratingTitle}
        onTranscribeLyricsClick={
          track.status === "done" && !track.instrumental
            ? actions.handleTranscribeLyricsClick
            : undefined
        }
        transcribingLyrics={actions.transcribingLyrics}
        onMoveToWorkspaceClick={() => actions.setWorkspaceMenuOpen(true)}
        onAddToQueue={onAddToQueue}
        onReusePrompt={onReusePrompt}
        onCreatePlaylistClick={() => actions.setShowCreatePlaylistDialog(true)}
        onAddToPlaylistClick={handleAddToPlaylist}
        onOpenPlaylistPicker={() => actions.setShowPlaylistPickerDialog(true)}
        onRemoveFromPlaylistClick={handleRemoveFromPlaylist}
        onOpenReleasePicker={() => actions.setShowReleasePickerDialog(true)}
        onRemoveFromReleaseClick={actions.handleRemoveFromReleaseClick}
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
        onHideClick={onHideClick}
        onArchiveClick={onArchiveClick}
        archiveDisabled={archiveDisabled}
        archiveDisabledReason={archiveDisabledReason}
        onEditDetails={onEditDetails}
        onGoToTrackClick={onGoToTrackClick}
        onCreateVoiceFromTrack={
          canCreateVoiceFromTrack ? () => setShowCreateVoiceDialog(true) : undefined
        }
        onCoverTrack={canCover ? () => setShowCoverDialog(true) : undefined}
      />
    </>
  );
}
