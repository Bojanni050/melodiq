"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Starts a Style Cover from a raw audio file, without the source having to be
 * a library track: a stem, an old recording, another provider's take.
 *
 * The dialog posts multipart form data to /api/tracks/cover-from-file, which
 * stores the file in S3, presigns it and hands it to APIMart's uploadCover.
 * Without lyrics the cover goes instrumental — a file has no words to fall
 * back on, and custom mode demands a prompt otherwise.
 *
 * Visual language and phase machine mirror CoverTrackDialog.
 */

interface CoverVoiceOption {
  id: string;
  name: string | null;
  personaId: string | null;
  status: string;
}

interface CoverDnaModelOption {
  id: string;
  name: string | null;
  modelId: string | null;
  status: string;
}

type Phase = "form" | "starting" | "done" | "error";

const MAX_TAGS_LENGTH = 200;
const MAX_LYRICS_LENGTH = 5000;
const ACCEPTED_TYPES = ".mp3,.wav,.flac,.ogg,.m4a,audio/*";

const SINGER_NONE = "";
const SINGER_VOICE_PREFIX = "voice:";
const SINGER_DNA_PREFIX = "dna:";

interface CoverFromFileDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called once the two cover takes have been submitted. */
  onStarted?: () => void;
}

export default function CoverFromFileDialog({ isOpen, onClose, onStarted }: CoverFromFileDialogProps) {
  const [phase, setPhase] = useState<Phase>("form");
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [singer, setSinger] = useState<string>(SINGER_NONE);
  const [voices, setVoices] = useState<CoverVoiceOption[]>([]);
  const [dnaModelOptions, setDnaModelOptions] = useState<CoverDnaModelOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tagsInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFile(null);
    setFileName("");
    setTitle("");
    setTags("");
    setLyrics("");
    setSinger(SINGER_NONE);
    setError(null);
    setPhase("form");

    // Only completed personas and models can sing; a pending clone has no
    // persona_id yet and a model still training has no model_id.
    let cancelled = false;
    Promise.all([
      fetch("/api/voice")
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch("/api/dna-model")
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([voiceData, modelData]) => {
      if (cancelled) return;
      if (voiceData?.voices) {
        setVoices(
          (voiceData.voices as CoverVoiceOption[]).filter(
            (voice) => voice.status === "completed" && voice.personaId
          )
        );
      }
      if (modelData?.models) {
        setDnaModelOptions(
          (modelData.models as CoverDnaModelOption[]).filter(
            (model) => model.status === "completed" && model.modelId
          )
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const pickFile = useCallback((picked: File | null) => {
    setFile(picked);
    setFileName(picked?.name ?? "");
    if (picked && !tags) {
      setTitle(picked.name.replace(/\.[^./\\]+$/, ""));
    }
  }, [tags]);

  const start = useCallback(async () => {
    if (!file) {
      fileInputRef.current?.focus();
      return;
    }
    const trimmedTags = tags.trim();
    if (!trimmedTags) {
      tagsInputRef.current?.focus();
      return;
    }

    const personaId = singer.startsWith(SINGER_VOICE_PREFIX) ? singer.slice(SINGER_VOICE_PREFIX.length) : "";
    const dnaModelId = singer.startsWith(SINGER_DNA_PREFIX) ? singer.slice(SINGER_DNA_PREFIX.length) : "";

    setPhase("starting");
    setError(null);

    try {
      const form = new FormData();
      form.append("file", file);
      form.append("tags", trimmedTags);
      form.append("lyrics", lyrics.trim());
      if (title.trim()) form.append("title", title.trim());
      if (personaId) form.append("personaId", personaId);
      if (dnaModelId) form.append("dnaModelId", dnaModelId);

      const res = await fetch("/api/tracks/cover-from-file", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not start the cover");
        setPhase("error");
        return;
      }
      setPhase("done");
      onStarted?.();
    } catch {
      setError("Could not start the cover");
      setPhase("error");
    }
  }, [file, lyrics, onStarted, singer, tags, title]);

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  if (!isOpen) return null;

  const fieldClass =
    "mt-1.5 w-full border border-line bg-black/30 px-3 py-2 text-sm text-ink placeholder:text-ink-dim focus:border-white/30 focus:outline-none";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={handleClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cover an audio file"
        className="relative w-full max-w-[460px] max-h-[90vh] overflow-y-auto border border-line bg-surface p-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold text-ink">Cover an audio file</h3>

        {phase === "form" && (
          <>
            <p className="mt-2 text-sm text-ink-muted">
              Any audio you have is re-sung in a style you describe. APIMart returns two takes, so both
              show up in your library once they finish. This is a new generation and uses quota.
            </p>

            <label className="mt-4 block text-xs font-medium text-ink-dim">
              Audio file <span className="font-normal">(MP3, WAV, FLAC, OGG or M4A, up to 8 minutes)</span>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_TYPES}
                onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                className={`${fieldClass} file:mr-3 file:border-0 file:bg-white/10 file:px-3 file:py-1 file:text-xs file:text-ink`}
              />
              {fileName && <span className="mt-1 block text-ink-muted">{fileName}</span>}
            </label>

            <label className="mt-3 block text-xs font-medium text-ink-dim">
              Title <span className="font-normal">(defaults to the file name)</span>
              <input
                type="text"
                value={title}
                maxLength={240}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Cover title"
                className={fieldClass}
              />
            </label>

            <label className="mt-3 block text-xs font-medium text-ink-dim">
              Style
              <input
                ref={tagsInputRef}
                type="text"
                value={tags}
                maxLength={MAX_TAGS_LENGTH}
                onChange={(e) => setTags(e.target.value)}
                placeholder="e.g. acoustic folk, fingerpicked guitar, close vocals"
                className={fieldClass}
              />
            </label>

            <label className="mt-3 block text-xs font-medium text-ink-dim">
              Lyrics <span className="font-normal">(optional; leaving this empty makes the cover instrumental)</span>
              <textarea
                value={lyrics}
                maxLength={MAX_LYRICS_LENGTH}
                onChange={(e) => setLyrics(e.target.value)}
                rows={5}
                className={`${fieldClass} resize-y font-mono text-xs`}
              />
            </label>

            {(voices.length > 0 || dnaModelOptions.length > 0) && (
              <label className="mt-3 block text-xs font-medium text-ink-dim">
                Singer
                <select
                  value={singer}
                  onChange={(e) => setSinger(e.target.value)}
                  className={fieldClass}
                >
                  <option value={SINGER_NONE}>Default voice for this style</option>
                  {voices.length > 0 && (
                    <optgroup label="Cloned voices">
                      {voices.map((voice) => (
                        <option key={voice.id} value={`${SINGER_VOICE_PREFIX}${voice.personaId ?? ""}`}>
                          {voice.name?.trim() || "Untitled voice"}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {dnaModelOptions.length > 0 && (
                    <optgroup label="DNA models">
                      {dnaModelOptions.map((model) => (
                        <option key={model.id} value={`${SINGER_DNA_PREFIX}${model.id}`}>
                          {model.name?.trim() || "Untitled model"}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
            )}
          </>
        )}

        {phase === "starting" && (
          <p className="mt-2 text-sm text-ink-muted">Uploading and submitting the cover…</p>
        )}

        {phase === "done" && (
          <p className="mt-2 text-sm text-ink-muted">
            Two covers are generating. They appear in your library when they are done — usually within
            a few minutes.
          </p>
        )}

        {phase === "error" && <p className="mt-2 text-sm text-red-400">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          {phase === "form" ? (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="h-10 rounded-full bg-white/8 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/14"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void start()}
                disabled={!file || !tags.trim()}
                className="h-10 rounded-full bg-white px-4 text-sm font-medium text-black transition-colors hover:bg-accent-strong disabled:opacity-50"
              >
                Start cover
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleClose}
              className="h-10 rounded-full bg-white/8 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/14"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
