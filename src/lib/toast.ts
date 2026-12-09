"use client";

/**
 * Minimale app-brede toast.
 *
 * Een CustomEvent op window in plaats van een store: de bevestiging moet ook
 * zichtbaar blijven als het component dat hem afvuurt (het trackmenu) na een
 * refetch verdwijnt. ToastHost in ClientLayout luistert en rendert de stapel.
 */
export type ToastTone = "success" | "error" | "info";

export interface AppToastAction {
  label: string;
  onClick: () => void;
}

export interface AppToastDetail {
  title: string;
  message?: string;
  tone?: ToastTone;
  // Optional inline action (e.g. "Undo") for a change the user may want back.
  action?: AppToastAction;
}

export const TOAST_EVENT = "melodiq:toast";

export function showToast(toast: AppToastDetail | string) {
  if (typeof window === "undefined") return;
  const detail: AppToastDetail = typeof toast === "string" ? { title: toast } : toast;
  window.dispatchEvent(new CustomEvent<AppToastDetail>(TOAST_EVENT, { detail }));
}
