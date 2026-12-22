"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { usePlaylistStore, useReleaseStore, useStudioStore } from "@/lib/store";
import CoverManager from "./CoverManager";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { REUSE_SCOPE_LABEL, type ReuseScope } from "@/lib/reuse-prompt";
import type { PlaylistOption, TrackItem } from "./types";

interface TrackActionMenuProps {
  track: TrackItem;
  playlists?: PlaylistOption[];
  onReusePrompt?: (track: TrackItem, scope: ReuseScope) => void;
  /**
   * Which fields the reuse should carry over. Omitted means the default, both.
   * Absent as a prop (vs. present without a handler) is not a valid state: the
   * entry is hidden unless there is something to call.
   */
  reuseScope?: ReuseScope;
  onRegenerateCover: () => void;
  isRegeneratingCover: boolean;
  onRegenerateTitle?: () => void;
  isRegeneratingTitle?: boolean;
  onMoveToWorkspaceClick: () => void;
  onAddToQueue?: (track: TrackItem) => void;
  onCreatePlaylistClick: () => void;
  onAddToPlaylistClick: (playlistId: string, playlistName: string, isDuplicate: boolean) => void;
  onRemoveFromPlaylistClick: (playlistId: string, playlistName: string) => void;
  onOpenPlaylistPicker: () => void;
  onOpenReleasePicker?: () => void;
  onRemoveFromReleaseClick?: (releaseId: string, releaseTitle: string) => void;
  onEditDetails?: () => void;
  onGoToTrackClick?: () => void;
  onArchiveClick?: () => void;
  onHideClick?: () => void;
  archiveDisabled?: boolean;
  archiveDisabledReason?: string;
  onLinkToArchiveClick?: () => void;
  onAdvancedDnaClick?: () => void;
  advancedDnaRunning?: boolean;
  onAnalyzeAudioClick?: () => void;
  analyzingAudio?: boolean;
  onRetryWavClick?: () => void;
  retryingWav?: boolean;
  retryWavResult?: "success" | "error" | null;
  /** Handmatig een WAV/FLAC-bestand toevoegen als HD-versie (alleen zonder s3KeyHd) */
  onUploadWavFile?: (file: File) => void;
  uploadingWav?: boolean;
  uploadWavResult?: "success" | "error" | null;
  /** Vervangt het audiobestand van deze track (fout/hik in de oorspronkelijke upload) */
  onReplaceAudioFile?: (file: File) => void;
  replacingAudio?: boolean;
  replaceAudioResult?: "success" | "error" | null;
  /** Percentage bytes dat naar de server is gestuurd (0-100); null buiten een upload */
  replaceAudioProgress?: number | null;
  /** True zodra alle bytes binnen zijn en de server het bestand nog verwerkt */
  replaceAudioProcessing?: boolean;
  onConvertMp3Click?: () => void;
  convertingMp3?: boolean;
  convertMp3Result?: "success" | "error" | null;
  /** Stem / Mastering / Section-edit — only shown when canExtractStems is true */
  canExtractStems?: boolean;
  onStemsClick?: () => void;
  onMasteringClick?: () => void;
  onEditSectionClick?: () => void;
  isPublished?: boolean;
  onTogglePublish?: () => void;
  togglingPublish?: boolean;
  onGenerateTclClick?: () => void;
  onOpenTclEditorClick?: () => void;
  onRegenerateTclClick?: () => void;
  generatingTcl?: boolean;
  /** Transcribes lyrics from the track audio (Track DNA audio model); asks
   *  for confirmation first when lyrics already exist. */
  onTranscribeLyricsClick?: () => void;
  transcribingLyrics?: boolean;
  /** Clones the voice out of this track via APIMart; absent when the track has
   *  no vocals or no finished audio. */
  onCreateVoiceFromTrack?: () => void;
  /** Re-sings this track in another style through APIMart's cover endpoint;
   *  absent unless APIMart generated the track (it needs the source task id). */
  onCoverTrack?: () => void;
  /** Listeners get a stripped-down menu: only queue/playlist/artist actions. */
  isListener?: boolean;
  onGoToArtist?: () => void;
}

