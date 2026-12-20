"use client";

import { useCallback, useRef, useState } from "react";

type Props = {
  voiceId: string;
  phrase: string | null;
  onSubmitted: (voice: any) => void;
  onRegenerated: (voice: any) => void;
};

const ACCEPTED_AUDIO = "audio/mpeg,audio/mp3,audio/wav,audio/x-wav,.mp3,.wav";

/**
 * PoYo's Suno Voice flow needs a clean recording of a one-time phrase before
 * it will issue a reusable voice id. Shared by the from-track dialog and the
 * Studio voice picker (for manual uploads) so both go through the same step.
 */
export default function VoiceVerificationPanel({
  voiceId,
  phrase,
  onSubmitted,
  onRegenerated,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileSelected = useCallback(
    async (file: File) => {
      setError(null);
      setUploading(true);
      try {
        const formData = new FormData();
        formData.append("audio", file);
        const res = await fetch(`/api/voice/${voiceId}/verify`, {
          method: "POST",
          body: formData,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.voice) {
          setError(data?.error || "Could not submit the verification recording");
          return;
        }
        onSubmitted(data.voice);
      } catch {
        setError("Could not submit the verification recording");
      } finally {
        setUploading(false);
      }
    },
    [onSubmitted, voiceId]
  );

  const handleRegenerate = useCallback(async () => {
    setError(null);
    setRegenerating(true);
    try {
      const res = await fetch(`/api/voice/${voiceId}/regenerate`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.voice) {
        setError(data?.error || "Could not get a new verification phrase");
        return;
      }
      onRegenerated(data.voice);
    } catch {
      setError("Could not get a new verification phrase");
    } finally {
      setRegenerating(false);
    }
  }, [onRegenerated, voiceId]);

  if (!phrase) {
    return (
      <div className="mt-4 border border-line bg-black/20 p-3">
        <p className="text-xs text-ink-muted">Waiting for the verification phrase…</p>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/8">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-white/40" />
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3 border border-line bg-black/20 p-3">
      <div>
        <p className="text-[11px] font-medium uppercase tracking-wide text-ink-dim">
          Verification phrase
        </p>
        <p className="mt-1.5 border border-line bg-black/40 px-3 py-2 text-sm text-ink" data-testid="voice-verify-phrase">
          {phrase}
        </p>
      </div>
      <p className="text-xs text-ink-muted">
        Record yourself reading this phrase alone — no music or effects — then upload the MP3 or
        WAV recording here.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || regenerating}
          className="h-9 rounded-full bg-white px-3 text-xs font-medium text-black transition-colors hover:bg-accent-strong disabled:opacity-50"
        >
          {uploading ? "Uploading…" : "Upload recording"}
        </button>
        <button
          type="button"
          onClick={() => void handleRegenerate()}
          disabled={uploading || regenerating}
          className="h-9 rounded-full bg-white/8 px-3 text-xs font-medium text-ink-muted transition-colors hover:bg-white/14 disabled:opacity-50"
        >
          {regenerating ? "Getting new phrase…" : "New phrase"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          aria-label="Verification recording"
          accept={ACCEPTED_AUDIO}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFileSelected(file);
            e.target.value = "";
          }}
        />
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
