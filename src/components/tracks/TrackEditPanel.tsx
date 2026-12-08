"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { TrackItem } from "./types";
import { useUserStore } from "@/lib/store";
import InfluenceSlider from "@/components/ui/InfluenceSlider";
import StopSlider from "@/components/ui/StopSlider";
import SectionReplaceEditor from "./SectionReplaceEditor";
import {
  UPLOAD_PROVIDERS,
  UPLOAD_PROVIDER_MODELS,
  isSunoV6Model,
  MOZART_CREATIVE_VARIATION_STOPS,
  MOZART_LYRICS_STRENGTH_STOPS,
  MOZART_PROMPT_STRENGTH_STOPS,
  MOZART_VOCAL_GENDERS,
  isMozartVocalGender,
  type MozartVocalGender,
} from "@/components/library/types";

// The edit panel and the upload panel describe the same provenance, so they
// share one list. Keeping a local copy is what let them drift apart before.

interface ParsedAudioDna {
  tempo?: number; key?: string; energy?: number; loudness?: number;
  atmosphereTags?: string[]; lyricsScore?: number; lyricsNotes?: string;
  compositionScore?: number; compositionNotes?: string;
}

function parseAudioDna(track: TrackItem): ParsedAudioDna | null {
  if (!track.audioDna) return null;
  try { return JSON.parse(track.audioDna) as ParsedAudioDna; }
  catch { return null; }
}

function knownTrackDna(track: TrackItem): string {
  if (track.trackDna?.trim()) return track.trackDna;
  const dna = parseAudioDna(track);
  if (!dna) return "";
  return [
    dna.tempo != null ? `${dna.tempo} BPM` : "",
    dna.key ? `Key: ${dna.key}` : "",
    dna.energy != null ? `Energy: ${dna.energy}%` : "",
    dna.loudness != null ? `Loudness: ${dna.loudness.toFixed(1)} LUFS` : "",
    dna.atmosphereTags?.length ? `Atmosphere: ${dna.atmosphereTags.join(", ")}` : "",
    dna.lyricsScore != null ? `Lyrics score: ${dna.lyricsScore.toFixed(1)}/10${dna.lyricsNotes ? ` — ${dna.lyricsNotes}` : ""}` : "",
    dna.compositionScore != null ? `Composition: ${dna.compositionScore.toFixed(1)}/10${dna.compositionNotes ? ` — ${dna.compositionNotes}` : ""}` : "",
  ].filter(Boolean).join("\n");
}

