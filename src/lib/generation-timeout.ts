/**
 * How long a generation row may stay pending/generating before the server-side
 * sweep gives up on it, and the two messages a row can end up with.
 *
 * The timeout used to be 15 minutes and the sweep ran before the provider poll,
 * so a task that finished while the app was in the background was marked failed
 * with its paid audio still waiting at APIMart. See the 2026-12-02 entries in
 * walkthrough3.md. The sweep is now a last resort after the poll, with an hour
 * as the ceiling.
 *
 * The two messages are deliberately explicit, in Dutch, and say what the user
 * can still do: a timed-out row may be recoverable, an expired one never is.
 */

export const GENERATION_TIMEOUT_MS = 60 * 60 * 1000;

export const GENERATION_TIMEOUT_ERROR =
  "Generatie na een uur afgebroken: er is geen audio opgeslagen. Probeer 'Herstel generatie'; lukt dat niet, genereer dan opnieuw.";

export const GENERATION_EXPIRED_ERROR =
  "De audio is bij de provider verlopen en niet meer op te halen. Genereer deze track opnieuw.";