/**
 * A collapsible submenu row. Closed by default so the owner menu — which now
 * carries well over a dozen actions — stays scannable; the chevron rotates
 * open like the Reuse Prompt / Go To Release submenus already did.
 */
function MenuSection({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        aria-expanded={open}
        className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 flex items-center justify-between gap-2"
      >
        <span>{label}</span>
        <span className={`text-ink-dim transition-transform ${open ? "rotate-90" : ""}`}>›</span>
      </button>
      {open && (
        <div className="my-1 space-y-0.5 border-l border-line pl-2.5 py-0.5">
          {children}
        </div>
      )}
    </>
  );
}

export default function TrackActionMenu({
  track,
  onReusePrompt,
  onRegenerateCover,
  isRegeneratingCover,
  onRegenerateTitle,
  isRegeneratingTitle,
  onMoveToWorkspaceClick,
  onAddToQueue,
  onRemoveFromPlaylistClick,
  onOpenPlaylistPicker,
  onOpenReleasePicker,
  onRemoveFromReleaseClick,
  onEditDetails,
  onGoToTrackClick,
  onArchiveClick,
  onHideClick,
  archiveDisabled,
  archiveDisabledReason,
  onLinkToArchiveClick,
  onAdvancedDnaClick,
  advancedDnaRunning,
  onAnalyzeAudioClick,
  analyzingAudio,
  onRetryWavClick,
  retryingWav,
  retryWavResult,
  onUploadWavFile,
  uploadingWav,
  uploadWavResult,
  onReplaceAudioFile,
  replacingAudio,
  replaceAudioResult,
  replaceAudioProgress,
  replaceAudioProcessing,
  onConvertMp3Click,
  convertingMp3,
  convertMp3Result,
  canExtractStems,
  onStemsClick,
  onMasteringClick,
  onEditSectionClick,
  isPublished,
  onTogglePublish,
  togglingPublish,
  onGenerateTclClick,
  onCreateVoiceFromTrack,
  onCoverTrack,
  onOpenTclEditorClick,
  onRegenerateTclClick,
  generatingTcl,
  onTranscribeLyricsClick,
  transcribingLyrics,
  isListener,
  onGoToArtist,
}: TrackActionMenuProps) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  // Only one submenu open at a time keeps the menu compact and predictable.
  const [openSection, setOpenSection] = useState<string | null>(null);
  const toggleSection = (key: string) =>
    setOpenSection((prev) => (prev === key ? null : key));
  const [showCoverManager, setShowCoverManager] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const wavFileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceAudioInputRef = useRef<HTMLInputElement | null>(null);
  // Het gekozen bestand wacht hier tot de gebruiker de vervanging bevestigt.
  const [pendingReplaceFile, setPendingReplaceFile] = useState<File | null>(null);  const allPlaylists = usePlaylistStore((state) => state.playlists);
  // System playlists (e.g. Master Tracks) are auto-managed — tracks can't be
  // manually removed from them, so they never show up in this list.
  const playlistsContainingTrack = allPlaylists.filter((playlist) => !playlist.isSystem && playlist.trackIds.includes(track.id));
  const allReleases = useReleaseStore((state) => state.releases);
  const releasesContainingTrack = allReleases.filter((release) => release.tracks.some((t) => t.trackId === track.id));

  useEffect(() => {
    if (!menuOpen) return;

    function handleClickOutside(event: MouseEvent) {
      // De bevestigingsdialoog staat in een portal buiten menuRef; zolang die
      // open is blijft het menu staan, anders verdwijnt de uploadvoortgang.
      if (pendingReplaceFile) return;
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen, pendingReplaceFile]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={(e) => {
          e.stopPropagation();
          setMenuOpen((open) => {
            if (open) setOpenSection(null);
            return !open;
          });
        }}
        className="p-1.5 rounded hover:bg-white/10 text-ink-dim hover:text-ink-muted transition-colors"
        title="Track actions"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6h.01M12 12h.01M12 18h.01" />
        </svg>
      </button>

      {menuOpen && (
        <div className="absolute right-0 top-8 z-20 min-w-48  border border-line bg-surface shadow-xl p-1.5">
          {isListener ? (
            <>
              {onGoToArtist && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onGoToArtist();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
                >
                  Go to Artist
                </button>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onAddToQueue?.(track);
                  setMenuOpen(false);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
              >
                Add to queue
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onOpenPlaylistPicker();
                }}
                className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 flex items-center justify-between gap-2"
              >
                <span>Add to playlist</span>
                <span className="text-ink-dim">›</span>
              </button>
            </>
          ) : (
          <>
          {onGoToTrackClick && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                onGoToTrackClick();
              }}
              className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
            >
              Ga naar track
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
              onEditDetails?.();
            }}
            className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
          >
            Edit Track Details
          </button>
          {onTogglePublish && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                onTogglePublish();
              }}
              disabled={togglingPublish}
              className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {togglingPublish
                ? isPublished
                  ? "Unpublishing..."
                  : "Publishing..."
                : isPublished
                  ? "Unpublish"
                  : "Publish"}
            </button>
          )}
          <div className="my-1 h-px bg-white/10" />
          {onReusePrompt && (
            <MenuSection
              label="Reuse Prompt"
              open={openSection === "reuse"}
              onToggle={() => toggleSection("reuse")}
            >
              {(Object.keys(REUSE_SCOPE_LABEL) as ReuseScope[]).map((scope) => (
                <button
                  key={scope}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onReusePrompt(track, scope);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
                >
                  {REUSE_SCOPE_LABEL[scope]}
                </button>
              ))}
            </MenuSection>
          )}
          <MenuSection
            label="Cover & titel"
            open={openSection === "cover"}
            onToggle={() => toggleSection("cover")}
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRegenerateCover();
                setMenuOpen(false);
              }}
              disabled={isRegeneratingCover}
              className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isRegeneratingCover ? "Regenerating cover..." : "Regenerate Cover Art"}
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                setShowCoverManager(true);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
            >
              Manage Covers
            </button>
            {onRegenerateTitle && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRegenerateTitle();
                  setMenuOpen(false);
                }}
                disabled={isRegeneratingTitle}
                className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isRegeneratingTitle ? "Regenerating title..." : "Regenerate Title"}
              </button>
            )}
          </MenuSection>
          {onLinkToArchiveClick && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                onLinkToArchiveClick();
              }}
              className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
            >
              Link to Master Tracks
            </button>
          )}
          {(onAdvancedDnaClick || onAnalyzeAudioClick) && (
            <MenuSection
              label="Track DNA"
              open={openSection === "dna"}
              onToggle={() => toggleSection("dna")}
            >
              {onAnalyzeAudioClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onAnalyzeAudioClick();
                    setMenuOpen(false);
                  }}
                  disabled={analyzingAudio}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {analyzingAudio ? "Analyzing audio..." : "Analyze Audio (Tempo/Key)"}
                </button>
              )}
              {onAdvancedDnaClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onAdvancedDnaClick();
                    setMenuOpen(false);
                  }}
                  disabled={advancedDnaRunning}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {advancedDnaRunning ? "Running advanced analysis..." : "Advanced Track DNA"}
                </button>
              )}
            </MenuSection>
          )}
          {(onGenerateTclClick || onOpenTclEditorClick || onRegenerateTclClick || onTranscribeLyricsClick) && (
            <MenuSection
              label="Lyrics"
              open={openSection === "lyrics"}
              onToggle={() => toggleSection("lyrics")}
            >
              {onTranscribeLyricsClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onTranscribeLyricsClick();
                    setMenuOpen(false);
                  }}
                  disabled={transcribingLyrics}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {transcribingLyrics ? "Transcribing Lyrics..." : "Transcribe Lyrics from Audio"}
                </button>
              )}
              {onOpenTclEditorClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenTclEditorClick();
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
                >
                  Open in Time-Coded Lyrics Editor
                </button>
              )}
              {onGenerateTclClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onGenerateTclClick();
                    setMenuOpen(false);
                  }}
                  disabled={generatingTcl}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {generatingTcl ? "Generating Time-Coded Lyrics..." : "Generate Time-Coded Lyrics"}
                </button>
              )}
              {onRegenerateTclClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onRegenerateTclClick();
                    setMenuOpen(false);
                  }}
                  disabled={generatingTcl}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-amber-300/90 hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {generatingTcl ? "Regenerating Time-Coded Lyrics..." : "Regenerate Time-Coded Lyrics"}
                </button>
              )}
            </MenuSection>
          )}
          {onCreateVoiceFromTrack && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onCreateVoiceFromTrack();
                setMenuOpen(false);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
            >
              Create Voice from This Track
            </button>
          )}
          {onCoverTrack && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onCoverTrack();
                setMenuOpen(false);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
            >
              Cover This Track in Another Style
            </button>
          )}
          {canExtractStems && (onStemsClick || onMasteringClick || onEditSectionClick) && (
            <MenuSection
              label="Production"
              open={openSection === "production"}
              onToggle={() => toggleSection("production")}
            >
              {onStemsClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onStemsClick();
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
                >
                  Stems
                </button>
              )}
              {onMasteringClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onMasteringClick();
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
                >
                  Mastering
                </button>
              )}
              {onEditSectionClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditSectionClick();
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
                >
                  Edit
                </button>
              )}
            </MenuSection>
          )}
          {(onRetryWavClick || (onUploadWavFile && !track.s3KeyHd) || onConvertMp3Click || onReplaceAudioFile) && (
            <MenuSection
              label="Audio format"
              open={openSection === "format"}
              onToggle={() => toggleSection("format")}
            >
              {onRetryWavClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    // Deliberately doesn't close the menu — the request is async and the
                    // loading/result text below would never be seen otherwise.
                    onRetryWavClick();
                  }}
                  disabled={retryingWav}
                  className={`w-full text-left px-2.5 py-1.5 rounded text-sm hover:bg-white/5 disabled:cursor-not-allowed ${
                    retryWavResult === "error" ? "text-red-300" : retryWavResult === "success" ? "text-emerald-300" : "text-ink-muted"
                  } disabled:opacity-50`}
                >
                  {retryingWav
                    ? "Converting to WAV..."
                    : retryWavResult === "success"
                      ? "WAV conversie aangevraagd ✓"
                      : retryWavResult === "error"
                        ? "Mislukt — probeer opnieuw"
                        : "Convert to WAV"}
                </button>
              )}
              {onUploadWavFile && !track.s3KeyHd && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      wavFileInputRef.current?.click();
                    }}
                    disabled={uploadingWav}
                    className={`w-full text-left px-2.5 py-1.5 rounded text-sm hover:bg-white/5 disabled:cursor-not-allowed ${
                      uploadWavResult === "error" ? "text-red-300" : uploadWavResult === "success" ? "text-emerald-300" : "text-ink-muted"
                    } disabled:opacity-50`}
                  >
                    {uploadingWav
                      ? "WAV uploaden..."
                      : uploadWavResult === "success"
                        ? "WAV versie toegevoegd ✓"
                        : uploadWavResult === "error"
                          ? "Mislukt — probeer opnieuw"
                          : "WAV versie toevoegen"}
                  </button>
                  <input
                    ref={wavFileInputRef}
                    type="file"
                    accept=".wav,.flac,audio/wav,audio/flac"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) onUploadWavFile(file);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                </>
              )}
              {onConvertMp3Click && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onConvertMp3Click();
                  }}
                  disabled={convertingMp3}
                  className={`w-full text-left px-2.5 py-1.5 rounded text-sm hover:bg-white/5 disabled:cursor-not-allowed ${
                    convertMp3Result === "error" ? "text-red-300" : convertMp3Result === "success" ? "text-emerald-300" : "text-ink-muted"
                  } disabled:opacity-50`}
                >
                  {convertingMp3
                    ? "Converteren naar MP3 320k..."
                    : convertMp3Result === "success"
                      ? "MP3-conversie voltooid ✓"
                      : convertMp3Result === "error"
                        ? "Mislukt — probeer opnieuw"
                        : "Converteer naar MP3 320k"}
                </button>
              )}
              {onReplaceAudioFile && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      // Menu blijft open: het uploaden en de uitslag horen
                      // zichtbaar te blijven, net als bij de WAV-upload.
                      replaceAudioInputRef.current?.click();
                    }}
                    disabled={replacingAudio}
                    className={`w-full text-left px-2.5 py-1.5 mt-0.5 rounded text-sm hover:bg-white/5 disabled:cursor-not-allowed ${
                      replaceAudioResult === "error" ? "text-red-300" : replaceAudioResult === "success" ? "text-emerald-300" : "text-ink-muted"
                    } disabled:opacity-50`}
                  >
                    {replacingAudio
                      ? replaceAudioProcessing
                        ? "Audio wordt verwerkt..."
                        : replaceAudioProgress !== null
                          ? `Audio vervangen... ${replaceAudioProgress}%`
                          : "Audio vervangen..."
                      : replaceAudioResult === "success"
                        ? "Audio vervangen ✓"
                        : replaceAudioResult === "error"
                          ? "Mislukt — probeer opnieuw"
                          : "Audio vervangen"}
                  </button>
                  {replacingAudio && (
                    <div className="mx-2.5 mt-1 mb-1">
                      <div
                        className="h-1 w-full overflow-hidden bg-white/10"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={replaceAudioProcessing ? undefined : (replaceAudioProgress ?? 0)}
                        aria-label="Voortgang audio vervangen"
                      >
                        {replaceAudioProcessing ? (
                          // Bytes zijn binnen; de server rekent nog (duur, DNA,
                          // S3). Geen percentage mogelijk, dus een pulserende balk.
                          <div className="h-full w-full animate-pulse bg-accent/70" />
                        ) : (
                          <div
                            className="h-full bg-accent transition-[width] duration-200"
                            style={{ width: `${replaceAudioProgress ?? 0}%` }}
                          />
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-ink-dim">
                        {replaceAudioProcessing
                          ? "Bestand is binnen — audio wordt verwerkt."
                          : "Nieuwe audio wordt geüpload."}
                      </p>
                    </div>
                  )}
                  <input
                    ref={replaceAudioInputRef}
                    type="file"
                    accept=".mp3,.wav,.flac,.ogg,audio/mpeg,audio/wav,audio/x-wav,audio/flac,audio/ogg"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      // Onomkeerbaar: de oude audio en al zijn afgeleiden gaan
                      // weg. Bevestig eerst in een dialoog in app-stijl.
                      setPendingReplaceFile(file);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                </>
              )}
            </MenuSection>
          )}
                    <button
            onClick={(e) => {
              e.stopPropagation();
              onMoveToWorkspaceClick();
              setMenuOpen(false);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 flex items-center justify-between gap-2"
          >
            <span>Move To Workspace</span>
            <span className="text-ink-dim">›</span>
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onAddToQueue?.(track);
              setMenuOpen(false);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
          >
            Add to queue
          </button>
          <div className="my-1 h-px bg-white/10" />
          {track?.status === "done" && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                // Direct store write (not sessionStorage): this also works when
                // already on /studio, where no remount would consume a payload.
                useStudioStore.getState().addInspirationTrack({
                  id: track.id,
                  title: track.title ?? null,
                  coverUrl: track.coverUrl ?? null,
                });
                router.push("/studio");
              }}
              className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
            >
              Use As Inspiration
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
              onOpenPlaylistPicker();
            }}
            className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 flex items-center justify-between gap-2"
          >
            <span>Add to playlist</span>
            <span className="text-ink-dim">›</span>
          </button>

          {playlistsContainingTrack.length > 0 && (
            <MenuSection
              label="Remove from playlist"
              open={openSection === "remove-playlist"}
              onToggle={() => toggleSection("remove-playlist")}
            >
              {playlistsContainingTrack.map((playlist) => (
                <button
                  key={`remove-${playlist.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onRemoveFromPlaylistClick(playlist.id, playlist.name);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-red-300/85 hover:bg-red-500/10 hover:text-red-200"
                >
                  {playlist.name}
                </button>
              ))}
            </MenuSection>
          )}

          {onOpenReleasePicker && (
            <>
              <div className="my-1 h-px bg-white/10" />
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onOpenReleasePicker();
                }}
                className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5 flex items-center justify-between gap-2"
              >
                <span>Add to release</span>
                <span className="text-ink-dim">›</span>
              </button>

              {releasesContainingTrack.length === 1 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    router.push(`/releases/${releasesContainingTrack[0].id}`);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-sm text-ink-muted hover:bg-white/5"
                >
                  Go To Release
                </button>
              )}
              {releasesContainingTrack.length > 1 && (
                <MenuSection
                  label="Go To Release"
                  open={openSection === "goto-release"}
                  onToggle={() => toggleSection("goto-release")}
                >
                  {releasesContainingTrack.map((release) => (
                    <button
                      key={`goto-release-${release.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuOpen(false);
                        router.push(`/releases/${release.id}`);
                      }}
                      className="block w-full truncate rounded px-2 py-1 text-left text-[11px] text-ink-muted hover:bg-white/10 hover:text-ink"
                    >
                      {release.title}
                    </button>
                  ))}
                </MenuSection>
              )}
              {onRemoveFromReleaseClick && releasesContainingTrack.length > 0 && (
                <MenuSection
                  label="Remove from release"
                  open={openSection === "remove-release"}
                  onToggle={() => toggleSection("remove-release")}
                >
                  {releasesContainingTrack.map((release) => (
                    <button
                      key={`remove-release-${release.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuOpen(false);
                        onRemoveFromReleaseClick(release.id, release.title);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded text-sm text-red-300/85 hover:bg-red-500/10 hover:text-red-200"
                    >
                      {release.title}
                    </button>
                  ))}
                </MenuSection>
              )}
            </>
          )}
          </>
          )}
          {onHideClick && (
            <>
              <div className="my-1 h-px bg-white/10" />
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onHideClick();
                  setMenuOpen(false);
                }}
                title="Verberg deze track — alle bestanden blijven bewaard en je herstelt hem volledig in het Archief-tabblad"
                className="w-full text-left px-2.5 py-1.5 rounded text-sm text-sky-300/85 hover:bg-sky-500/10 hover:text-sky-200 transition-colors"
              >
                Verbergen
              </button>
            </>
          )}
          {onArchiveClick && (
            <>
              <div className="my-1 h-px bg-white/10" />
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (archiveDisabled) return;
                  onArchiveClick();
                  setMenuOpen(false);
                }}
                disabled={archiveDisabled}
                title={archiveDisabled ? archiveDisabledReason : undefined}
                className="w-full text-left px-2.5 py-1.5 rounded text-sm text-amber-300/85 hover:bg-amber-500/10 hover:text-amber-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              >
                Archiveren
              </button>
            </>
          )}
        </div>
      )}
      {showCoverManager && (
        <CoverManager
          entityType="track"
          entityId={track.id}
          currentCoverS3Key={track.s3KeyCover}
          currentCoverUrl={track.coverUrl}
          onClose={() => setShowCoverManager(false)}
        />
      )}
      {pendingReplaceFile && (
        <ConfirmModal
          icon={
            <svg className="h-4 w-4 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          }
          iconBgClassName="bg-red-500/20"
          message={
            <>
              <span className="block text-ink">Audio vervangen?</span>
              <span className="mt-1 block">
                De huidige audioversie wordt definitief vervangen door{" "}
                <span className="break-all text-ink">{pendingReplaceFile.name}</span>. De oude audio en zijn WAV- en
                MP3-varianten worden verwijderd.
              </span>
            </>
          }
          cancelLabel="Annuleren"
          confirmLabel="Vervangen"
          confirmClassName="border-red-400/40 bg-red-500/60 text-ink hover:bg-red-500/80"
          onCancel={() => setPendingReplaceFile(null)}
          onConfirm={() => {
            const file = pendingReplaceFile;
            setPendingReplaceFile(null);
            onReplaceAudioFile?.(file);
          }}
          widthClassName="w-[26rem]"
        />
      )}
    </div>
  );
}
