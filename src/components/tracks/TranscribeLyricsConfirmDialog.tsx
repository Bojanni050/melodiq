"use client";

import ConfirmModal from "@/components/ui/ConfirmModal";

/**
 * Warning shown before "Transcribe Lyrics from Audio" replaces lyrics that
 * already exist on a track. Confirming is the only way the client sends
 * `overwrite: true` to the API route.
 */
export default function TranscribeLyricsConfirmDialog({
  isOpen,
  onCancel,
  onConfirm,
}: {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!isOpen) return null;
  return (
    <ConfirmModal
      icon={
        <svg className="h-4 w-4 text-amber-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
          />
        </svg>
      }
      iconBgClassName="bg-amber-500/20"
      message={
        <>
          <span className="block text-ink">Songtekst overschrijven?</span>
          <span className="mt-1 block">
            Deze track heeft al songtekst. Als je doorgaat, wordt de bestaande songtekst overschreven door een
            nieuwe transcriptie uit de audio. Bestaande time-coded lyrics (timings) gaan daarbij verloren.
          </span>
        </>
      }
      cancelLabel="Annuleren"
      confirmLabel="Overschrijven"
      confirmClassName="border-amber-400/40 bg-amber-500/50 text-ink hover:bg-amber-500/70"
      onCancel={onCancel}
      onConfirm={onConfirm}
      widthClassName="w-[26rem]"
    />
  );
}
