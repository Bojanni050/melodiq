"use client";

import { memo, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import GenerateButton from "@/components/studio/GenerateButton";
import VoiceCloneToggle from "@/components/studio/VoiceCloneToggle";
import ProviderModelSection, { type ProviderCredits } from "@/components/studio/ProviderModelSection";
import TitleSection from "@/components/studio/TitleSection";
import SavedLyricsList from "@/components/studio/SavedLyricsList";
import PresetsManager from "@/components/studio/PresetsManager";
import ConfirmModal from "@/components/ui/ConfirmModal";
import DnaInfluenceControl from "@/components/DnaInfluenceControl";
import { useStudioStore } from "@/lib/store";
import { useUserStore } from "@/lib/stores/userStore";
import { supportsInspiration, MAX_INSPIRATION_TRACKS } from "@/lib/inspiration";
import { startCoverFromFile } from "@/lib/cover-from-file";
import { useT } from "@/hooks/useT";

export default memo(function StudioForm({
  credits,
  isGenerating,
  onGenerate,
  onOptimize,
  onGenerateTitle,
  onCoverStarted,
}: {
  credits: ProviderCredits;
  isGenerating: boolean;
  onGenerate: () => void;
  onOptimize: () => void;
  onGenerateTitle: (lyrics: string) => Promise<string | null>;
  /** Called once a file cover has been submitted (two takes are generating). */
  onCoverStarted?: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const {
    songIdea,
    lyrics,
    title,
    artistName,
    writerName,
    autoCreateWorkspaceFromGeneratedTitle,
    selectedProviders,
    rememberProviderChoice,
    instrumental,
    vocalGender,
    weirdness,
    styleInfluence,
    audioWeight,
    negativeTags,
    usePersonaVoice,
    useDnaModel,
    inspiration,
    addInspirationTrack,
    removeInspirationTrack,
    inspirationEnabled,
    setInspirationEnabled,
    inspoAudioWeight,
    setInspoAudioWeight,
    savedLyrics,
    savedLyricsLoaded,
    apimartVariety,
    apimartMaxMode,
    apimartAudioFormat,
    poyoVariety,
    setSongIdea,
    setLyrics,
    markEdited,
    applyPresetPrompt,
    setTitle,
    setArtistName,
    setWriterName,
    setAutoCreateWorkspaceFromGeneratedTitle,
    setProvider,
    toggleProvider,
    setProviderModel,
    setRememberProviderChoice,
    setInstrumental,
    setVocalGender,
    setWeirdness,
    setStyleInfluence,
    setAudioWeight,
    setNegativeTags,
    setApimartVariety,
    setApimartMaxMode,
    setApimartAudioFormat,
    setPoyoVariety,
    fetchSavedLyrics,
    saveLyric,
    loadSavedLyric,
    deleteSavedLyric,
    reset,
  } = useStudioStore();

  const user = useUserStore((state) => state.user);
  const loadUser = useUserStore((state) => state.loadUser);
  useEffect(() => {
    void loadUser();
  }, [loadUser]);
  const artistAliasOptions = (user?.artistAliases ?? []).filter((alias) => alias.trim());
  const defaultArtistLabel = user?.artistAlias?.trim() || user?.name?.trim() || t("releases.unknownArtist");
  const defaultWriterLabel = user?.writerAlias?.trim() || defaultArtistLabel;

  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showVocalGenderConfirm, setShowVocalGenderConfirm] = useState(false);
  const [showEmptyLyricsConfirm, setShowEmptyLyricsConfirm] = useState(false);

  useEffect(() => {
    if (!savedLyricsLoaded) {
      void fetchSavedLyrics();
    }
  }, [savedLyricsLoaded, fetchSavedLyrics]);

  const [optimizing, setOptimizing] = useState(false);
  const [generatingTitle, setGeneratingTitle] = useState(false);
  const [showProTips, setShowProTips] = useState(false);
  const [copiedField, setCopiedField] = useState<"lyrics" | "style" | null>(null);
  const [inspoDragActive, setInspoDragActive] = useState(false);
  const [inspoError, setInspoError] = useState<string | null>(null);
  const [lyricsExpanded, setLyricsExpanded] = useState(false);
  const [lyricsSaved, setLyricsSaved] = useState(false);
  const [referenceTab, setReferenceTab] = useState<"inspiration" | "coverFile">("inspiration");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverDragActive, setCoverDragActive] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [coverStarting, setCoverStarting] = useState(false);
  const coverFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!lyricsExpanded) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") setLyricsExpanded(false); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [lyricsExpanded]);
  const [providersCollapsed, setProvidersCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("melodiq-providers-collapsed") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem("melodiq-providers-collapsed", String(providersCollapsed));
    } catch {
      // ignore
    }
  }, [providersCollapsed]);

  const activeProviderKey = Object.keys(selectedProviders)[0];
  const inspoV6Ready = Object.entries(selectedProviders).some(([p, m]) => supportsInspiration(p, m));

  async function handleInspoDrop(event: React.DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    setInspoDragActive(false);
    const trackId = event.dataTransfer.getData("text/plain")?.trim();
    if (!trackId) return;
    if (inspiration.some((item) => item.id === trackId)) return;
    if (inspiration.length >= MAX_INSPIRATION_TRACKS) {
      setInspoError(t("studio.inspirationFull"));
      return;
    }
    try {
      const res = await fetch(`/api/tracks/${trackId}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.status !== "done" || !(data.s3Key || data.s3KeyHd)) {
        setInspoError(t("studio.inspirationNoAudio"));
        return;
      }
      const added = addInspirationTrack({
        id: data.id,
        title: typeof data.title === "string" ? data.title : null,
        coverUrl: typeof data.coverUrl === "string" ? data.coverUrl : null,
      });
      setInspoError(added ? null : t("studio.inspirationFull"));
    } catch {
      setInspoError(t("studio.inspirationLoadFailed"));
    }
  }
  const isHeartMulaSelected = activeProviderKey === "heartmula";
  const promptCharCount = songIdea.length;
  const styleMaxChars = 1000;
  const lyricsCharCount = lyrics.length;
  const lyricsMaxChars = activeProviderKey === "apimart" ? 5000 : 3000;
  const [showStyleTooLongConfirm, setShowStyleTooLongConfirm] = useState(false);

  // Generate button logic:
  // - At least one provider must be selected
  // - Style/prompt is always required
  // - Lyrics are optional (providers can generate vocal output without explicit lyrics)
  const canGenerate =
    Object.keys(selectedProviders).length > 0 &&
    !!songIdea.trim();

  // The cover-from-file tab swaps the generation target: no provider choice —
  // uploadCover is always Suno — and the form fields below steer the cover.
  const coverMode = referenceTab === "coverFile";
  const coverInstrumental = coverMode && !lyrics.trim();
  const canGenerateCover = coverMode && !!coverFile && !!songIdea.trim();

  // A persona (cloned voice) needs lyrics: APIMart rejects persona_id without
  // them, so an empty lyrics field means "pick lyrics or go instrumental".
  const personaActive = !instrumental && !!selectedProviders.apimart && usePersonaVoice;

  /** 8-minute source ceiling and 200 MB guard rail, mirrored from the route. */
  const MAX_COVER_SECONDS = 480;
  const MAX_COVER_BYTES = 200 * 1024 * 1024;

  function pickCoverFile(picked: File | null) {
    setCoverError(null);
    if (!picked) {
      setCoverFile(null);
      return;
    }
    if (picked.size > MAX_COVER_BYTES) {
      setCoverError(t("studio.coverFileTooLarge"));
      return;
    }
    // Duration probe: APIMart rejects sources over 8 minutes, so catch it
    // before uploading. If the browser cannot tell, the server still checks.
    const url = URL.createObjectURL(picked);
    const probe = new Audio();
    probe.preload = "metadata";
    const cleanup = () => {
      probe.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
    probe.onloadedmetadata = () => {
      const duration = Number.isFinite(probe.duration) ? probe.duration : 0;
      cleanup();
      if (duration > MAX_COVER_SECONDS) setCoverError(t("studio.coverFileTooLong"));
      else setCoverFile(picked);
    };
    probe.onerror = () => {
      cleanup();
      setCoverFile(picked);
    };
    probe.src = url;
  }

  async function handleCoverSubmit() {
    if (!coverFile || !songIdea.trim()) return;
    setCoverStarting(true);
    setCoverError(null);
    const result = await startCoverFromFile({
      file: coverFile,
      tags: songIdea,
      lyrics,
      title,
      vocalGender,
      negativeTags,
      styleInfluence,
      weirdness,
      audioWeight,
      artistName,
      writerName,
      usePersonaVoice,
      useDnaModel,
    });
    setCoverStarting(false);
    if (result.ok) {
      setCoverFile(null);
      onCoverStarted?.();
    } else {
      setCoverError(result.error ?? "Could not start the cover");
    }
  }

  async function handleOptimize() {
    if (!songIdea) return;
    setOptimizing(true);
    try {
      await onOptimize();
    } finally {
      setOptimizing(false);
    }
  }

  async function handleGenerateTitle() {
    if (!lyrics.trim()) return;
    setGeneratingTitle(true);
    try {
      const result = await onGenerateTitle(lyrics);
      if (result) {
        setTitle(result);
      }
    } finally {
      setGeneratingTitle(false);
    }
  }

  async function handleCopy(text: string, field: "lyrics" | "style") {
    if (!text.trim()) return;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch (error) {
      console.error("Failed to copy field:", error);
    }
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col gap-4">
      {/* Top Bar: Studio Header & Clear All */}
      <div className="flex items-center justify-between shrink-0">
        <h2 className="text-lg font-semibold tracking-tight text-ink">{t("nav.music")}</h2>
        <button
          type="button"
          onClick={() => setShowClearConfirm(true)}
          className="btn-secondary text-sm px-3 py-1.5"
        >
          {t("studio.clearAll")}
        </button>
      </div>

      {showClearConfirm && (
        <ConfirmModal
          icon={
            <svg className="w-4 h-4 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          }
          iconBgClassName="bg-red-500/20"
          message={t("studio.clearConfirmMessage")}
          cancelLabel={t("common.cancel")}
          confirmLabel={t("studio.clearAllConfirm")}
          confirmClassName="border-red-400/20 bg-red-500/10 text-red-200 hover:bg-red-500/20"
          onCancel={() => setShowClearConfirm(false)}
          onConfirm={() => {
            reset();
            setShowClearConfirm(false);
          }}
        />
      )}

      {showVocalGenderConfirm && (
        <ConfirmModal
          icon={
            <svg className="w-4 h-4 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
          }
          iconBgClassName="bg-amber-500/20"
          message={t("studio.vocalGenderConfirmMessage")}
          cancelLabel={t("common.cancel")}
          confirmLabel={t("library.continue")}
          confirmClassName="border-amber-400/20 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
          onCancel={() => setShowVocalGenderConfirm(false)}
          onConfirm={() => {
            setShowVocalGenderConfirm(false);
            onGenerate();
          }}
        />
      )}

      {showEmptyLyricsConfirm && (
        <ConfirmModal
          widthClassName="w-[26rem]"
          icon={
            <svg className="w-4 h-4 text-violet-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
            </svg>
          }
          iconSizeClassName="w-9 h-9"
          iconBgClassName="bg-violet-500/20"
          message={
            <>
              <p className="text-sm font-semibold text-ink mb-1">
                {personaActive ? t("studio.noLyricsPersonaTitle") : t("studio.noLyricsTitle")}
              </p>
              <p className="text-sm text-ink/65 leading-relaxed">
                {personaActive ? t("studio.noLyricsPersonaBody") : t("studio.noLyricsBody")}
              </p>
              <p className="text-sm text-ink/65 leading-relaxed mt-2">
                {t("studio.noLyricsInstrumentalHint")}
              </p>
            </>
          }
          cancelLabel={t("common.cancel")}
          confirmLabel={personaActive ? t("studio.enableInstrumental") : t("studio.continueAnyway")}
          confirmClassName="border-violet-400/25 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25"
          onCancel={() => setShowEmptyLyricsConfirm(false)}
          onConfirm={() => {
            setShowEmptyLyricsConfirm(false);
            // With a persona there is no safe "continue anyway": the request
            // would be rejected. Tick the box instead and let the user review.
            if (personaActive) {
              setInstrumental(true);
              return;
            }
            if (!instrumental && vocalGender === "auto") {
              setShowVocalGenderConfirm(true);
            } else {
              onGenerate();
            }
          }}
        />
      )}

      {showStyleTooLongConfirm && (
        <ConfirmModal
          icon={
            <svg className="w-4 h-4 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
          }
          iconBgClassName="bg-red-500/20"
          message={t("studio.styleTooLongMessage", { count: promptCharCount, max: styleMaxChars })}
          cancelLabel={t("studio.adjustMyself")}
          confirmLabel={t("studio.optimize")}
          confirmClassName="border-accent/30 bg-accent/15 text-accent hover:bg-accent/25"
          onCancel={() => setShowStyleTooLongConfirm(false)}
          onConfirm={() => {
            setShowStyleTooLongConfirm(false);
            void handleOptimize();
          }}
        />
      )}

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pb-4 pr-1">

      {coverMode && (
        <p className="text-xs text-ink-dim italic">{t("studio.coverFileProviderHint")}</p>
      )}
      <div className={coverMode ? "opacity-40 pointer-events-none select-none" : ""} aria-disabled={coverMode}>
        <ProviderModelSection
          credits={credits}
          selectedProviders={selectedProviders}
          rememberProviderChoice={rememberProviderChoice}
          setProvider={setProvider}
          setProviderModel={setProviderModel}
          setRememberProviderChoice={setRememberProviderChoice}
        />
      </div>

      {/* Reference Section — tabbed: inspiration tracks or an uploaded file.
          The cover tab reuses the form fields below for APIMart uploadCover. */}
      <section className="section-card">
        <div className="flex items-center gap-1 mb-3 border border-line bg-white/5 p-1 w-fit">
          <button
            type="button"
            onClick={() => setReferenceTab("inspiration")}
            className={`px-3 py-1.5 text-sm font-medium transition ${
              referenceTab === "inspiration" ? "bg-accent text-ink" : "text-ink/65 hover:bg-white/10 hover:text-ink"
            }`}
          >
            {t("studio.inspirationHeading")}
          </button>
          <button
            type="button"
            onClick={() => setReferenceTab("coverFile")}
            className={`px-3 py-1.5 text-sm font-medium transition ${
              referenceTab === "coverFile" ? "bg-accent text-ink" : "text-ink/65 hover:bg-white/10 hover:text-ink"
            }`}
          >
            {t("studio.coverFromFile")}
          </button>
        </div>

        {referenceTab === "inspiration" && (
          <>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-ink-muted">{t("studio.inspirationHeading")}</h3>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-ink-dim select-none">
              {inspiration.length}/{MAX_INSPIRATION_TRACKS}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={inspirationEnabled}
              disabled={inspiration.length === 0}
              onClick={() => setInspirationEnabled(!inspirationEnabled)}
              className={`relative w-10 h-[22px] rounded-full transition-colors flex-shrink-0 ${
                inspirationEnabled ? "bg-violet-500" : "bg-white/15"
              } ${inspiration.length === 0 ? "opacity-40 cursor-not-allowed" : ""}`}
              title={t("studio.inspirationToggleLabel")}
              aria-label={t("studio.inspirationToggleLabel")}
            >
              <span
                className={`absolute top-[3px] left-[3px] w-4 h-4 bg-white rounded-full shadow transition-transform ${
                  inspirationEnabled ? "translate-x-[18px]" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        {!inspirationEnabled && inspiration.length > 0 && (
          <p className="mb-3 text-xs text-ink-dim italic">{t("studio.inspirationDisabledHint")}</p>
        )}

        {inspiration.length > 0 && (
          <div className={`space-y-2 mb-3 ${!inspirationEnabled ? "opacity-40" : ""}`}>
            {inspiration.map((item) => (
              <div key={item.id} className="flex items-center gap-3  border border-line bg-white/[0.03] p-2">
                {item.coverUrl ? (
                  <img
                    src={item.coverUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-10 w-10 shrink-0  object-cover"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center  bg-white/8 text-ink-dim">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                    </svg>
                  </div>
                )}
                <span className="min-w-0 flex-1 truncate text-sm text-ink/85">
                  {item.title?.trim() || t("library.untitled")}
                </span>
                <button
                  type="button"
                  onClick={() => removeInspirationTrack(item.id)}
                  className="shrink-0 rounded p-1 text-ink-dim transition-colors hover:bg-white/10 hover:text-ink"
                  title={t("studio.inspirationRemove")}
                  aria-label={t("studio.inspirationRemove")}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        <div
          onDrop={handleInspoDrop}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            setInspoDragActive(true);
          }}
          onDragLeave={() => setInspoDragActive(false)}
          className={` border-2 border-dashed px-4 py-3 text-center transition-colors ${
            inspoDragActive ? "border-accent/80 bg-accent/10" : "border-line-strong bg-white/[0.02]"
          }`}
        >
          <p className="text-xs text-ink-dim">{t("studio.inspirationDropHint", { count: inspiration.length })}</p>
        </div>

        {inspoError && <p className="mt-2 text-xs text-red-400">{inspoError}</p>}
        {inspirationEnabled && inspiration.length > 0 && !inspoV6Ready && (
          <p className="mt-2 text-xs text-amber-300/80">{t("studio.inspirationV6Only")}</p>
        )}

        {inspirationEnabled && inspiration.length > 0 && (
          <div className="mt-3 border-t border-line pt-3">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-ink-muted">{t("studio.inspirationAudioWeightLabel")}</label>
              <span className="text-sm text-ink-dim font-mono">
                {inspoAudioWeight}% · {(inspoAudioWeight / 100).toFixed(2)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min="0"
                max="100"
                value={inspoAudioWeight}
                onChange={(e) => setInspoAudioWeight(Number(e.target.value))}
                className="flex-1 h-1.5 rounded-full appearance-none bg-white/10 cursor-pointer accent-accent"
                style={{
                  background: `linear-gradient(to right, #8b5cf6 ${inspoAudioWeight}%, rgba(255,255,255,0.1) ${inspoAudioWeight}%)`,
                }}
                aria-label={t("studio.inspirationAudioWeightLabel")}
              />
            </div>
            <p className="text-[10px] text-ink-dim mt-1">{t("studio.inspirationAudioWeightHint")}</p>
          </div>
        )}
          </>
        )}

        {referenceTab === "coverFile" && (
          <>
            <p className="text-xs text-ink-dim italic mb-3">{t("studio.coverFileTabHint")}</p>

            {coverFile && (
              <div className="flex items-center gap-3 border border-line bg-white/[0.03] p-2 mb-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center bg-white/8 text-ink-dim">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                  </svg>
                </div>
                <span className="min-w-0 flex-1 truncate text-sm text-ink/85">{coverFile.name}</span>
                <span className="shrink-0 text-[10px] font-mono text-ink-dim">
                  {(coverFile.size / (1024 * 1024)).toFixed(1)} MB
                </span>
                <button
                  type="button"
                  onClick={() => pickCoverFile(null)}
                  className="shrink-0 rounded p-1 text-ink-dim transition-colors hover:bg-white/10 hover:text-ink"
                  title={t("studio.coverFileRemove")}
                  aria-label={t("studio.coverFileRemove")}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            )}

            <div
              onDrop={(event) => {
                event.preventDefault();
                setCoverDragActive(false);
                pickCoverFile(event.dataTransfer.files?.[0] ?? null);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
                setCoverDragActive(true);
              }}
              onDragLeave={() => setCoverDragActive(false)}
              onClick={() => coverFileInputRef.current?.click()}
              className={`border-2 border-dashed px-4 py-3 text-center transition-colors cursor-pointer ${
                coverDragActive ? "border-accent/80 bg-accent/10" : "border-line-strong bg-white/[0.02]"
              }`}
            >
              <p className="text-xs text-ink-dim">{t("studio.coverFileDropHint")}</p>
            </div>
            <input
              ref={coverFileInputRef}
              type="file"
              accept=".mp3,.wav,.flac,.ogg,.m4a,audio/*"
              className="hidden"
              onChange={(e) => {
                pickCoverFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </>
        )}
      </section>

      {/* Lyrics Section */}

      <section className="section-card">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-ink-muted">{t("studio.lyrics")}</h3>
            <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${coverInstrumental ? "bg-yellow-500/20 text-yellow-400 border border-yellow-500/30" : "bg-accent/20 text-accent border border-accent/30"}`}>
              {coverInstrumental ? t("studio.instrumentalBadge") : t("studio.vocalBadge")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={instrumental}
              disabled={coverMode}
              onClick={() => setInstrumental(!instrumental)}
              className={`relative w-12 h-6 rounded-full transition-colors ${
                instrumental ? "bg-amber-500/20" : "bg-emerald-500/20"
              } ${coverMode ? "opacity-40 cursor-not-allowed" : ""}`}
              title={coverMode ? t("studio.coverFileTabHint") : undefined}
            >
              <span className="sr-only">{t("studio.instrumentalToggleSr")}</span>
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                  instrumental ? "translate-x-6" : ""
                }`}
              />
              <span className="absolute left-1 top-0.5 text-[9px] font-bold text-ink-muted">V</span>
              <span className="absolute right-1 top-0.5 text-[9px] font-bold text-ink-muted">I</span>
            </button>
          </div>
        </div>

        {isHeartMulaSelected && (
          <p className="text-sm text-ink-dim italic mb-2">
            {t("studio.heartMulaLyricsHintPrefix")} <span className="text-ink-dim font-mono">[Verse]</span>, <span className="text-ink-dim font-mono">[Chorus]</span>, <span className="text-ink-dim font-mono">[Bridge]</span>{t("studio.heartMulaLyricsHintSuffix")} <span className="text-ink-dim font-mono">[intro-short]</span>, <span className="text-ink-dim font-mono">[inst-medium]</span>, <span className="text-ink-dim font-mono">[outro-short]</span>.
          </p>
        )}
        {(!instrumental || isHeartMulaSelected || coverMode) && (
          <>
            <div className="relative">
              <textarea
                value={lyrics}
                onChange={(e) => {
                  setLyrics(e.target.value);
                  markEdited();
                }}
                placeholder={isHeartMulaSelected ? `${t("studio.lyricsPlaceholderHeartMulaIntro")}

[Verse]
${t("studio.yourLyricsHere")}

[Chorus]
${t("studio.yourChorusHere")}

[intro-short]
[outro-short]` : `${t("studio.lyricsPlaceholderDefaultIntro")}

[Verse]
${t("studio.yourLyricsHere")}

[Chorus]
${t("studio.yourChorusHere")}`}
                className="input-field min-h-[220px] resize-y text-base leading-relaxed"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 mt-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => router.push("/melody")}
                  className="btn-ghost text-sm flex items-center gap-1.5"
                  title={t("studio.writeGenerateLyricsInMelody")}
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  {t("studio.generateLyrics")}
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsExpanded(true)}
                  className="btn-ghost text-sm flex items-center gap-1.5"
                  title={t("studio.expandLyricsEditor")}
                  aria-label={t("studio.expandLyricsEditor")}
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5v-4m0 4h-4m4 0l-5-5" />
                  </svg>
                  {t("studio.expandEditor")}
                </button>
              </div>

              <div className="flex items-center gap-1.5 bg-surface/85 px-2 py-1  border border-line shadow-md">
                <button
                  type="button"
                  onClick={() => handleCopy(lyrics, "lyrics")}
                  disabled={!lyrics.trim()}
                  className="p-1 rounded hover:bg-white/10 text-ink-dim hover:text-ink-muted transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  title={t("studio.copyLyrics")}
                  aria-label={t("studio.copyLyrics")}
                >
                  {copiedField === "lyrics" ? (
                    <svg className="w-3.5 h-3.5 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!lyrics.trim()) return;
                    const result = await saveLyric();
                    if (result) {
                      setLyricsSaved(true);
                      setTimeout(() => setLyricsSaved(false), 1500);
                    }
                  }}
                  disabled={!lyrics.trim()}
                  className="p-1 rounded hover:bg-white/10 text-ink-dim hover:text-ink-muted transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  title={t("studio.saveLyrics")}
                  aria-label={t("studio.saveLyrics")}
                >
                  {lyricsSaved ? (
                    <svg className="w-3.5 h-3.5 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 5a2 2 0 012-2h6l4 4v12a2 2 0 01-2 2H7a2 2 0 01-2-2V5z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 3v4h-6V3" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLyrics("");
                    markEdited();
                  }}
                  disabled={!lyrics.trim()}
                  className="p-1 rounded hover:bg-white/10 text-ink-dim hover:text-ink-muted transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  title={t("studio.clearLyrics")}
                  aria-label={t("studio.clearLyrics")}
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
                <div className="h-3.5 w-px bg-white/10" />
                <span className={`text-[10px] font-mono select-none ${
                  lyricsCharCount >= lyricsMaxChars ? "text-red-400" : "text-ink-dim"
                }`}>
                  {lyricsCharCount}/{lyricsMaxChars}
                </span>
              </div>
            </div>

            <SavedLyricsList />
          </>
        )}

        {!coverMode && instrumental && !isHeartMulaSelected && (
          <p className="text-sm text-ink-dim italic">
            🎵 <span className="text-ink-dim">{t("studio.instrumentalModeLabel")}</span> {t("studio.instrumentalModeHint")}
          </p>
        )}
      </section>

      {/* Expanded lyrics overlay */}
      {lyricsExpanded && (
        <div
          className="absolute inset-0 z-50 flex flex-col bg-canvas/98 backdrop-blur-sm p-4 "
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-ink-muted">{t("studio.lyrics")}</h3>
              <span className={`text-xs text-ink-dim`}>{lyricsCharCount}/{lyricsMaxChars}</span>
            </div>
            <button
              type="button"
              onClick={() => setLyricsExpanded(false)}
              className="flex items-center gap-1.5  px-3 py-1.5 text-sm font-medium text-ink-muted hover:text-ink hover:bg-white/10 transition"
              title={t("studio.collapseLyricsEditor")}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 9V4.5M9 9H4.5M9 9L3.75 3.75M9 15v4.5M9 15H4.5M9 15l-5.25 5.25M15 9h4.5M15 9V4.5M15 9l5.25-5.25M15 15h4.5M15 15v4.5m0-4.5l5.25 5.25" />
              </svg>
              {t("playlists.close")}
            </button>
          </div>
          <textarea
            value={lyrics}
            onChange={(e) => setLyrics(e.target.value)}
            placeholder={isHeartMulaSelected
              ? `${t("studio.lyricsPlaceholderHeartMulaIntro")}\n\n[Verse]\n${t("studio.yourLyricsHere")}\n\n[Chorus]\n${t("studio.yourChorusHere")}\n\n[intro-short]\n[outro-short]`
              : `${t("studio.lyricsPlaceholderDefaultIntro")}\n\n[Verse]\n${t("studio.yourLyricsHere")}\n\n[Chorus]\n${t("studio.yourChorusHere")}`}
            className="flex-1 w-full  border border-line bg-white/5 p-4 text-base leading-relaxed text-ink placeholder-white/20 focus:outline-none focus:ring-1 focus:ring-accent/50 resize-none"
            autoFocus
          />
        </div>
      )}

      {/* Style Section */}
      <section className="section-card">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-ink-muted">{isHeartMulaSelected ? t("studio.styleTagsHeading") : t("studio.stylePromptHeading")}</h3>
        </div>
        {isHeartMulaSelected && (
          <p className="text-sm text-ink-dim italic mb-2">
            {t("studio.styleTagsHint")}
          </p>
        )}

        <div className="relative">
          <textarea
            value={songIdea}
            onChange={(e) => {
              setSongIdea(e.target.value);
              markEdited();
            }}
            placeholder={isHeartMulaSelected
              ? t("studio.stylePlaceholderHeartMula")
              : t("studio.stylePlaceholderDefault")}
            className="input-field min-h-[120px] resize-y text-sm leading-relaxed"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 mt-3 min-w-0">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => router.push("/melody")}
              className="btn-ghost text-sm flex items-center gap-1.5"
              title={t("studio.buildStyleInMelody")}
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              {t("studio.generateStyle")}
            </button>

            <PresetsManager songIdea={songIdea} applyPresetPrompt={applyPresetPrompt} />
          </div>

          <div className="flex items-center gap-1.5 bg-surface/85 px-2 py-1  border border-line shadow-md">
            <button
              type="button"
              onClick={() => handleCopy(songIdea, "style")}
              disabled={!songIdea.trim()}
              className="p-1 rounded hover:bg-white/10 text-ink-dim hover:text-ink-muted transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              title={t("studio.copyStyle")}
              aria-label={t("studio.copyStyle")}
            >
              {copiedField === "style" ? (
                <svg className="w-3.5 h-3.5 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setSongIdea("");
                markEdited();
              }}
              disabled={!songIdea.trim()}
              className="p-1 rounded hover:bg-white/10 text-ink-dim hover:text-ink-muted transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              title={t("studio.clearStyle")}
              aria-label={t("studio.clearStyle")}
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </button>
            <div className="h-3.5 w-px bg-white/10" />
            <span
              className={`text-[10px] font-mono select-none ${
                promptCharCount >= styleMaxChars ? "text-red-400" : "text-ink-dim"
              }`}
            >
              {promptCharCount}/{styleMaxChars}
            </span>
          </div>
        </div>

        {/* Melody DNA — appended to the style prompt by /api/generate. Kept out
            of the textarea so the counter above stays truthful about what the
            user typed; the server trims the hint if there is no room left. */}
        <DnaInfluenceControl className="mt-3" />

        {/* PoYo Sliders — only for PoYo provider */}
        {Object.keys(selectedProviders).length > 0 && Object.keys(selectedProviders)[0] === "poyo" && (
          <>
            <div className="my-4 h-px bg-white/10" />

            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-ink-muted uppercase tracking-wider">{t("studio.slidersHeading")}</h4>
              <button
                type="button"
                onClick={() => setShowProTips(!showProTips)}
                className="flex items-center gap-1 text-sm text-accent hover:text-accent transition-colors"
              >
                <svg className={`w-3 h-3 transition-transform duration-200 ${showProTips ? "rotate-90" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
                {t("studio.proTips")}
              </button>
            </div>

            {showProTips && (
              <div className="mb-4 p-3  bg-accent/5 border border-accent/20 space-y-2">
                <p className="text-sm text-accent font-medium">{t("studio.proTipsHeading")}</p>
                <ul className="text-sm text-ink-dim space-y-1.5 list-disc list-inside">
                  <li><span className="text-ink-muted">{t("studio.proTip1Label")}</span> {t("studio.proTip1Text")}</li>
                  <li><span className="text-ink-muted">{t("studio.proTip2Label")}</span> {t("studio.proTip2Text")}</li>
                  <li><span className="text-ink-muted">{t("studio.proTip3Label")}</span> {t("studio.proTip3Text")}</li>
                </ul>
              </div>
            )}

            {/* Weirdness Slider */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-sm font-medium text-ink-muted">{t("studio.weirdnessLabel")}</label>
                <span className="text-sm text-ink-dim font-mono">{weirdness}%</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-ink-dim uppercase tracking-wider">{t("studio.safeLabel")}</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={weirdness}
                  onChange={(e) => setWeirdness(Number(e.target.value))}
                  className="flex-1 h-1.5 rounded-full appearance-none bg-white/10 cursor-pointer accent-accent"
                  style={{
                    background: `linear-gradient(to right, #8b5cf6 ${weirdness}%, rgba(255,255,255,0.1) ${weirdness}%)`,
                  }}
                />
                <span className="text-[10px] text-ink-dim uppercase tracking-wider">{t("studio.chaosLabel")}</span>
              </div>
              <p className="text-[10px] text-ink-dim mt-1">
                {weirdness <= 20 ? t("studio.weirdnessDescLow") : weirdness <= 60 ? t("studio.weirdnessDescMid") : t("studio.weirdnessDescHigh")}
              </p>
            </div>

            {/* Style Influence Slider */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-sm font-medium text-ink-muted">{t("studio.styleInfluenceLabel")}</label>
                <span className="text-sm text-ink-dim font-mono">{styleInfluence}%</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-ink-dim uppercase tracking-wider">{t("studio.looseLabel")}</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={styleInfluence}
                  onChange={(e) => setStyleInfluence(Number(e.target.value))}
                  className="flex-1 h-1.5 rounded-full appearance-none bg-white/10 cursor-pointer accent-accent"
                  style={{
                    background: `linear-gradient(to right, #8b5cf6 ${styleInfluence}%, rgba(255,255,255,0.1) ${styleInfluence}%)`,
                  }}
                />
                <span className="text-[10px] text-ink-dim uppercase tracking-wider">{t("studio.strongLabel")}</span>
              </div>
              <p className="text-[10px] text-ink-dim mt-1">
                {styleInfluence <= 40 ? t("studio.styleInfluenceDescLow") : styleInfluence <= 70 ? t("studio.styleInfluenceDescMid") : t("studio.styleInfluenceDescHigh")}
              </p>
            </div>

            {/* V6 Options — only shown when a v6 model is selected. PoYo's API
                only exposes Variety for the V6 family, no Max Mode or output
                format equivalent (unlike APIMart). */}
            {["v6", "v6-wild", "v6-mini"].includes(selectedProviders["poyo"]) && (
              <>
                <div className="my-3 h-px bg-white/10" />
                <h5 className="text-xs font-semibold text-ink-dim uppercase tracking-wider mb-3">V6 Options</h5>

                {/* Style Variety */}
                <div className="mb-4">
                  <label className="block text-sm font-medium text-ink-muted mb-2">Style Variety</label>
                  <div className="flex gap-1.5 flex-wrap">
                    {(["off", "normal", "high", "extra", "max"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setPoyoVariety(v)}
                        className={`px-2.5 py-1  text-xs font-medium transition-colors ${
                          poyoVariety === v
                            ? "bg-violet-500/40 text-violet-200 border border-violet-400/40"
                            : "bg-white/5 text-ink-dim border border-line hover:bg-white/10"
                        }`}
                      >
                        {v.charAt(0).toUpperCase() + v.slice(1)}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-ink-dim mt-1">Style variation level.</p>
                </div>
              </>
            )}
          </>
        )}

        {/* APIMart Sliders — only for APIMart provider. In cover-from-file mode
            uploadCover is Suno too, and it accepts all of these fields, so the
            block shows regardless of the (paused) provider choice. */}
        {(coverMode || (Object.keys(selectedProviders).length > 0 && Object.keys(selectedProviders)[0] === "apimart")) && (
          <>
            <div className="my-4 h-px bg-white/10" />

            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-ink-muted uppercase tracking-wider">{t("studio.apiMartSettingsHeading")}</h4>
            </div>

            {/* Exclude Styles (Negative Tags) */}
            <div className="mb-4">
              <label className="block text-sm font-medium text-ink-muted mb-1.5">{t("studio.excludeStylesLabel")}</label>
              <input
                type="text"
                placeholder={t("studio.excludeStylesPlaceholder")}
                value={negativeTags}
                onChange={(e) => setNegativeTags(e.target.value)}
                className="w-full px-3 py-2 bg-white/5 border border-line  text-sm text-ink placeholder-white/20 focus:outline-none focus:ring-2 focus:ring-accent/50 transition-all"
              />
            </div>

            {/* Style Weight */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-sm font-medium text-ink-muted">{t("studio.styleWeightLabel")}</label>
                <span className="text-sm text-ink-dim font-mono">{(styleInfluence / 100).toFixed(2)}</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={styleInfluence}
                  onChange={(e) => setStyleInfluence(Number(e.target.value))}
                  className="flex-1 h-1.5 rounded-full appearance-none bg-white/10 cursor-pointer accent-accent"
                  style={{
                    background: `linear-gradient(to right, #8b5cf6 ${styleInfluence}%, rgba(255,255,255,0.1) ${styleInfluence}%)`,
                  }}
                />
              </div>
              <p className="text-[10px] text-ink-dim mt-1">{t("studio.customTrueHint")}</p>
            </div>

            {/* Weirdness Constraint (Creativity) */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-sm font-medium text-ink-muted">{t("studio.creativityWeirdnessLabel")}</label>
                <span className="text-sm text-ink-dim font-mono">{(weirdness / 100).toFixed(2)}</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={weirdness}
                  onChange={(e) => setWeirdness(Number(e.target.value))}
                  className="flex-1 h-1.5 rounded-full appearance-none bg-white/10 cursor-pointer accent-accent"
                  style={{
                    background: `linear-gradient(to right, #8b5cf6 ${weirdness}%, rgba(255,255,255,0.1) ${weirdness}%)`,
                  }}
                />
              </div>
              <p className="text-[10px] text-ink-dim mt-1">{t("studio.customTrueHint")}</p>
            </div>

            {/* Audio Weight — relevant to a cloned voice and to a DNA model,
                both of which pull the result towards their reference audio */}
            {(usePersonaVoice || useDnaModel) && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-sm font-medium text-ink-muted">{t("studio.audioWeightLabel")}</label>
                  <span className="text-sm text-ink-dim font-mono">{(audioWeight / 100).toFixed(2)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={audioWeight}
                    onChange={(e) => setAudioWeight(Number(e.target.value))}
                    className="flex-1 h-1.5 rounded-full appearance-none bg-white/10 cursor-pointer accent-accent"
                    style={{
                      background: `linear-gradient(to right, #8b5cf6 ${audioWeight}%, rgba(255,255,255,0.1) ${audioWeight}%)`,
                    }}
                  />
                </div>
                <p className="text-[10px] text-ink-dim mt-1">{t("studio.customTrueHint")}</p>
              </div>
            )}


            {/* V6 Options — only shown when a v6 model is selected */}
            {coverMode ||
              (Object.keys(selectedProviders).some((k) => k === "apimart") &&
                ["v6.1", "v6.1-wild", "v6", "v6-wild", "v6-mini"].includes(selectedProviders["apimart"]) && (
              <>
                <div className="my-3 h-px bg-white/10" />
                <h5 className="text-xs font-semibold text-ink-dim uppercase tracking-wider mb-3">V6 Options</h5>

                {/* Style Variety */}
                <div className="mb-4">
                  <label className="block text-sm font-medium text-ink-muted mb-2">Style Variety</label>
                  <div className="flex gap-1.5 flex-wrap">
                    {(["off", "normal", "high", "extra", "max"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setApimartVariety(v)}
                        className={`px-2.5 py-1  text-xs font-medium transition-colors ${
                          apimartVariety === v
                            ? "bg-violet-500/40 text-violet-200 border border-violet-400/40"
                            : "bg-white/5 text-ink-dim border border-line hover:bg-white/10"
                        }`}
                      >
                        {v.charAt(0).toUpperCase() + v.slice(1)}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-ink-dim mt-1">Style variation level. Independent of Max mode billing.</p>
                </div>

                {/* Max Mode */}
                <div className="mb-4">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <span className="text-sm font-medium text-ink-muted">Max Mode</span>
                      <p className="text-[10px] text-ink-dim mt-0.5">Higher quality — billed at 2× the standard price</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={apimartMaxMode}
                      onClick={() => setApimartMaxMode(!apimartMaxMode)}
                      className={`relative w-10 h-[22px] rounded-full transition-colors flex-shrink-0 ${
                        apimartMaxMode ? "bg-violet-500" : "bg-white/15"
                      }`}
                    >
                      <span
                        className={`absolute top-[3px] left-[3px] w-4 h-4 bg-white rounded-full shadow transition-transform ${
                          apimartMaxMode ? "translate-x-[18px]" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </label>
                </div>

                {/* Audio Format */}
                <div className="mb-4">
                  <label className="block text-sm font-medium text-ink-muted mb-2">Audio Format</label>
                  <div className="flex gap-1.5">
                    {(["mp3", "m4a", "wav"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setApimartAudioFormat(fmt)}
                        className={`flex-1 py-1.5  text-xs font-medium uppercase tracking-wide transition-colors ${
                          apimartAudioFormat === fmt
                            ? "bg-violet-500/40 text-violet-200 border border-violet-400/40"
                            : "bg-white/5 text-ink-dim border border-line hover:bg-white/10"
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ))}
          </>
        )}

      </section>

      {(!instrumental || coverMode) && (
        <section className="section-card">
          <h3 className="text-sm font-semibold text-ink-muted mb-3">{t("studio.vocalGenderHeading")}</h3>
          <div className="flex  overflow-hidden border border-line">
            <button
              type="button"
              onClick={() => setVocalGender(vocalGender === "female" ? "auto" : "female")}
              className={`flex-1 py-2 text-sm font-medium transition-colors ${
                vocalGender === "female"
                  ? "bg-pink-500/30 text-pink-300"
                  : "bg-white/5 text-ink-dim hover:bg-white/10"
              }`}
            >
              👩‍🎤 {t("studio.femaleOption")}
            </button>
            <button
              type="button"
              onClick={() => setVocalGender(vocalGender === "male" ? "auto" : "male")}
              className={`flex-1 py-2 text-sm font-medium transition-colors ${
                vocalGender === "male"
                  ? "bg-blue-500/30 text-blue-300"
                  : "bg-white/5 text-ink-dim hover:bg-white/10"
              }`}
            >
              👨‍🎤 {t("studio.maleOption")}
            </button>
          </div>
        </section>
      )}

      {/* Voice / model — sits with the vocal controls, not in the provider
          sliders, so picking one is part of the normal form. A saved voice
          needs lyrics, so it hides itself on an instrumental; a DNA model also
          works instrumentally, which is why the section stays. In cover-from-file
          mode the singer also applies (uploadCover takes persona_id or a DNA
          custom_model_id), so the section shows regardless of provider. */}
      {(selectedProviders.apimart || coverMode) && (
        <section className="section-card">
          <h3 className="text-sm font-semibold text-ink-muted mb-3">{t("studio.voiceHeading")}</h3>
          <VoiceCloneToggle
            instrumental={coverMode ? false : instrumental}
            inspirationActive={referenceTab === "inspiration" && inspirationEnabled && inspiration.length > 0 && inspoV6Ready}
          />
        </section>
      )}

      <TitleSection
        title={title}
        setTitle={setTitle}
        instrumental={coverMode ? coverInstrumental : instrumental}
        lyrics={lyrics}
        generatingTitle={generatingTitle}
        onGenerateTitle={handleGenerateTitle}
      />

      {/* Credits Section */}
      <section className="section-card">
        <h3 className="text-sm font-semibold text-ink-muted mb-3">{t("studio.creditsHeading")}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] text-ink-dim mb-1">{t("studio.artistLabel")}</label>
            {artistAliasOptions.length > 0 ? (
              <select
                value={artistName}
                onChange={(e) => setArtistName(e.target.value)}
                className="input-field text-sm py-1.5"
              >
                <option value="">{t("releases.defaultArtist", { name: defaultArtistLabel })}</option>
                {artistAliasOptions.map((alias) => (
                  <option key={alias} value={alias}>
                    {alias}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={artistName}
                onChange={(e) => setArtistName(e.target.value)}
                placeholder={t("releases.defaultArtist", { name: defaultArtistLabel })}
                className="input-field text-sm py-1.5"
                maxLength={255}
              />
            )}
          </div>
          <div>
            <label className="block text-[10px] text-ink-dim mb-1">{t("studio.writerLabel")}</label>
            <input
              type="text"
              value={writerName}
              onChange={(e) => setWriterName(e.target.value)}
              placeholder={t("releases.defaultArtist", { name: defaultWriterLabel })}
              className="input-field text-sm py-1.5"
              maxLength={255}
            />
          </div>
        </div>
      </section>
      </div>

      {/* Generate Button */}
      <div className="sticky bottom-0 z-10 space-y-2  border border-line bg-surface/95 p-3 backdrop-blur-sm">
        <label
          className={`flex items-start gap-2.5 text-sm text-ink-muted ${coverMode ? "opacity-40" : ""}`}
          title={coverMode ? t("studio.coverFileWorkspaceHint") : undefined}
        >
          <input
            type="checkbox"
            disabled={coverMode}
            checked={autoCreateWorkspaceFromGeneratedTitle}
            onChange={(e) => setAutoCreateWorkspaceFromGeneratedTitle(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-line/30 bg-white/5 text-accent focus:ring-accent/40"
          />
          <span>
            {t("studio.autoCreateWorkspaceLabel")}
          </span>
        </label>

        <GenerateButton
          onClick={() => {
            if (songIdea.length > styleMaxChars) {
              setShowStyleTooLongConfirm(true);
              return;
            }
            if (coverMode) {
              // Empty lyrics is a deliberate instrumental cover here, so the
              // empty-lyrics and vocal-gender confirms do not apply.
              void handleCoverSubmit();
              return;
            }
            if (!instrumental && !lyrics.trim()) {
              setShowEmptyLyricsConfirm(true);
              return;
            }
            if (!instrumental && vocalGender === "auto") {
              setShowVocalGenderConfirm(true);
            } else {
              onGenerate();
            }
          }}
          loading={isGenerating || coverStarting}
          disabled={coverMode ? !canGenerateCover : !canGenerate}
          label={coverMode ? t("studio.coverGenerateButton") : t("studio.generateTrackButton")}
          loadingLabel={t("studio.generating")}
          className="w-full py-3 text-sm tracking-wide"
        />

        {/* Validation hint when button is disabled */}
        {coverMode ? (
          (coverError || !canGenerateCover) && (
            <p className={`text-center text-sm ${coverError ? "text-red-400" : "text-red-400/60"}`}>
              {coverError || t("studio.coverGenerateHint")}
            </p>
          )
        ) : (
          !canGenerate && (
            <p className="text-center text-sm text-red-400/60">
              {Object.keys(selectedProviders).length === 0
                ? t("studio.selectProviderHint")
                : t("studio.describeStyleHint")}
            </p>
          )
        )}
      </div>
    </div>
  );
});
