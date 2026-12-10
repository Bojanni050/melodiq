/**
 * One place that turns an APIMart task into a saved track.
 *
 * Three callers need exactly this: the single-track poll (GET /api/tracks/[id]),
 * the list poll's active-polling fallback (GET /api/tracks) and the manual
 * recovery of a row the timeout sweep gave up on (POST /api/tracks/[id]/recover,
 * scripts/recover-apimart-timeouts.ts). Before this module each had — or would
 * have had — its own copy of the download → duration → DNA → S3 → update dance,
 * which is how a fix lands in one path and not the other.
 *
 * The outcome is explicit instead of "return the track or null": a caller has to
 * distinguish "the provider is still working" (keep waiting) from "the provider
 * is unreachable" (recovery failed) from "done".
 */

import axios from "axios";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { createApimartAlignedLyrics, getApimartTaskStatus } from "@/lib/providers/apimart";
import { uploadToS3 } from "@/lib/s3";
import {
  contentTypeForFormat,
  detectAudioFormatFromBuffer,
} from "@/lib/audio-format";
import { transcodeToMp3 } from "@/lib/transcode";
import { extractAudioDuration } from "@/lib/audio-duration";
import { computeAudioDna } from "@/lib/audio-dna";
import { detectAndSaveLanguageIfMissing } from "@/lib/language-detect";
import { isTclAutoGenerateEnabled } from "@/lib/tcl/auto-generate";
import { apimartAudioRequest } from "@/lib/apimart-audio-proxy";

export type TrackRow = typeof tracks.$inferSelect;

export type ApimartSyncOutcome =
  | { state: "done"; track: TrackRow }
  | { state: "failed"; track: TrackRow }
  | { state: "pending" }
  /** The provider no longer has the task or its audio — nothing to collect, ever. */
  | { state: "expired"; reason: string }
  /** Temporary: network/provider hiccup. Worth trying again later. */
  | { state: "unavailable" };

/** APIMart says the task is gone, or its audio URL refuses to serve it. */
function looksLikeExpiredTask(error: any): boolean {
  const statusCode = error?.statusCode ?? error?.response?.status;
  if (statusCode === 404 || statusCode === 410 || statusCode === 403) return true;
  const message = String(error?.message ?? "");
  return /not found|expired|no such task/i.test(message);
}

export type ApimartSyncOptions = {
  /**
   * Whether a finished take may submit an aligned-lyrics (TCL) job, following
   * the Settings switch. Bulk recovery turns it off so importing 80 old rows
   * doesn't queue 80 paid lyric alignments in one go.
   */
  autoTcl?: boolean;
  /**
   * The take's audio, already downloaded elsewhere. Only for one-off imports
   * (scripts/import-apimart-audio.ts) where this machine cannot reach the
   * provider's CDN but another one can: everything after the download —
   * format detection, duration, DNA, S3, the row update — stays identical, so
   * an imported take is indistinguishable from a polled one.
   */
  audioBuffer?: Buffer;
};

/**
 * Reads the task from APIMart and, when it is finished, stores the take that
 * belongs to `track` (`jobId` with a `:1` suffix means the second take).
 *
 * Never throws: a provider hiccup is reported as "unavailable" so the caller can
 * leave the row alone instead of failing a generation that is still alive.
 */
