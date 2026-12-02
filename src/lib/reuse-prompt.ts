/**
 * What a "Reuse Prompt" action carries over into the Studio.
 *
 * Lives in its own module because both `TrackActionMenu` (which offers the
 * choice) and every page that implements the action need the type, and having
 * the menu import it back from the page-facing types file — or the types file
 * import it from the menu — creates a cycle.
 *
 * "both" is the default and the historical behaviour: the prompt becomes the
 * song idea and the lyrics are carried over as well.
 */
import { stripDnaHint } from "@/lib/dna/context";

export type ReuseScope = "lyrics" | "style" | "both";

export type StudioVocalGender = "female" | "male" | "auto";

/** The track fields Reuse Prompt carries into the Studio. */
export interface ReuseTrack {
  prompt?: string | null;
  lyrics?: string | null;
  title?: string | null;
  vocalGender?: string | null;
}

/** Payload the Studio page reads on mount. Title/gender only ride along when known. */
export interface ReusePayload {
  songIdea: string;
  lyrics: string;
  title?: string;
  vocalGender?: "female" | "male";
  /** Set when the user chose to clear the Studio title; the Studio then empties it. */
  clearTitle?: boolean;
  /** Set when the user chose to reset the voice; the Studio then sets vocal gender back to "auto". */
  resetVocalGender?: boolean;
}

/** Answers to the Reuse Prompt dialog's questions. */
export interface ReuseOptions {
  clearTitle?: boolean;
  resetVoice?: boolean;
}

function normalizeReuseVocalGender(value: unknown): "female" | "male" | undefined {
  return value === "female" || value === "male" ? value : undefined;
}

/** Human-readable label per scope, used by the submenu. */
export const REUSE_SCOPE_LABEL: Record<ReuseScope, string> = {
  lyrics: "Only Lyrics",
  style: "Only Styles",
  both: "Both",
};

/**
 * Builds the sessionStorage payload the Studio page reads on mount.
 *
 * A scope carries only its own field, and the other is sent as an empty string
 * rather than omitted: the Studio sets both fields unconditionally, so leaving
 * the key out would preserve whatever the user already had — which is the
 * opposite of "only lyrics" when their prompt field was filled.
 *
 * Title and vocal gender are track metadata rather than scope content, so they
 * ride along in every scope — but only when the track actually has them. An
 * absent key leaves the Studio's current value untouched (notably vocal
 * gender on pre-migration tracks, which stored none).
 *
 * `clearTitle` comes from the Reuse Prompt dialog's title question: the user
 * explicitly asked to start without a title, so it wins over the track's own
 * title and the Studio empties the field.
 *
 * `resetVoice` comes from the dialog's voice question: the user asked for the
 * voice to fall back to "auto", so the track's gender is not carried over and
 * the Studio resets its selection. "Keep voice" stays the old behaviour — the
 * track's gender rides along when it has one.
 */
export function buildReusePayload(
  track: ReuseTrack,
  scope: ReuseScope,
  options?: ReuseOptions
): ReusePayload {
  const payload: ReusePayload = {
    songIdea: scope === "lyrics" ? "" : stripDnaHint(track.prompt || ""),
    lyrics: scope === "style" ? "" : track.lyrics || "",
  };
  if (options?.clearTitle) {
    payload.clearTitle = true;
  } else {
    const title = typeof track.title === "string" ? track.title.trim() : "";
    if (title) payload.title = title;
  }
  if (options?.resetVoice) {
    payload.resetVocalGender = true;
  } else {
    const vocalGender = normalizeReuseVocalGender(track.vocalGender);
    if (vocalGender) payload.vocalGender = vocalGender;
  }
  return payload;
}
