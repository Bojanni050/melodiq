/**
 * How long a generation row may stay pending/generating before the server-side
 * sweep gives up on it.
 *
 * This used to be 15 minutes, and that was too aggressive in two ways. Suno
 * generations regularly take longer than that when the queue is busy, and — the
 * expensive one — a tab that is backgrounded stops polling, so on return the
 * sweep ran before the provider was asked for its status. A task that had
 * finished within a minute was then marked "Generation timed out" while the
 * audio sat paid-for at APIMart, and the row never got its audio.
 *
 * The sweep is a last resort for a spinner that would otherwise never stop, not
 * a deadline: the provider poll decides. See the 2026-12-02 entry in
 * walkthrough3.md.
 */
export const GENERATION_TIMEOUT_MS = 60 * 60 * 1000;

export const GENERATION_TIMEOUT_ERROR = "Generation timed out. Please try again.";