function AutocompleteInput({
  value,
  onChange,
  placeholder,
  suggestions,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  suggestions: string[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    return suggestions.filter((s) => s.toLowerCase().includes(q) && s !== value);
  }, [value, suggestions]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        autoComplete="off"
        className={className}
      />
      {open && filtered.length > 0 && (
        <ul className="absolute z-50 mt-1 w-full  border border-line bg-surface shadow-lg overflow-hidden">
          {filtered.map((s) => (
            <li key={s}>
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); onChange(s); setOpen(false); }}
                className="w-full px-3 py-2 text-left text-sm text-ink-muted hover:bg-white/10 transition-colors"
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SliderWithInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  const display = value ?? 50;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <label className="text-xs text-ink-muted">{label}</label>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={1}
            max={100}
            value={value ?? ""}
            placeholder="—"
            onChange={(e) => {
              if (e.target.value === "") { onChange(50); return; }
              const n = parseInt(e.target.value, 10);
              if (!isNaN(n)) onChange(Math.min(100, Math.max(1, n)));
            }}
            className="w-12  border border-line bg-surface px-2 py-0.5 text-center text-xs text-ink outline-none focus:border-line/25 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span className="text-xs text-ink-dim">%</span>
        </div>
      </div>
      <input
        type="range"
        min={1}
        max={100}
        value={display}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        className="w-full h-1.5 cursor-pointer appearance-none rounded-full bg-white/10 accent-accent"
      />
    </div>
  );
}

interface TrackEditPanelProps {
  track: TrackItem;
  onClose: () => void;
  onSaved: (updated: TrackItem) => void;
  knownArtistNames?: string[];
  knownComposerNames?: string[];
  knownWriterNames?: string[];
}

export default function TrackEditPanel({ track, onClose, onSaved, knownArtistNames = [], knownComposerNames = [], knownWriterNames = [] }: TrackEditPanelProps) {
  const user = useUserStore((state) => state.user);

  const mergedArtistNames = useMemo(() => {
    const names = new Set<string>(knownArtistNames);
    if (user?.artistAlias) names.add(user.artistAlias);
    (user?.artistAliases ?? []).forEach((a) => { if (a) names.add(a); });
    return Array.from(names).sort();
  }, [knownArtistNames, user]);

  const mergedComposerNames = useMemo(() => {
    const names = new Set<string>(knownComposerNames);
    if (user?.composerAlias) names.add(user.composerAlias);
    return Array.from(names).sort();
  }, [knownComposerNames, user]);

  const mergedWriterNames = useMemo(() => {
    const names = new Set<string>(knownWriterNames);
    if (user?.writerAlias) names.add(user.writerAlias);
    return Array.from(names).sort();
  }, [knownWriterNames, user]);

  // The track list omits some columns that only the edit panel reads (the
  // trackDna body, and on some surfaces the Suno/Melody Genie provenance), so
  // hydrate the full row once on open. Without this a save would round-trip
  // defaults over the values recorded at upload/generation.
  const [storedTrackDna, setStoredTrackDna] = useState<string | null>(track.trackDna ?? null);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/tracks/${track.id}`);
        if (!res.ok || !active) return;
        const full = await res.json();
        if (!active) return;
        if (track.trackDna == null) setStoredTrackDna(full?.trackDna ?? null);
        if (typeof full?.providerModel === "string" && full.providerModel) {
          setProviderModel(full.providerModel);
        }
        setSunoStyleInfluence(typeof full?.sunoStyleInfluence === "number" ? full.sunoStyleInfluence : 50);
        setSunoWeirdness(typeof full?.sunoWeirdness === "number" ? full.sunoWeirdness : 50);
        setSunoVariety(typeof full?.sunoVariety === "string" ? full.sunoVariety : "off");
        setSunoMaxMode(full?.sunoMaxMode === true);
        setSunoAudioFormat(typeof full?.sunoAudioFormat === "string" ? full.sunoAudioFormat : "mp3");
        setMelodyGenieArtistInfluence(typeof full?.melodyGenieArtistInfluence === "string" ? full.melodyGenieArtistInfluence : "");
        setMelodyGenieAdditions(typeof full?.melodyGenieAdditions === "string" ? full.melodyGenieAdditions : "");
        setMelodyGenieStyleInfluence(typeof full?.melodyGenieStyleInfluence === "number" ? full.melodyGenieStyleInfluence : 50);
        setMelodyGenieDnaInfluence(full?.melodyGenieDnaInfluence === true);
        setMozartPromptStrength(typeof full?.mozartPromptStrength === "number" ? full.mozartPromptStrength : 50);
        setMozartLyricsStrength(typeof full?.mozartLyricsStrength === "number" ? full.mozartLyricsStrength : 50);
        setMozartCreativeVariation(typeof full?.mozartCreativeVariation === "number" ? full.mozartCreativeVariation : 50);
        setMozartVocalGender(isMozartVocalGender(full?.mozartVocalGender) ? full.mozartVocalGender : "auto");
      } catch (error) {
        console.error("Failed to load track details:", error);
      }
    })();
    return () => { active = false; };
  }, [track.id, track.trackDna]);

  const [title, setTitle] = useState(track.title ?? "");
  const [artistName, setArtistName] = useState(track.artistName ?? user?.artistAlias ?? "");
  const [composerName, setComposerName] = useState(track.composerName ?? user?.composerAlias ?? "");
  const [writerName, setWriterName] = useState(track.writerName ?? user?.writerAlias ?? "");
  const [provider, setProvider] = useState(track.provider ?? "upload");
  const [providerModel, setProviderModel] = useState(track.providerModel ?? "manual-upload");
  const [language, setLanguage] = useState(track.language ?? "");
  const [instrumental, setInstrumental] = useState(track.instrumental ?? false);
  const [isCollaboration, setIsCollaboration] = useState(track.isCollaboration ?? false);
  const [prompt, setPrompt] = useState(track.prompt ?? "");
  const [lyrics, setLyrics] = useState(track.lyrics ?? "");
  const [sunoStyleInfluence, setSunoStyleInfluence] = useState<number | null>(track.sunoStyleInfluence ?? 50);
  const [sunoWeirdness, setSunoWeirdness] = useState<number | null>(track.sunoWeirdness ?? 50);
  const [sunoVariety, setSunoVariety] = useState<string | null>(track.sunoVariety ?? "off");
  const [sunoMaxMode, setSunoMaxMode] = useState<boolean>(track.sunoMaxMode ?? false);
  const [sunoAudioFormat, setSunoAudioFormat] = useState<string | null>(track.sunoAudioFormat ?? "mp3");
  const [melodyGenieArtistInfluence, setMelodyGenieArtistInfluence] = useState<string>(track.melodyGenieArtistInfluence ?? "");
  const [melodyGenieAdditions, setMelodyGenieAdditions] = useState<string>(track.melodyGenieAdditions ?? "");
  const [melodyGenieStyleInfluence, setMelodyGenieStyleInfluence] = useState<number>(track.melodyGenieStyleInfluence ?? 50);
  const [melodyGenieDnaInfluence, setMelodyGenieDnaInfluence] = useState<boolean>(track.melodyGenieDnaInfluence ?? false);
  const [mozartPromptStrength, setMozartPromptStrength] = useState<number>(track.mozartPromptStrength ?? 50);
  const [mozartLyricsStrength, setMozartLyricsStrength] = useState<number>(track.mozartLyricsStrength ?? 50);
  const [mozartCreativeVariation, setMozartCreativeVariation] = useState<number>(track.mozartCreativeVariation ?? 50);
  const [mozartVocalGender, setMozartVocalGender] = useState<MozartVocalGender>(
    isMozartVocalGender(track.mozartVocalGender) ? track.mozartVocalGender : "auto",
  );
  const [releaseStatus, setReleaseStatus] = useState(track.releaseStatus ?? "concept");
  const [publishDate, setPublishDate] = useState(track.publishDate ? track.publishDate.slice(0, 10) : "");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);

  const parsedAudioDna = useMemo(() => parseAudioDna(track), [track]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleCoverFileChange(file: File | null) {
    setCoverFile(file);
    if (coverPreview) URL.revokeObjectURL(coverPreview);
    setCoverPreview(file ? URL.createObjectURL(file) : null);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      if (coverFile) {
        const fd = new FormData();
        fd.append("cover", coverFile);
        const coverRes = await fetch(`/api/tracks/${track.id}/cover`, { method: "POST", body: fd });
        if (!coverRes.ok) {
          const payload = await coverRes.json().catch(() => null);
          throw new Error(payload?.error ?? "Cover upload failed");
        }
      }

      const modelsForProvider = UPLOAD_PROVIDER_MODELS[provider];
      const savedProviderModel = modelsForProvider
        && !modelsForProvider.some((m) => m.value === providerModel)
        ? modelsForProvider[0].value
        : (providerModel.trim() || "manual-upload");
      const isSunoV6 = provider === "suno" && isSunoV6Model(savedProviderModel);

      const body: Record<string, unknown> = {
        title: title.trim() || null,
        artistName: artistName.trim() || null,
        composerName: composerName.trim() || null,
        writerName: writerName.trim() || null,
        provider: provider.trim() || "upload",
        providerModel: savedProviderModel,
        language: language.trim() || null,
        instrumental,
        isCollaboration,
        prompt: prompt.trim(),
        lyrics: instrumental ? null : (lyrics.trim() || null),
        sunoStyleInfluence: provider === "suno" ? sunoStyleInfluence : null,
        sunoWeirdness: provider === "suno" ? sunoWeirdness : null,
        sunoVariety: isSunoV6 ? sunoVariety : null,
        sunoMaxMode: isSunoV6 ? sunoMaxMode : false,
        sunoAudioFormat: isSunoV6 ? sunoAudioFormat : null,
        melodyGenieArtistInfluence: provider === "melodygenie" ? (melodyGenieArtistInfluence.trim() || null) : null,
        melodyGenieAdditions: provider === "melodygenie" ? (melodyGenieAdditions.trim() || null) : null,
        melodyGenieStyleInfluence: provider === "melodygenie" ? melodyGenieStyleInfluence : null,
        melodyGenieDnaInfluence: provider === "melodygenie" ? melodyGenieDnaInfluence : false,
        mozartPromptStrength: provider === "mozart" ? mozartPromptStrength : null,
        mozartLyricsStrength: provider === "mozart" && !instrumental ? mozartLyricsStrength : null,
        mozartCreativeVariation: provider === "mozart" ? mozartCreativeVariation : null,
        mozartVocalGender: provider === "mozart" && !instrumental ? mozartVocalGender : null,
        releaseStatus,
        publishDate: publishDate ? new Date(publishDate).toISOString() : null,
        trackDna: knownTrackDna({ ...track, trackDna: storedTrackDna }).trim() || null,
      };

      const res = await fetch(`/api/tracks/${track.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(payload?.error ?? `Save failed (${res.status})`);
      }

      const updated = await res.json();
      if (coverFile) {
        const ts = Date.now();
        updated.coverUrl = `/api/tracks/${track.id}/cover?t=${ts}`;
        window.dispatchEvent(new CustomEvent("melodiq:cover-regenerated", { detail: { trackIds: [track.id], ts } }));
      }
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  const knownProvider = UPLOAD_PROVIDERS.some((p) => p.value === provider);
  const providerModels = UPLOAD_PROVIDER_MODELS[provider];

  return (
    <div className="fixed inset-0 z-70">
      <button
        type="button"
        aria-label="Close edit panel"
        onClick={onClose}
        className="absolute inset-0 bg-black/55 backdrop-blur-[1px]"
      />

      <aside className="absolute right-0 top-0 h-[calc(100vh-var(--player-height)-var(--non-admin-header-height,0px))] w-full max-w-120 border-l border-line bg-canvas shadow-[0_24px_80px_rgba(0,0,0,0.45)] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 shrink-0">
          <div>
            <h3 className="text-lg font-semibold">Edit Track Details</h3>
            <p className="text-sm text-ink-dim mt-0.5 truncate max-w-[260px]">
              {track.title ?? track.prompt.substring(0, 60)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-ink-muted transition-colors hover:bg-white/10 hover:text-ink"
            aria-label="Close"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Fields */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Title */}
          <div className="space-y-1">
            <label className="text-sm text-ink-muted">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Track title"
              className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
            />
          </div>

          {/* Release status + Publish date side by side */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Release Status</label>
              <select
                value={releaseStatus}
                onChange={(e) => setReleaseStatus(e.target.value)}
                className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
              >
                <option value="concept">Concept</option>
                <option value="published">Published</option>
                <option value="unpublished">Unpublished</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Publish Date</label>
              <input
                type="date"
                value={publishDate}
                onChange={(e) => setPublishDate(e.target.value)}
                className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25 [color-scheme:dark]"
              />
            </div>
          </div>

          {/* Cover art */}
          <div className="space-y-1">
            <label className="text-sm text-ink-muted">Cover art</label>
            <div className="flex items-center gap-3">
              <div className="h-14 w-14 shrink-0 overflow-hidden  bg-white/8 flex items-center justify-center">
                {coverPreview ? (
                  <img src={coverPreview} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                ) : track.coverUrl ? (
                  <img src={track.coverUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                ) : (
                  <svg className="w-5 h-5 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                )}
              </div>
              <div className="flex gap-2">
                <label
                  htmlFor="edit-cover-input"
                  className="cursor-pointer  border border-line bg-white/5 px-3 py-1.5 text-sm text-ink-muted hover:bg-white/10 hover:text-ink-muted transition-colors"
                >
                  {coverFile ? "Change" : "Upload image"}
                </label>
                <input
                  id="edit-cover-input"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleCoverFileChange(e.target.files?.[0] ?? null)}
                />
                {coverFile && (
                  <button
                    type="button"
                    onClick={() => handleCoverFileChange(null)}
                    className=" border border-line bg-white/5 px-3 py-1.5 text-sm text-ink-dim hover:text-ink-muted transition-colors"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Artist + Composer + Written By side by side */}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Artist</label>
              <AutocompleteInput
                value={artistName}
                onChange={setArtistName}
                placeholder="Artist name"
                suggestions={mergedArtistNames}
                className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Composer</label>
              <AutocompleteInput
                value={composerName}
                onChange={setComposerName}
                placeholder="Composer name"
                suggestions={mergedComposerNames}
                className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Written By</label>
              <AutocompleteInput
                value={writerName}
                onChange={setWriterName}
                placeholder="Lyrics writer"
                suggestions={mergedWriterNames}
                className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
              />
            </div>
          </div>

          {/* Source + Language side by side */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Source</label>
              <select
                value={knownProvider ? provider : "__custom__"}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "__custom__") return;
                  const models = UPLOAD_PROVIDER_MODELS[v];
                  setProvider(v);
                  setProviderModel(models ? models[0].value : "manual-upload");
                }}
                className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
              >
                {UPLOAD_PROVIDERS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
                {!knownProvider && (
                  <option value="__custom__">{provider}</option>
                )}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Language</label>
              <input
                type="text"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="e.g. English"
                className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
              />
            </div>
          </div>

          {/* Model / version for the chosen source (Suno v3.5–v6, Mureka V6–V9.5) */}
          {providerModels && (
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Version</label>
              <select
                value={providerModels.some((m) => m.value === providerModel) ? providerModel : providerModels[0].value}
                onChange={(e) => setProviderModel(e.target.value)}
                className="h-9 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
              >
                {providerModels.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
          )}

          {/* Suno sliders */}
          {provider === "suno" && (
            <div className="space-y-3  border border-line bg-white/3 px-3 py-3">
              <SliderWithInput
                label="Style Influence"
                value={sunoStyleInfluence}
                onChange={setSunoStyleInfluence}
              />
              <SliderWithInput
                label="Weirdness"
                value={sunoWeirdness}
                onChange={setSunoWeirdness}
              />
            </div>
          )}

          {/* Suno v6 extra options — same fields the upload panel records */}
          {provider === "suno" && isSunoV6Model(providerModel) && (
            <div className="space-y-3  border border-line bg-white/3 px-3 py-3">
              <div>
                <label className="block text-sm text-ink-muted mb-2">Style Variety</label>
                <div className="flex flex-wrap gap-1.5">
                  {(["off", "normal", "high", "extra", "max"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setSunoVariety(v)}
                      className={`px-2.5 py-1 text-xs font-medium transition-colors border ${sunoVariety === v ? "border-violet-400/40 bg-violet-500/40 text-violet-200" : "border-line bg-white/5 text-ink-dim hover:bg-white/10"}`}
                    >
                      {v.charAt(0).toUpperCase() + v.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-ink-muted">Max Mode</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={sunoMaxMode}
                  onClick={() => setSunoMaxMode((v) => !v)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${sunoMaxMode ? "bg-violet-500" : "bg-white/15"}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${sunoMaxMode ? "translate-x-4" : "translate-x-0"}`} />
                </button>
              </div>
              <div>
                <label className="block text-sm text-ink-muted mb-2">Audio Format</label>
                <div className="flex gap-1.5">
                  {(["mp3", "m4a", "wav"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setSunoAudioFormat(fmt)}
                      className={`flex-1 py-1.5 text-xs font-medium uppercase tracking-wide transition-colors border ${sunoAudioFormat === fmt ? "border-violet-400/40 bg-violet-500/40 text-violet-200" : "border-line bg-white/5 text-ink-dim hover:bg-white/10"}`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Melody Genie settings */}
          {provider === "melodygenie" && (
            <div className="space-y-3  border border-line bg-white/3 px-3 py-3">
              <div className="space-y-1">
                <label htmlFor="track-edit-genie-artist" className="text-xs text-ink-muted">Artist Influence</label>
                <input
                  id="track-edit-genie-artist"
                  type="text"
                  value={melodyGenieArtistInfluence}
                  onChange={(e) => setMelodyGenieArtistInfluence(e.target.value)}
                  placeholder="e.g. Billie Eilish"
                  className="h-8 w-full  border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-line/25"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="track-edit-genie-additions" className="text-xs text-ink-muted">Additions</label>
                <textarea
                  id="track-edit-genie-additions"
                  value={melodyGenieAdditions}
                  onChange={(e) => setMelodyGenieAdditions(e.target.value)}
                  rows={2}
                  placeholder="Extra elements added to the generation"
                  className="w-full  border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-line/25 resize-none"
                />
              </div>
              <InfluenceSlider
                id="track-edit-genie-style"
                label="Style Influence"
                value={melodyGenieStyleInfluence}
                onChange={setMelodyGenieStyleInfluence}
                leftLabel="Freer"
                rightLabel="Exactly their sound"
              />
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-ink">Influence with my DNA</p>
                  <p className="text-xs text-ink-dim">Your DNA profile steered this generation</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={melodyGenieDnaInfluence}
                  onClick={() => setMelodyGenieDnaInfluence((v) => !v)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${melodyGenieDnaInfluence ? "bg-emerald-400" : "bg-white/15"}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${melodyGenieDnaInfluence ? "translate-x-4" : "translate-x-0"}`} />
                </button>
              </div>
            </div>
          )}

          {/* Mozart AI settings — recorded provenance, five-stop sliders */}
          {provider === "mozart" && (
            <div className="space-y-3 border border-line bg-white/3 px-3 py-3">
              <StopSlider
                label="Prompt strength"
                value={mozartPromptStrength}
                stops={MOZART_PROMPT_STRENGTH_STOPS}
                onChange={setMozartPromptStrength}
              />
              <StopSlider
                label="Lyrics strength"
                value={mozartLyricsStrength}
                stops={MOZART_LYRICS_STRENGTH_STOPS}
                onChange={setMozartLyricsStrength}
                disabled={instrumental}
              />
              <StopSlider
                label="Creative variation"
                value={mozartCreativeVariation}
                stops={MOZART_CREATIVE_VARIATION_STOPS}
                onChange={setMozartCreativeVariation}
              />
              <div>
                <label className="block text-xs text-ink-muted mb-2">Vocal gender</label>
                <div className="flex flex-wrap gap-1.5">
                  {MOZART_VOCAL_GENDERS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      disabled={instrumental}
                      onClick={() => setMozartVocalGender(v)}
                      className={`px-2.5 py-1 text-xs font-medium transition-colors border disabled:opacity-50 ${mozartVocalGender === v ? "border-violet-400/40 bg-violet-500/40 text-violet-200" : "border-line bg-white/5 text-ink-dim hover:bg-white/10"}`}
                    >
                      {v.charAt(0).toUpperCase() + v.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Instrumental toggle */}
          <div className="flex items-center justify-between  border border-line bg-white/4 px-4 py-2.5">
            <div>
              <p className="text-sm font-medium text-ink">Instrumental</p>
              <p className="text-xs text-ink-dim">No vocals / lyrics</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={instrumental}
              onClick={() => setInstrumental((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${instrumental ? "bg-accent" : "bg-white/15"}`}
            >
              <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${instrumental ? "translate-x-5" : "translate-x-0"}`} />
            </button>
          </div>

          {/* Collaboration toggle */}
          <div className="flex items-center justify-between  border border-line bg-white/4 px-4 py-2.5">
            <div>
              <p className="text-sm font-medium text-ink">This is a collaboration</p>
              <p className="text-xs text-ink-dim">Made together with another artist</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isCollaboration}
              onClick={() => setIsCollaboration((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${isCollaboration ? "bg-accent" : "bg-white/15"}`}
            >
              <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${isCollaboration ? "translate-x-5" : "translate-x-0"}`} />
            </button>
          </div>

          {/* Prompt */}
          <div className="space-y-1">
            <label className="text-sm text-ink-muted">Prompt / Style</label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={4}
              placeholder="Style, mood, genre..."
              className="w-full  border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-line/25 resize-none"
            />
          </div>

          {/* Lyrics */}
          {!instrumental && (
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Lyrics</label>
              <textarea
                value={lyrics}
                onChange={(e) => setLyrics(e.target.value)}
                rows={8}
                placeholder="Paste lyrics here..."
                className="w-full  border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-line/25 resize-none"
              />
            </div>
          )}

          {/* Section replace (Suno replace-music via APIMart) */}
          {provider === "apimart" && !!track.jobId && (
            <div className="space-y-1">
              <label className="text-sm text-ink-muted">Replace a section</label>
              <SectionReplaceEditor track={track} onSubmitted={() => {}} />
            </div>
          )}

          {/* Track DNA — read-only structured display */}
          <div className="relative space-y-3 overflow-hidden  border border-line bg-white/[0.03] p-4">
            {/* Subtle DNA helix background */}
            <div
              className="pointer-events-none absolute inset-0 scale-110 bg-cover bg-center opacity-[0.12] blur-sm"
              style={{ backgroundImage: "url(/images/track-dna-helix.png)" }}
            />
            <div className="relative space-y-3">
            <h4 className="text-sm font-semibold text-ink">Track DNA</h4>

            {/* Audio facts */}
            {parsedAudioDna && (parsedAudioDna.tempo != null || parsedAudioDna.key != null || parsedAudioDna.energy != null || parsedAudioDna.loudness != null) && (
              <div className="grid grid-cols-2 gap-3">
                {parsedAudioDna.tempo != null && (
                  <div className="space-y-0.5">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-ink-dim">Tempo</div>
                    <div className="text-sm font-medium text-ink">{parsedAudioDna.tempo} BPM</div>
                  </div>
                )}
                {parsedAudioDna.key != null && (
                  <div className="space-y-0.5">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-ink-dim">Key</div>
                    <div className="text-sm font-medium text-ink">{parsedAudioDna.key}</div>
                  </div>
                )}
                {parsedAudioDna.energy != null && (
                  <div className="space-y-0.5">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-ink-dim">Energy</div>
                    <div className="text-sm font-medium text-ink">{parsedAudioDna.energy}%</div>
                  </div>
                )}
                {parsedAudioDna.loudness != null && (
                  <div className="space-y-0.5">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-ink-dim">Loudness</div>
                    <div className="text-sm font-medium text-ink">{parsedAudioDna.loudness.toFixed(1)} LUFS</div>
                  </div>
                )}
              </div>
            )}

            {/* Atmosphere tags */}
            {parsedAudioDna?.atmosphereTags && parsedAudioDna.atmosphereTags.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] uppercase tracking-[0.12em] text-ink-dim">Atmosphere</div>
                <div className="flex flex-wrap gap-1.5">
                  {parsedAudioDna.atmosphereTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-line bg-white/[0.06] px-2.5 py-1 text-xs text-ink-muted"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Lyrics score */}
            {parsedAudioDna?.lyricsScore != null && (
              <div className="space-y-1 border-t border-line pt-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-ink">Lyrics score</span>
                  <span className="text-ink-dim">{parsedAudioDna.lyricsScore.toFixed(1)}/10</span>
                </div>
                {parsedAudioDna.lyricsNotes && (
                  <p className="text-sm text-ink-dim">{parsedAudioDna.lyricsNotes}</p>
                )}
              </div>
            )}

            {/* Fallback when no DNA data at all */}
            {!parsedAudioDna && (
              <p className="text-sm text-ink-dim">Track DNA is still being analysed…</p>
            )}
            </div>
          </div>

          {error && (
            <p className="text-sm text-red-400">⚠ {error}</p>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-line px-5 py-4 shrink-0 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-full border border-line px-4 text-sm text-ink-muted hover:text-ink transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-9 rounded-full bg-white px-5 text-sm font-medium text-black hover:bg-accent-strong disabled:opacity-60 transition-colors"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </aside>
    </div>
  );
}
