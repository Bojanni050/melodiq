"use client";

import { useEffect, useRef, useState } from "react";
import { usePlaylistStore } from "@/lib/store";
import { useSelectionStore } from "@/lib/store";
import { sortPickerItems, type PickerSortOrder } from "@/lib/picker-sort";
import PickerSortControl from "./PickerSortControl";
import type { TrackItem } from "./types";

interface PlaylistPickerDialogProps {
  isOpen: boolean;
  onClose: () => void;
  track: TrackItem;
  onAddToPlaylist: (playlistId: string, playlistName: string, isDuplicate: boolean) => void;
  onCreatePlaylistClick: () => void;
  tracksById?: Map<string, TrackItem>;
  /**
   * Explicit batch target. Pages with their own selection state (Smart Archive)
   * have nothing in useSelectionStore, so they pass the ids to add here. When
   * omitted the dialog keeps using the global track selection.
   */
  selectedTrackIds?: string[];
}

export default function PlaylistPickerDialog({
  isOpen,
  onClose,
  track,
  onAddToPlaylist,
  onCreatePlaylistClick,
  tracksById,
  selectedTrackIds,
}: PlaylistPickerDialogProps) {
  const allPlaylists = usePlaylistStore((state) => state.playlists);
  // System playlists (e.g. Master Tracks) are auto-managed — tracks can't be
  // manually added, so they're never offered as a target here.
  const selectablePlaylists = allPlaylists.filter((p) => !p.isSystem);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<PickerSortOrder>("az");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Fresh search every time the picker opens; focus it so typing filters
  // the list right away.
  useEffect(() => {
    if (isOpen) {
      setSearchQuery("");
      searchInputRef.current?.focus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchingPlaylists = normalizedQuery
    ? selectablePlaylists.filter((p) => p.name.toLowerCase().includes(normalizedQuery))
    : selectablePlaylists;
  const visiblePlaylists = sortPickerItems(matchingPlaylists, sortOrder, {
    name: (p) => p.name,
    createdAt: (p) => p.createdAt,
  });

  function handleSearchKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      if (searchQuery) {
        setSearchQuery("");
      } else {
        onClose();
      }
    }
  }

  const activeSelection =
    selectedTrackIds && selectedTrackIds.length > 0
      ? new Set(selectedTrackIds)
      : useSelectionStore.getState().selectedIds;
  const isMultiSelect = activeSelection.size > 1 && activeSelection.has(track.id);

  function getPlaylistCoverUrl(trackIds: string[]): string | null {
    if (!tracksById) return null;
    for (const id of trackIds) {
      const cover = tracksById.get(id)?.coverUrl;
      if (cover) return cover;
    }
    return null;
  }

  function alreadyInPlaylist(playlistId: string) {
    const playlist = allPlaylists.find((p) => p.id === playlistId);
    if (!playlist) return false;
    if (isMultiSelect) {
      return Array.from(activeSelection).every((id) => playlist.trackIds.includes(id));
    }
    return playlist.trackIds.includes(track.id);
  }

  function partiallyInPlaylist(playlistId: string) {
    if (!isMultiSelect) return false;
    const playlist = allPlaylists.find((p) => p.id === playlistId);
    if (!playlist) return false;
    return Array.from(activeSelection).some((id) => playlist.trackIds.includes(id));
  }

  function togglePlaylist(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleConfirm() {
    for (const id of selected) {
      const playlist = allPlaylists.find((p) => p.id === id);
      if (!playlist) continue;
      const isDuplicate = alreadyInPlaylist(id) || partiallyInPlaylist(id);
      onAddToPlaylist(id, playlist.name, isDuplicate);
    }
    setSelected(new Set());
    onClose();
  }

  function handleCreatePlaylist() {
    setSelected(new Set());
    onClose();
    onCreatePlaylistClick();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-[520px] rounded-[28px] border border-line bg-surface shadow-[0_24px_80px_rgba(0,0,0,0.55)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <h3 className="text-xl leading-none font-medium text-ink">
            {isMultiSelect ? `Add ${activeSelection.size} tracks to Playlist` : "Add to Playlist"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="h-11 w-11 rounded-full bg-white/5 text-ink-muted transition-colors hover:bg-white/10 hover:text-ink"
            aria-label="Close add to playlist menu"
          >
            <svg className="mx-auto h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Search */}
        <div className="relative px-5 pb-3">
          <svg
            className="pointer-events-none absolute left-8 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden
          >
            <circle cx="11" cy="11" r="7" strokeWidth={2} />
            <path strokeLinecap="round" strokeWidth={2} d="M20 20l-3.5-3.5" />
          </svg>
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search playlists…"
            aria-label="Search playlists"
            className="h-11 w-full border border-line/70 bg-transparent pl-10 pr-9 text-sm font-medium text-ink placeholder:text-ink-dim focus:outline-none focus:border-line"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-6 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-ink-dim hover:bg-white/10 hover:text-ink"
              aria-label="Clear playlist search"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
          <div className="mt-2 flex justify-end">
            <PickerSortControl value={sortOrder} onChange={setSortOrder} />
          </div>
        </div>

        {/* Playlist list */}
        <div className="max-h-[380px] overflow-y-auto px-3 pb-2">
          <div className="space-y-1">
            {selectablePlaylists.length === 0 ? (
              <p className="text-sm text-ink-dim italic px-3 py-6 text-center">No playlists yet</p>
            ) : visiblePlaylists.length === 0 ? (
              <p className="text-sm text-ink-dim italic px-3 py-6 text-center">
                No playlists matching “{searchQuery.trim()}”
              </p>
            ) : (
              visiblePlaylists.map((playlist) => {
                const fully = alreadyInPlaylist(playlist.id);
                const partial = !fully && partiallyInPlaylist(playlist.id);
                const isChecked = selected.has(playlist.id);

                const coverUrl = getPlaylistCoverUrl(playlist.trackIds);
                return (
                  <button
                    key={playlist.id}
                    type="button"
                    onClick={() => togglePlaylist(playlist.id)}
                    className="flex w-full items-center gap-3  px-3 py-2.5 text-left text-ink/85 transition-colors hover:bg-white/10 group"
                  >
                    {/* Thumbnail */}
                    <div className="h-11 w-11 shrink-0 overflow-hidden  bg-white/8 flex items-center justify-center">
                      {coverUrl ? (
                        <img src={coverUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      ) : (
                        <svg className="w-5 h-5 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                        </svg>
                      )}
                    </div>

                    {/* Name + track count */}
                    <span className="min-w-0 flex-1 truncate leading-tight font-medium text-base">{playlist.name}</span>
                    <span className="shrink-0 text-xs text-ink-muted">{playlist.trackIds.length} tracks</span>

                    {/* Already-in / partial indicator */}
                    {fully && (
                      <svg className="shrink-0 w-4 h-4 text-accent/80" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                    {partial && (
                      <svg className="shrink-0 w-4 h-4 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-label="Some tracks already in playlist">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
                      </svg>
                    )}

                    {/* Checkbox */}
                    <span
                      className={`flex-shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
                        isChecked
                          ? "bg-accent border-accent"
                          : "border-line/20 group-hover:border-line/40"
                      }`}
                    >
                      {isChecked && (
                        <svg className="w-3 h-3 text-ink" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Footer: create input + actions */}
        <div className="border-t border-line px-5 pb-4 pt-3 space-y-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleCreatePlaylist}
              className="h-12 flex-1 flex items-center gap-2.5  border border-line/70 px-3 text-sm font-medium text-ink-dim hover:border-line hover:text-ink transition-colors"
            >
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Create new playlist
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-12  bg-white/8 px-5 text-sm font-medium text-ink-muted transition-colors hover:bg-white/14 hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={selected.size === 0}
              className="h-12  bg-accent/80 px-5 text-sm font-medium text-ink transition-colors hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {selected.size > 0
                ? `Add ${isMultiSelect ? activeSelection.size : 1} track${(isMultiSelect ? activeSelection.size : 1) !== 1 ? "s" : ""}`
                : "Add"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
