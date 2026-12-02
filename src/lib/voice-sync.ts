/**
 * Cross-component signal for the cloned-voice library.
 *
 * The Studio mounts its picker while the global player (or a track's action
 * menu) can start a clone on top of it. Without a signal the picker keeps
 * showing the list it fetched on mount, so a voice that was just created is
 * missing until a reload. Anything that adds, completes, renames or deletes a
 * voice fires this event; the picker refetches the whole list.
 */
export const VOICES_CHANGED_EVENT = "melodiq:voices-changed";

export function notifyVoicesChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(VOICES_CHANGED_EVENT));
}

/**
 * Selects a cloned voice as the one the Studio sings with.
 *
 * The server stores the selection (one per user), so this is the same call the
 * Voice picker makes — used by Reuse Prompt to carry a track's voice over.
 * Returns false when the voice is gone, still training or the request fails;
 * the caller then keeps whatever selection the Studio already had, because
 * there is nothing sensible to fall back to.
 */
export async function selectClonedVoice(voiceId: string): Promise<boolean> {
  try {
    const res = await fetch("/api/voice/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voiceId }),
    });
    if (!res.ok) return false;
    notifyVoicesChanged();
    return true;
  } catch {
    return false;
  }
}
