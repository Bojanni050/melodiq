"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Only the fields the dialog needs, so the player's snapshot works as well as a
 * full library row.
 */
export interface CoverSourceTrack {
  id: string;
  title?: string | null;
  lyrics?: string | null;
  instrumental?: boolean | null;
}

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
// Encoded "who sings this": empty means nobody in particular. One control
// instead of two keeps APIMart's mutual exclusion out of the user's way.
const SINGER_NONE = "";
const SINGER_VOICE_PREFIX = "voice:";
const SINGER_DNA_PREFIX = "dna:";

interface CoverTrackDialogProps {
  isOpen: boolean;
  onClose: () => void;
  track: CoverSourceTrack;
  /** Called once the two cover takes have been submitted. */
  onStarted?: () => void;
}

/**
 * Re-sings a finished APIMart track in another style.
 *
 * The lyrics default to the source track's own words — that is what makes it a
 * cover instead of a new song — but they stay editable, because a cover in a
 * different genre often wants small changes. Emptying the field leaves the
 * words to the model.
 *
 * A cloned voice can sing the cover; APIMart's cover endpoint accepts a
 * `persona_id` in custom mode, which is exactly the combination the inspiration
 * endpoint cannot do. A DNA model can sing it instead (`custom_model_id`), and
 * because APIMart rejects both at once the two are a single Singer choice here.
 */
export default function CoverTrackDialog({ isOpen, onClose, track, onStarted }: CoverTrackDialogProps) {
  const [phase, setPhase] = useState<Phase>("form");
  const [tags, setTags] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [singer, setSinger] = useState<string>(SINGER_NONE);
  const [voices, setVoices] = useState<CoverVoiceOption[]>([]);
  const [dnaModelOptions, setDnaModelOptions] = useState<CoverDnaModelOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const tagsInputRef = useRef<HTMLInputElement>(null);
  // The form resets once per opening, not on every re-render.
  const openedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (openedForRef.current === track.id) return;
    openedForRef.current = track.id;
    setTags("");
    setLyrics(track.lyrics ?? "");
    setSinger(SINGER_NONE);
    setError(null);
    setPhase("form");
    tagsInputRef.current?.focus();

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
  }, [isOpen, track.id, track.lyrics]);

  const start = useCallback(async () => {
    const trimmedTags = tags.trim();
    if (!trimmedTags) {
      tagsInputRef.current?.focus();
      return;
    }

    const personaId = singer.startsWith(SINGER_VOICE_PREFIX)
      ? singer.slice(SINGER_VOICE_PREFIX.length)
      : "";
    const dnaModelId = singer.startsWith(SINGER_DNA_PREFIX)
      ? singer.slice(SINGER_DNA_PREFIX.length)
      : "";

    setPhase("starting");
    setError(null);

    try {
      const res = await fetch(`/api/tracks/${track.id}/style-cover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tags: trimmedTags,
          lyrics: lyrics.trim(),
          personaId: personaId || undefined,
          dnaModelId: dnaModelId || undefined,
        }),
      });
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
  }, [lyrics, onStarted, singer, tags, track.id]);

  const handleClose = useCallback(() => {
    openedForRef.current = null;
    onClose();
  }, [onClose]);

  if (!isOpen) return null;

  const trackTitle = track.title?.trim() || "Untitled";
  const fieldClass =
    "mt-1.5 w-full border border-line bg-black/30 px-3 py-2 text-sm text-ink placeholder:text-ink-dim focus:border-white/30 focus:outline-none";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={handleClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cover this track"
        className="relative w-full max-w-[460px] border border-line bg-surface p-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold text-ink">Cover this track</h3>

        {phase === "form" && (
          <>
            <p className="mt-2 text-sm text-ink-muted">
              &ldquo;{trackTitle}&rdquo; is re-sung in a style you describe. APIMart returns two
              takes, so both show up in your library once they finish. This is a new generation and
              uses quota.
            </p>

            <label className="mt-4 block text-xs font-medium text-ink-dim">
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
              Lyrics <span className="font-normal">(prefilled from the source; empty lets the model write its own)</span>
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
          <p className="mt-2 text-sm text-ink-muted">Submitting the cover…</p>
        )}

        {phase === "done" && (
          <p className="mt-2 text-sm text-ink-muted">
            Two covers of &ldquo;{trackTitle}&rdquo; are generating. They appear in your library when
            they are done — usually within a few minutes.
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
                disabled={!tags.trim()}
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
