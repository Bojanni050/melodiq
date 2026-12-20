import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/require-auth";
import { createApimartUploadCover } from "@/lib/providers/apimart";
import { isApimartCoverVersion } from "@/lib/providers/apimart-cover";
import { verifyCoverSinger, insertCoverRows, COVER_SOURCE_URL_TTL_SECONDS } from "@/lib/style-cover";
import { uploadToS3, getPresignedUrl } from "@/lib/s3";
import { transcodeToMp3 } from "@/lib/transcode";
import { detectAudioFormatFromBuffer } from "@/lib/audio-format";
import { extractAudioDuration } from "@/lib/audio-duration";
import { ensureDefaultWorkspaceForUser } from "@/lib/workspaces";
import { logApi } from "@/lib/logger";

/**
 * Starts a Style Cover straight from an uploaded audio file.
 *
 * APIMart's coverSong endpoint can only re-sing one of its own generations,
 * and /api/tracks/[id]/style-cover only covers tracks that already exist in
 * the library. This route is the missing door: any audio file the user has —
 * a stem, an old recording, another provider's take — becomes a cover in a
 * style they describe, with the option of a cloned voice or DNA model
 * singing it.
 *
 * APIMart's uploadCover endpoint fetches the source from a URL, so the file
 * is stored in our S3 first and presigned for a week. Any container is
 * accepted; whatever is not already an MP3 is transcoded to 320kbps, the same
 * contract the rest of the app feeds APIMart.
 *
 * A cover is a new generation: one APIMart task, two takes, inserted as rows
 * with `task_x`/`task_x:1` job ids so the normal polling stores them like any
 * other generation.
 */

/** APIMart rejects sources longer than 8 minutes for uploadCover. */
const MAX_SOURCE_SECONDS = 480;
/** Guard rail against runaway request bodies before anything is processed. */
const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Send the cover source as multipart form data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Attach an audio file to cover" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "That file is too large to cover" }, { status: 413 });
  }

  const str = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const tags = str("tags");
  if (!tags) {
    return NextResponse.json({ error: "Describe the style you want the cover in" }, { status: 400 });
  }
  const lyrics = str("lyrics") || undefined;
  const requestedTitle = str("title");
  // Without words the cover is a purely musical take: custom mode demands a
  // prompt otherwise, and a file has no lyrics to fall back on.
  const coverInstrumental = !lyrics;

  const singer = await verifyCoverSinger(userId, {
    personaId: str("personaId") || undefined,
    dnaModelId: str("dnaModelId") || undefined,
  });
  if (singer.response) return singer.response;

  // Sliders arrive as 0–1 floats (the Studio form converts); clamp defensively
  // so a raw percentage can never silently pin a weight at the 1 ceiling.
  const weight = (key: string) => {
    const raw = Number(form.get(key));
    return Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : undefined;
  };

  const buffer = Buffer.from(await file.arrayBuffer());
  const format = detectAudioFormatFromBuffer(buffer);
  if (!format) {
    return NextResponse.json({ error: "That file is not a supported audio format" }, { status: 400 });
  }

  const sourceDuration = await extractAudioDuration(buffer, format);
  if (sourceDuration !== null && sourceDuration > MAX_SOURCE_SECONDS) {
    return NextResponse.json(
      { error: "APIMart covers sources of at most 8 minutes — trim the file first" },
      { status: 400 }
    );
  }

  try {
    // An MP3 uploads as-is; re-encoding it would be a pointless lossy step.
    let mp3Buffer: Buffer = buffer;
    if (format !== "mp3") {
      try {
        mp3Buffer = await transcodeToMp3(buffer, 320);
      } catch (error) {
        console.error(`[cover-from-file] ${userId}: transcode of ${format} failed:`, error);
        return NextResponse.json(
          { error: `Could not convert that ${format.toUpperCase()} file to MP3` },
          { status: 400 }
        );
      }
    }

    const s3Key = `covers/${userId}/source-${Date.now()}.mp3`;
    await uploadToS3(s3Key, mp3Buffer, "audio/mpeg");

    const fallbackTitle = file.name.replace(/\.[^./\\]+$/, "").trim();
    const baseTitle = (requestedTitle || fallbackTitle || "Cover").slice(0, 240);
    const requestedVersion = form.get("version");
    const version = isApimartCoverVersion(requestedVersion) ? requestedVersion : "v6.1";

    const result = await createApimartUploadCover({
      // Presigned for 7 days so APIMart can fetch it whenever the task queue
      // gets to it; the cover starts immediately after this presign.
      audioUrl: await getPresignedUrl(s3Key, COVER_SOURCE_URL_TTL_SECONDS),
      version,
      tags,
      lyrics,
      title: baseTitle,
      instrumental: coverInstrumental,
      personaId: singer.personaId,
      customModelId: singer.dnaModelId,
      negativeTags: str("negativeTags") || undefined,
      vocalGender: str("vocalGender") === "female" ? "Female" : str("vocalGender") === "male" ? "Male" : undefined,
      styleWeight: weight("styleWeight"),
      weirdness: weight("weirdness"),
      audioWeight: weight("audioWeight"),
    });

    const workspace = await ensureDefaultWorkspaceForUser(userId);
    const [first, second] = await insertCoverRows(
      {
        userId,
        workspaceId: workspace.id,
        providerModel: version,
        prompt: tags,
        lyrics: lyrics ?? null,
        instrumental: coverInstrumental,
        artistName: str("artistName") || undefined,
        composerName: null,
        writerName: str("writerName") || undefined,
        ownVoice: coverInstrumental ? null : Boolean(singer.personaId || singer.dnaModelId),
        voiceId: coverInstrumental ? null : singer.voiceId ?? null,
        voiceName: coverInstrumental ? null : singer.voiceName ?? null,
        dnaModelId: singer.dnaModelRowId ?? null,
      },
      result.taskId,
      baseTitle
    );

    await logApi({
      userId,
      type: "generation",
      provider: "apimart",
      endpoint: "/api/tracks/cover-from-file",
      request: JSON.stringify({
        route: "uploadCover",
        filename: file.name,
        bytes: file.size,
        format,
        duration: sourceDuration,
        version,
        tags,
        title: baseTitle,
        personaId: singer.personaId,
        dnaModelId: singer.dnaModelRowId,
        lyrics: lyrics ? `${lyrics.length} chars` : null,
        negativeTags: str("negativeTags") || null,
        styleWeight: weight("styleWeight"),
        weirdness: weight("weirdness"),
        audioWeight: weight("audioWeight"),
      }),
      response: JSON.stringify({ status: "generating", taskId: result.taskId }),
      statusCode: 200,
      duration: Date.now() - startedAt,
    });

    return NextResponse.json({ tracks: [first[0], second[0]] });
  } catch (error: any) {
    const message = error?.message || "Cover generation failed";
    await logApi({
      userId,
      type: "generation",
      provider: "apimart",
      endpoint: "/api/tracks/cover-from-file",
      request: JSON.stringify({ filename: file.name, tags }),
      response: JSON.stringify({ error: message }),
      statusCode: error?.statusCode || 500,
      duration: Date.now() - startedAt,
    });
    return NextResponse.json({ error: message }, { status: error?.statusCode || 500 });
  }
}
