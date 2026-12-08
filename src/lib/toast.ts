"use client";

/**
 * Minimale app-brede toast.
 *
 * Een CustomEvent op window in plaats van een store: de bevestiging moet ook
 * zichtbaar blijven als het component dat hem afvuurt (het trackmenu) na een
 * refetch verdwijnt. ToastHost in ClientLayout luistert en rendert de stapel.
 */
export type ToastTone = "success" | "error" | "info";

export interface AppToastDetail {
  title: string;
  message?: string;
  tone?: ToastTone;
}

export const TOAST_EVENT = "melodiq:toast";

export function showToast(toast: AppToastDetail | string) {
  if (typeof window === "undefined") return;
  const detail: AppToastDetail = typeof toast === "string" ? { title: toast } : toast;
  window.dispatchEvent(new CustomEvent<AppToastDetail>(TOAST_EVENT, { detail }));
}
