import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { clonedVoices, tracks, trackAlignments } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";
import { uploadToS3, getPresignedUrl, downloadFromS3, deleteFromS3 } from "@/lib/s3";
import { createApimartVoice, createApimartPersona } from "@/lib/providers/apimart";
import { resolveDnaAudioSource } from "@/lib/dna-audio-source";
import { extractAudioDuration } from "@/lib/audio-duration";
import { transcodeToMp3 } from "@/lib/transcode";
import { logApi } from "@/lib/logger";
import { apimartAudioIndexForJobId } from "@/lib/apimart-lyrics";
import {
  VOICE_CLIP_MAX_SECONDS,
  VOICE_CLIP_MIN_SECONDS,
  firstSungLineStart,
  voiceClipWindow,
} from "@/lib/voice-clip";

// APIMart only accepts MP3/WAV sample URLs, so whatever source the track has
// is resolved to MP3 first and parked on S3 under a stable key. The presigned
// URL has to outlive APIMart's own fetch, which can sit in a queue.
const PUBLIC_URL_TTL_SECONDS = 7 * 24 * 60 * 60;

// APIMart only analyses a bounded window of the source track, and the
// createVoice endpoint hard-refuses anything outside 10–240 seconds — a plain
// 4-minute song is already too long, and that error only shows up after the
// upload. Clipping to a 2-minute window keeps both routes inside the limit and
// cuts the instrumental stretches APIMart has to analyse. See lib/voice-clip.ts.

// The persona endpoint requires a name and has no documented limits for the
// descriptors, so the route is the place that keeps them sane. Trimming to
// these lengths mirrors the `cloned_voices` columns.
const MAX_NAME_LENGTH = 120;
const MAX_STYLES_LENGTH = 200;
const MAX_DESCRIBE_LENGTH = 1000;

function optionalText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

/**
 * Reads the time-coded lyrics of the track and returns the start of its first
 * sung line, or null when the track has no finished alignment. The alignment
 * lives in its own table so the source lyrics stay untouched.
 */
async function resolveVocalStartSeconds(trackId: string, userId: string): Promise<number | null> {
  const [row] = await db
    .select({ tcl: trackAlignments.tcl })
    .from(trackAlignments)
    .where(
      and(
        eq(trackAlignments.trackId, trackId),
        eq(trackAlignments.userId, userId),
        eq(trackAlignments.status, "done")
      )
    )
    .limit(1);

  return firstSungLineStart(row?.tcl ?? null);
}

/**
 * Creates a cloned voice out of a finished track, instead of the manual audio
 * upload in the Studio. The voice itself is APIMart's; this route only turns
 * the track's audio into something APIMart can fetch and records a pending
 * `cloned_voices` row that `/api/voice/status/[id]` keeps filling in.
 *
 * Two routes lead to APIMart:
 * - a track that APIMart generated itself is referenced by its generation
 *   `task_id`, which the documented persona endpoint turns into a persona id;
 * - anything else (an upload, a track from another provider) has to be sent as
 *   an audio URL, which is what the createVoice endpoint is for.
 */