export async function syncApimartTrack(
  track: TrackRow,
  logTag = "apimart-sync",
  options: ApimartSyncOptions = {}
): Promise<ApimartSyncOutcome> {
  if (track.provider !== "apimart" || !track.jobId || !track.id) {
    return { state: "unavailable" };
  }

  const parentJobId = track.jobId.split(":")[0];
  const isSecond = track.jobId.endsWith(":1");

  let status: Awaited<ReturnType<typeof getApimartTaskStatus>>;
  try {
    status = await getApimartTaskStatus(parentJobId);
  } catch (error: any) {
    console.error(
      `[${logTag}] APIMart status fetch failed for track ${track.id} (task ${parentJobId}):`,
      error?.message ?? error
    );
    if (looksLikeExpiredTask(error)) {
      return { state: "expired", reason: String(error?.message ?? "task not found") };
    }
    return { state: "unavailable" };
  }

  if (status.status === "failed") {
    const updated = await db
      .update(tracks)
      .set({ status: "failed", error: status.error || "Generation failed" })
      .where(eq(tracks.id, track.id))
      .returning();
    return { state: "failed", track: updated[0] ?? track };
  }

  if (status.status !== "completed") {
    return { state: "pending" };
  }

  const result = isSecond ? status.tracks[1] : status.tracks[0];
  // A finished task can still miss one of its two takes; that take is not
  // coming later, but treating it as pending keeps the row from being failed by
  // the sweep while the other caller may still resolve it.
  if (!result?.audioUrl) {
    return { state: "pending" };
  }

  let audioBuffer: Buffer;
  if (options.audioBuffer) {
    audioBuffer = options.audioBuffer;
  } else {
    // The CDN URL is fetched through the tailnet proxy when one is configured:
    // the production host cannot reach APIMart's file host directly.
    const audioTarget = apimartAudioRequest(result.audioUrl);
    const audioRes = await axios.get(audioTarget.url, {
      headers: audioTarget.headers,
      responseType: "arraybuffer",
      timeout: 60000,
    }).catch((error: any) => {
      // A task can be long past the provider's download window: the status still
      // resolves, the audio URL 403s. That is "nothing to recover", not a crash —
      // one expired URL must not abort a batch of imports.
      console.error(
        `[${logTag}] APIMart audio download failed for track ${track.id} (task ${parentJobId}):`,
        error?.response?.status ?? error?.message ?? error
      );
      return null;
    });
    if (!audioRes) {
      return { state: "expired", reason: "audio URL no longer serves the file" };
    }
    audioBuffer = Buffer.from(audioRes.data);
  }
  // Trust the bytes, not APIMart's metadata: it answers with `audio/mpeg` and an
  // `.mp3` URL while handing back a 40 MB WAV export. Storing that under
  // `audio.mp3` made the library's MP3 button download lossless audio that the
  // OS only recognised by its extension.
  const detectedFormat = detectAudioFormatFromBuffer(audioBuffer) ?? "mp3";

  let duration: Awaited<ReturnType<typeof extractAudioDuration>>;
  let audioDna: Awaited<ReturnType<typeof computeAudioDna>>;
  try {
    [duration, audioDna] = await Promise.all([
      extractAudioDuration(audioBuffer),
      computeAudioDna({
        audioBuffer,
        prompt: track.prompt,
        lyrics: track.lyrics,
        instrumental: track.instrumental,
      }),
    ]);
  } catch (error: any) {
    console.error(
      `[${logTag}] reading APIMart audio failed for track ${track.id}:`,
      error?.message ?? error
    );
    return { state: "unavailable" };
  }

  // A non-MP3 take keeps the provider's original as the HD download and gets a
  // real 320 kbps MP3 as the primary file, so the MP3 badge tells the truth.
  let s3Key = `tracks/${track.id}/audio.mp3`;
  let format = "mp3";
  let s3KeyHd: string | null = null;
  let formatHd: string | null = null;

  try {
    if (detectedFormat !== "mp3") {
      s3KeyHd = `tracks/${track.id}/audio_hd.${detectedFormat}`;
      formatHd = detectedFormat;
      await uploadToS3(s3KeyHd, audioBuffer, contentTypeForFormat(detectedFormat));
      const mp3Buffer = await transcodeToMp3(audioBuffer, 320);
      await uploadToS3(s3Key, mp3Buffer, "audio/mpeg");
    } else {
      await uploadToS3(s3Key, audioBuffer, "audio/mpeg");
    }
  } catch (error: any) {
    console.error(
      `[${logTag}] storing APIMart audio failed for track ${track.id}:`,
      error?.message ?? error
    );
    // Last resort: keep the take under its real extension instead of failing a
    // generation we already paid for. The label then matches the file.
    try {
      s3Key = `tracks/${track.id}/audio.${detectedFormat}`;
      format = detectedFormat;
      s3KeyHd = null;
      formatHd = null;
      await uploadToS3(s3Key, audioBuffer, contentTypeForFormat(detectedFormat));
    } catch (fallbackError: any) {
      console.error(
        `[${logTag}] APIMart fallback upload failed for track ${track.id}:`,
        fallbackError?.message ?? fallbackError
      );
      return { state: "unavailable" };
    }
  }

  const updated = await db
    .update(tracks)
    .set({
      status: "done",
      s3Key,
      format,
      s3KeyHd,
      formatHd,
      duration,
      audioDna,
      audioUrl: `/api/tracks/${track.id}/download`,
      audioUrlHd: s3KeyHd ? `/api/tracks/${track.id}/download?hd=true` : null,
      // Clear the timeout text a recovered row was carrying; a done track with
      // an error string shows up as broken in the library.
      error: null,
    })
    .where(eq(tracks.id, track.id))
    .returning();

  if (!track.language) {
    detectAndSaveLanguageIfMissing({
      id: track.id,
      language: track.language,
      lyrics: track.lyrics,
      instrumental: track.instrumental,
    }).catch((error) => console.error(`[${logTag}] language detection failed (apimart)`, error));
  }

  if (!track.instrumental && options.autoTcl !== false && (await isTclAutoGenerateEnabled())) {
    const audioIndex = isSecond ? 2 : 1;
    createApimartAlignedLyrics(parentJobId, audioIndex)
      .then((submitRes) =>
        db
          .update(tracks)
          .set({ lyricsTimestamps: JSON.stringify({ task_id: submitRes.taskId }) })
          .where(eq(tracks.id, track.id))
      )
      .catch((error) => console.error(`[${logTag}] aligned lyrics submit failed (apimart)`, error));
  }

  // WAV/HD conversion is opt-in via the "Convert to WAV" track menu action.

  return { state: "done", track: updated[0] ?? track };
}
