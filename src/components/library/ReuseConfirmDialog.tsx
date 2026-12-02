"use client";

import { useState } from "react";
import { useT } from "@/hooks/useT";
import { useStudioStore } from "@/lib/store";

export interface ReuseDialogAnswers {
  /** Answer to the title question — both answers continue the reuse. */
  clearTitle: boolean;
  /** Answer to the voice question: true = do not carry the track's cloned voice, keep the Studio's selection. */
  resetVoice: boolean;
}

interface ReuseConfirmDialogProps {
  /** Whether the source track was sung with a cloned voice; the voice question is skipped otherwise. */
  hasVoice?: boolean;
  onConfirm: (answers: ReuseDialogAnswers) => void;
  onCancel: () => void;
}

/**
 * Shown on every "Reuse Prompt". The title question is always asked: the
 * payload otherwise carries the source track's title, and a reused prompt
 * usually means a new song. When the track was sung with a cloned voice, the
 * voice question follows — the Studio can select that voice, or the user can
 * leave the current selection alone. The overwrite warning only appears when
 * there is actually Studio content to lose. Every question has to be answered
 * before the reuse continues, so the dialog needs no separate confirmation step.
 */
export default function ReuseConfirmDialog({
  hasVoice = false,
  onConfirm,
  onCancel,
}: ReuseConfirmDialogProps) {
  const t = useT();
  const hasExistingContent = useStudioStore((state) =>
    Boolean(state.songIdea.trim() || state.lyrics.trim())
  );
  const [clearTitle, setClearTitle] = useState<boolean | null>(null);
  const [resetVoice, setResetVoice] = useState<boolean | null>(null);
  const ready = clearTitle !== null && (!hasVoice || resetVoice !== null);

  const choiceClass = (selected: boolean) =>
    `inline-flex items-center gap-2 border px-3 py-2 text-sm font-medium transition ${
      selected
        ? "border-amber-500/40 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25"
        : "border-line bg-transparent text-ink-muted hover:bg-white/5 hover:text-ink"
    }`;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 px-4 py-6 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-lg  border border-amber-500/30 bg-[#2b1f10] p-4 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <svg className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z" />
          </svg>
          <div className="min-w-0 flex-1">
            {hasExistingContent && (
              <p className="text-sm text-amber-100">{t("library.reuseConfirmMessage")}</p>
            )}

            <div className={hasExistingContent ? "mt-3" : ""}>
              <p className="text-sm font-medium text-amber-100">{t("library.reuseTitleQuestion")}</p>
              <p className="mt-1 text-xs text-amber-100/70">{t("library.reuseTitleHint")}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={clearTitle === true}
                  onClick={() => setClearTitle(true)}
                  className={choiceClass(clearTitle === true)}
                >
                  {t("library.clearTitle")}
                </button>
                <button
                  type="button"
                  aria-pressed={clearTitle === false}
                  onClick={() => setClearTitle(false)}
                  className={choiceClass(clearTitle === false)}
                >
                  {t("library.keepTitle")}
                </button>
              </div>
            </div>

            {hasVoice && (
              <div className="mt-4 border-t border-amber-500/20 pt-3">
                <p className="text-sm font-medium text-amber-100">{t("library.reuseVoiceQuestion")}</p>
                <p className="mt-1 text-xs text-amber-100/70">{t("library.reuseVoiceHint")}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={resetVoice === false}
                    onClick={() => setResetVoice(false)}
                    className={choiceClass(resetVoice === false)}
                  >
                    {t("library.carryVoice")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={resetVoice === true}
                    onClick={() => setResetVoice(true)}
                    className={choiceClass(resetVoice === true)}
                  >
                    {t("library.skipVoice")}
                  </button>
                </div>
              </div>
            )}
            <div className="mt-4 flex items-center justify-between gap-2 border-t border-amber-500/20 pt-3">
              <button
                type="button"
                onClick={onCancel}
                className="px-2 py-2 text-xs font-medium text-ink-dim transition hover:text-ink-muted"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={!ready}
                onClick={() => onConfirm({ clearTitle: clearTitle === true, resetVoice: resetVoice === true })}
                className="inline-flex items-center gap-2 border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-sm font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("library.continue")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
