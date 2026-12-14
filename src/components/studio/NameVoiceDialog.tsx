"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/hooks/useT";

const MAX_NAME_LENGTH = 120;

interface VoiceTarget {
  id: string;
  name: string | null;
  /** Melody DNA's "this clone is my own voice" mark. */
  isOwnVoice?: boolean;
}

interface NameVoiceDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** The voice being (re)named — null while no completed voice exists. */
  voice: VoiceTarget | null;
  /** Receives the updated voice row so the caller can refresh its list. */
  onSaved: (voice: VoiceTarget) => void;
}

/**
 * Names or renames a cloned voice from the Studio — the fallback for voices
 * that were left unnamed when they were created (e.g. "Skip for now" in the
 * track's Create Voice dialog, or a direct Studio upload).
 *
 * It also carries the "my own voice" mark, because that is the same decision
 * as the name: which clone of the library is the user. Melody DNA reads the
 * mark to tell "your own voice" from a clone of someone else, and the API
 * enforces a single marked clone per account.
 *
 * Name and mark only patch the local row; APIMart keeps its own persona id.
 */
export default function NameVoiceDialog({ isOpen, onClose, voice, onSaved }: NameVoiceDialogProps) {
  const t = useT();
  const [name, setName] = useState("");
  const [ownVoice, setOwnVoice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Prefill on every opening so renaming starts from the current label and
  // the checkbox mirrors the stored mark instead of resetting it.
  useEffect(() => {
    if (!isOpen) return;
    setName(voice?.name ?? "");
    setOwnVoice(Boolean(voice?.isOwnVoice));
    setError(null);
    nameInputRef.current?.focus();
  }, [isOpen, voice]);

  const handleSave = useCallback(async () => {
    if (!voice) return;
    const trimmed = name.trim();
    if (!trimmed) {
      nameInputRef.current?.focus();
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/voice/${voice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, isOwnVoice: ownVoice }),
      });
      const data = await res.json();
      if (!res.ok || !data.voice) {
        setError(data.error || t("studio.nameVoiceFailed"));
        return;
      }
      onSaved(data.voice);
      onClose();
    } catch {
      setError(t("studio.nameVoiceFailed"));
    } finally {
      setSaving(false);
    }
  }, [name, onClose, onSaved, ownVoice, t, voice]);

  if (!isOpen || !voice) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("studio.nameVoiceTitle")}
        className="relative w-full max-w-[420px] border border-line bg-surface p-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold text-ink">{t("studio.nameVoiceTitle")}</h3>
        <p className="mt-2 text-sm text-ink-muted">{t("studio.voiceNameHint")}</p>

        <input
          ref={nameInputRef}
          type="text"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleSave();
          }}
          placeholder={t("studio.voiceNamePlaceholder")}
          aria-label={t("studio.voiceNameLabel")}
          className="mt-4 w-full border border-line bg-black/30 px-3 py-2 text-sm text-ink placeholder:text-ink-dim focus:border-white/30 focus:outline-none"
        />

        <label className="mt-3 flex items-start gap-2.5 text-sm text-ink-muted">
          <input
            type="checkbox"
            checked={ownVoice}
            onChange={(e) => setOwnVoice(e.target.checked)}
            aria-label={t("studio.voiceOwnVoiceLabel")}
            className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
          />
          <span>
            {t("studio.voiceOwnVoiceLabel")}
            <span className="mt-0.5 block text-xs text-ink-dim">
              {t("studio.voiceOwnVoiceHint")}
            </span>
          </span>
        </label>

        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-full bg-white/8 px-4 text-sm font-medium text-ink-muted transition-colors hover:bg-white/14"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !name.trim()}
            className="h-10 rounded-full bg-white px-4 text-sm font-medium text-black transition-colors hover:bg-accent-strong disabled:opacity-50"
          >
            {saving ? t("common.saving") : t("studio.saveVoiceName")}
          </button>
        </div>
      </div>
    </div>
  );
}