export async function POST(request: NextRequest) {
  const startTime = Date.now();
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  const body = await request.json().catch(() => null);
  const trackId: unknown = body?.trackId;
  if (typeof trackId !== "string" || !trackId) {
    return NextResponse.json({ error: "No track provided" }, { status: 400 });
  }

  // Everything the user filled in before submitting. The name and descriptors
  // are only labels for the voice list on the createVoice route (an audio
  // upload), but APIMart's persona endpoint stores all three on the persona.
  const requestedName = optionalText(body?.name, MAX_NAME_LENGTH);
  const styles = optionalText(body?.styles, MAX_STYLES_LENGTH);
  const describe = optionalText(body?.describe, MAX_DESCRIBE_LENGTH);

  const rows = await db
    .select()
    .from(tracks)
    .where(and(eq(tracks.id, trackId), eq(tracks.userId, userId)));

  if (rows.length === 0) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const track = rows[0];
  if (track.status !== "done") {
    return NextResponse.json({ error: "Only finished tracks can be used" }, { status: 400 });
  }
  // An instrumental has no voice to extract; APIMart would clone nothing.
  if (track.instrumental) {
    return NextResponse.json({ error: "Instrumental tracks have no voice to clone" }, { status: 400 });
  }

  try {
    // Read once: both routes below want the same "where do the vocals start".
    const vocalStart = await resolveVocalStartSeconds(track.id, userId);

    // The persona route is the documented one and returns a stable persona id,
    // so it wins whenever APIMart still knows the generation that made this
    // track. `job_id` holds the generation task id, optionally suffixed with
    // the variant that produced this particular track.
    const generationTaskId = track.jobId?.split(":")[0] ?? null;
    if (generationTaskId && generationTaskId.startsWith("task_")) {
      const audioIndex = apimartAudioIndexForJobId(track.jobId!);
      const duration = track.duration ?? 0;

      // APIMart refuses a clip window shorter than 10 seconds; catching it
      // here beats a billed round-trip that comes back as a 400.
      if (duration > 0 && duration < VOICE_CLIP_MIN_SECONDS) {
        return NextResponse.json(
          {
            error: `APIMart needs at least ${VOICE_CLIP_MIN_SECONDS} seconds of audio to extract a voice; this track is only ${duration}s long`,
          },
          { status: 400 }
        );
      }

      const window = duration > 0 ? voiceClipWindow(vocalStart, duration) : null;

      const genResult = await createApimartPersona({
        taskId: generationTaskId,
        audioIndex,
        // APIMart refuses a persona without a name; the dialog always sends
        // one, so the track title is only a fallback for direct API calls.
        name: requestedName ?? track.title?.trim() ?? "Cloned voice",
        ...(styles ? { styles } : {}),
        ...(describe ? { describe } : {}),
        // The window is only sent when the length is known: APIMart validates
        // vocal_end_s against the source duration and rejects a guess.
        ...(window ? { vocalStartS: window.start, vocalEndS: window.end } : {}),
      });

      const [voice] = await db
        .insert(clonedVoices)
        .values({
          userId,
          apimartTaskId: genResult.taskId,
          name: requestedName,
          styles,
          describe,
          sourceTrackId: track.id,
          status: "pending",
          // The persona route needs no audio URL; the generation task id is
          // what APIMart will read the voice from.
          sourceAudioUrl: `apimart-persona:${generationTaskId}#${audioIndex}`,
        })
        .returning();

      await logApi({
        userId,
        type: "generation",
        provider: "apimart",
        endpoint: "/api/voice/from-track",
        request: JSON.stringify({
          trackId: track.id,
          title: track.title,
          route: "persona",
          generationTaskId,
          audioIndex,
          name: requestedName,
          styles,
        }),
        response: JSON.stringify({ status: "pending", taskId: genResult.taskId }),
        statusCode: 200,
        duration: Date.now() - startTime,
      });

      return NextResponse.json({ voice });
    }

    // A track that already has an MP3 is the cheapest sample: no transcode, and
    // the copy APIMart fetches is exactly what the user hears. Only tracks
    // without one go through the general "best source → MP3" resolver.
    let audioBuffer: Buffer | null = track.s3KeyMp3
      ? await downloadFromS3(track.s3KeyMp3)
      : null;

    if (!audioBuffer?.length) {
      const source = await resolveDnaAudioSource(track);
      audioBuffer = source?.audioBuffer ?? null;
    }

    if (!audioBuffer?.length) {
      return NextResponse.json(
        { error: "This track has no audio available for voice cloning" },
        { status: 400 }
      );
    }

    // APIMart's createVoice endpoint only accepts 10–240 seconds of audio.
    // The stored duration is the cheap answer; when it is missing (old rows,
    // providers that never reported one) the buffer itself is probed, and if
    // even that fails the clip is cut blindly so the request cannot be
    // rejected for its length.
    const sourceDuration: number | null =
      track.duration && track.duration > 0
        ? track.duration
        : await extractAudioDuration(audioBuffer);

    if (sourceDuration !== null && sourceDuration < VOICE_CLIP_MIN_SECONDS) {
      return NextResponse.json(
        {
          error: `APIMart needs at least ${VOICE_CLIP_MIN_SECONDS} seconds of audio to extract a voice; this track is only ${sourceDuration}s long`,
        },
        { status: 400 }
      );
    }

    const window = voiceClipWindow(vocalStart, sourceDuration);

    // Re-encode only when the upload is not simply the whole track: a clip
    // that already fits and starts at the vocals is cut, everything else goes
    // up untouched so an MP3 keeps its original quality.
    const needsClip =
      window.start > 0 ||
      sourceDuration === null ||
      sourceDuration > VOICE_CLIP_MAX_SECONDS;

    const uploadBuffer = needsClip
      ? await transcodeToMp3(audioBuffer, 192, {
          ...(window.start > 0 ? { startSeconds: window.start } : {}),
          maxSeconds: window.length,
        })
      : audioBuffer;

    const s3Key = `voices/${userId}/track-${track.id}-${Date.now()}.mp3`;
    await uploadToS3(s3Key, uploadBuffer, "audio/mpeg");
    const publicAudioUrl = await getPresignedUrl(s3Key, PUBLIC_URL_TTL_SECONDS);

    const genResult = await createApimartVoice(publicAudioUrl).catch(async (error) => {
      // The row is only written once APIMart accepts the task, so after a
      // rejection nothing references this object. Drop it instead of leaving
      // dead samples in the bucket for the cleanup script to find.
      await deleteFromS3(s3Key).catch(() => {});
      throw error;
    });

    const [voice] = await db
      .insert(clonedVoices)
      .values({
        userId,
        apimartTaskId: genResult.taskId,
        name: requestedName,
        styles,
        describe,
        sourceTrackId: track.id,
        status: "pending",
        sourceAudioUrl: publicAudioUrl,
      })
      .returning();

    await logApi({
      userId,
      type: "generation",
      provider: "apimart",
      endpoint: "/api/voice/from-track",
      request: JSON.stringify({
        trackId: track.id,
        title: track.title,
        route: "createVoice",
        sourceDuration,
        clipStart: window.start,
        clipSeconds: window.length,
        uploadedWholeTrack: !needsClip,
      }),
      response: JSON.stringify({ status: "pending", taskId: genResult.taskId }),
      statusCode: 200,
      duration: Date.now() - startTime,
    });

    return NextResponse.json({ voice });
  } catch (error: any) {
    const errorMessage = error.message || "Voice cloning failed";

    await logApi({
      userId,
      type: "generation",
      provider: "apimart",
      endpoint: "/api/voice/from-track",
      request: JSON.stringify({ trackId: track.id, title: track.title }),
      response: JSON.stringify({ error: errorMessage }),
      statusCode: error.statusCode || 500,
      duration: Date.now() - startTime,
    });

    return NextResponse.json({ error: errorMessage }, { status: error.statusCode || 500 });
  }
}
