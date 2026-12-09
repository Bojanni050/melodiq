"use client";

import { useEffect, useRef, useState } from "react";
import { TOAST_EVENT, type AppToastDetail, type ToastTone } from "@/lib/toast";

interface ToastItem extends AppToastDetail {
  id: number;
}

const TONE_STYLES: Record<ToastTone, { box: string; icon: string; path: string }> = {
  success: {
    box: "border-emerald-500/30",
    icon: "bg-emerald-500/20 text-emerald-400",
    path: "M5 13l4 4L19 7",
  },
  error: {
    box: "border-red-500/30",
    icon: "bg-red-500/20 text-red-400",
    path: "M6 18L18 6M6 6l12 12",
  },
  info: {
    box: "border-white/15",
    icon: "bg-white/10 text-ink",
    path: "M12 8h.01M11 12h1v4h1",
  },
};

// Fouten krijgen meer leestijd dan een bevestiging.
const DISMISS_MS: Record<ToastTone, number> = { success: 5500, info: 5500, error: 9000 };
const MAX_VISIBLE = 3;

export default function ToastHost() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const handleToast = (event: Event) => {
      const detail = (event as CustomEvent<AppToastDetail>).detail;
      if (!detail?.title) return;
      const id = ++nextId.current;
      const tone = detail.tone ?? "info";
      setToasts((prev) => [...prev, { ...detail, tone, id }].slice(-MAX_VISIBLE));
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((toast) => toast.id !== id));
      }, DISMISS_MS[tone]);
      timers.current.push(timer);
    };

    window.addEventListener(TOAST_EVENT, handleToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, handleToast);
      timers.current.forEach((timer) => window.clearTimeout(timer));
      timers.current = [];
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-24 right-6 z-[90] flex w-[22rem] max-w-[calc(100vw-3rem)] flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const tone = toast.tone ?? "info";
        const styles = TONE_STYLES[tone];
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center gap-3 border ${styles.box} bg-surface/95 px-4 py-3 shadow-[0_12px_40px_rgba(0,0,0,0.6)] backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-200`}
          >
            <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${styles.icon}`}>
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d={styles.path} />
              </svg>
            </div>
            <div className="min-w-0 flex-1 pr-2">
              <p className="text-sm font-semibold text-ink">{toast.title}</p>
              {toast.message ? <p className="text-xs text-ink-muted">{toast.message}</p> : null}
            </div>
            {toast.action ? (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  setToasts((prev) => prev.filter((item) => item.id !== toast.id));
                }}
                className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-accent hover:bg-accent/10"
              >
                {toast.action.label}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
              className="ml-1 rounded-full p-1 text-ink-dim hover:bg-white/10 hover:text-ink"
              aria-label="Melding sluiten"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
