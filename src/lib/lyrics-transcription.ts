import { callLLMWithAudio } from "@/lib/providers/llm";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { eq } from "drizzle-orm";
import { resolveDnaAudioSource, LLM_AUDIO_MAX_BYTES } from "@/lib/dna-audio-source";
import { logToFile } from "@/lib/file-logger";

const LOG_FILE = "track-dna.log";
const MAX_LYRICS_LENGTH = 20000;

function log(message: string): void {
  console.info(message);
  logToFile(LOG_FILE, message);
}

function warn(message: string, error?: unknown): void {
  console.warn(message, error ?? "");
  logToFile(
    LOG_FILE,
    error
      ? `${message} ${error instanceof Error ? error.stack || error.message : String(error)}`
      : message
  );
}

/**
 * Pulls the lyrics text out of the model's answer. The prompt asks for strict
 * JSON, but a model that ignores that and replies with plain text is still
 * usable — anything that parses as `{ "lyrics": "..." }` wins, otherwise the
 * cleaned text itself is the transcript.
 */
export function parseTranscriptionResponse(raw: string): string {
  const cleaned = raw
    .replace(/^```[a-zA-Z]*\s*/g, "")
    .replace(/\s*```$/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (parsed && typeof parsed.lyrics === "string") {
        return parsed.lyrics.trim();
      }
    } catch {
      // Not valid JSON — fall through and treat the answer as plain lyrics.
    }
  }
  return cleaned;
}

/**
 * Transcribes the sung lyrics from a track's rendered audio using the Track
 * DNA LLM model (the `trackdna` purpose), because that is the configured
 * model with audio input support. Overwrites `tracks.lyrics` and clears the
 * old time-coded timings, which no longer match the new text.
 */
export async function transcribeLyricsFromAudio(trackId: string): Promise<string> {
  const [track] = await db.select().from(tracks).where(eq(tracks.id, trackId)).limit(1);
  if (!track) {
    throw new Error("Track not found");
  }
  if (track.status !== "done") {
    throw new Error("Track isn't ready yet");
  }
  if (track.instrumental) {
    throw new Error("This track is marked as instrumental — there are no vocals to transcribe.");
  }

  const audioSource = await resolveDnaAudioSource(track, { maxBytes: LLM_AUDIO_MAX_BYTES });
  if (!audioSource) {
    throw new Error("No audio file available for this track");
  }

  const systemPrompt = `You are a precise music lyric transcriber.

Listen to the attached audio and transcribe the sung lyrics as accurately as possible.

Rules:
- Output the lyrics in the exact language they are sung in. Never translate them.
- Transcribe only the words actually sung; do not invent lines or continue past the end of the audio.
- Put each sung line on its own line. You may add section labels such as [Verse], [Chorus] or [Bridge] on their own line when the structure is clear.
- Do not include timestamps, explanations, notes or commentary.
- If the audio is instrumental or contains no discernible vocals, return an empty lyrics string.
- Return ONLY strict JSON, no markdown, no code fences, no explanation outside the JSON.
- Format exactly: {"lyrics": "..."}`;

  const userText = `Track title: ${track.title || "Untitled"}\nTranscribe the lyrics from this audio.`;

  log(
    `[transcribe-lyrics] track ${trackId}: starting (format=${audioSource.format}, bytes=${audioSource.audioBuffer.length})`
  );

  let raw: string;
  try {
    raw = await callLLMWithAudio(
      "trackdna",
      audioSource.audioBuffer,
      audioSource.format,
      systemPrompt,
      userText,
      "[llm][transcribe]"
    );
  } catch (error) {
    warn(`[transcribe-lyrics] track ${trackId}: audio LLM call failed:`, error);
    throw error instanceof Error ? error : new Error(String(error));
  }

  const lyrics = parseTranscriptionResponse(raw).slice(0, MAX_LYRICS_LENGTH);
  if (!lyrics) {
    throw new Error("No vocals could be transcribed from the audio.");
  }

  await db
    .update(tracks)
    .set({ lyrics, lyricsTimestamps: null })
    .where(eq(tracks.id, trackId));

  log(`[transcribe-lyrics] track ${trackId}: saved ${lyrics.length} chars of lyrics`);
  return lyrics;
}
