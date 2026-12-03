/**
 * The slice of a track that APIMart is allowed to hear when it clones a voice.
 *
 * APIMart rejects a sample outside 10–240 seconds, so a finished song always
 * has to be cut down. Both voice routes (the persona endpoint and the
 * createVoice upload) use these bounds so a track does not behave differently
 * depending on which provider made it.
 */

export const VOICE_CLIP_MIN_SECONDS = 10;
export const VOICE_CLIP_MAX_SECONDS = 120;

/** A quarter second of lead-in so the first consonant of a line is not clipped. */
export const VOCAL_LEAD_IN_SECONDS = 0.25;

export interface VoiceClipWindow {
  /** Offset into the source track, in seconds. */
  start: number;
  /** Absolute end offset in the source track, in seconds. */
  end: number;
  /** Length of the clip handed to ffmpeg, in seconds. */
  length: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Where the sung part of a track starts, taken from its time-coded lyrics.
 * A song usually opens with an untimed intro, so the first timed line is the
 * cheapest reliable answer to "skip to the vocals".
 */
export function firstSungLineStart(tcl: string | null): number | null {
  if (!tcl) return null;

  try {
    const document = JSON.parse(tcl) as {
      lines?: Array<{ start?: unknown; text?: unknown }>;
    };
    const firstSung = (document.lines ?? []).find((line) => {
      if (typeof line?.start !== "number" || !Number.isFinite(line.start)) return false;
      if (typeof line.text !== "string") return false;
      const text = line.text.trim();
      // An aligner may time an "[Instrumental]" marker; it is not a sung line.
      return text.length > 0 && !/^\[[^\]]*\]$/.test(text);
    });
    if (!firstSung) return null;
    return round2(Math.max(0, (firstSung.start as number) - VOCAL_LEAD_IN_SECONDS));
  } catch {
    // A malformed document must not block voice cloning.
    return null;
  }
}

/**
 * The window APIMart hears. It opens at the first sung line when the track has
 * TCL, and slides back only as far as needed to keep a full-length clip inside
 * the track — vocals that start near the end would otherwise leave nothing to
 * clone.
 */
export function voiceClipWindow(
  vocalStart: number | null,
  duration: number | null
): VoiceClipWindow {
  const known = duration !== null && duration > 0 ? duration : null;
  const length = known !== null ? Math.min(VOICE_CLIP_MAX_SECONDS, known) : VOICE_CLIP_MAX_SECONDS;
  const start =
    known !== null ? Math.min(vocalStart ?? 0, Math.max(0, known - length)) : (vocalStart ?? 0);
  return { start: round2(start), end: round2(start + length), length: round2(length) };
}
