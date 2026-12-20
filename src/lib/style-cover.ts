import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { clonedVoices, dnaModels, tracks } from "@/db/schema";
import { requireAuth } from "@/lib/require-auth";
import { createApimartCover, createApimartUploadCover } from "@/lib/providers/apimart";
import { apimartAudioIndexForJobId } from "@/lib/apimart-wav";
import { isApimartCoverVersion } from "@/lib/providers/apimart-cover";
import { pickInspoAudioSource } from "@/lib/inspo-audio-source";
import { getPresignedUrl } from "@/lib/s3";
import { logApi } from "@/lib/logger";

/**
 * Re-sings a finished track in a different style (Style Cover).
 *
 * Lives here rather than in a route file so three entry points can share it:
 * /api/tracks/[id]/style-cover (current), the old /api/tracks/[id]/cover POST
 * shim kept for tabs that are still open on the previous build, and
 * /api/tracks/cover-from-file, which starts a cover from a raw upload.
 *
 * A cover is a new generation, so this never touches the source row: it
 * submits one APIMart task and inserts the two takes it will produce (`task_x`
 * and `task_x:1`), which the normal APIMart polling picks up and stores like
 * any other generation.
 *
 * Two routes to APIMart exist. A track APIMart itself generated is covered
 * through `coverSong`, which references the source generation by task id and
 * needs nothing from our storage. Everything else — uploads and other
 * providers, plus instrumental APIMart tracks, which coverSong cannot handle —
 * goes through `uploadCover`, which fetches the audio from our own S3 copy via
 * a presigned URL.
 */

/** How long the presigned source URL stays fetchable by APIMart (7 days, same as DNA training). */
export const COVER_SOURCE_URL_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface CoverSingerResult {
  response?: NextResponse;
  personaId?: string;
  voiceId?: string | null;
  voiceName?: string | null;
  dnaModelId?: string;
  dnaModelRowId?: string | null;
}

/**
 * A cloned voice may sing the cover, but only one the caller owns and that
 * APIMart has finished building — same check the studio generation does. A DNA
 * model sings instead of the persona, and APIMart rejects the two together, so
 * this is a choice rather than an addition. The row id is what the tracks
 * point at; the APIMart model id is what the request needs.
 */
export async function verifyCoverSinger(
  userId: string,
  body: Record<string, unknown> | null
): Promise<CoverSingerResult> {
  const requestedPersonaId = typeof body?.personaId === "string" ? body.personaId.trim() : "";
  let personaId: string | undefined;
  let voiceId: string | null = null;
  let voiceName: string | null = null;
  if (requestedPersonaId) {
    const [ownedVoice] = await db
      .select({ id: clonedVoices.id, name: clonedVoices.name })
      .from(clonedVoices)
      .where(
        and(
          eq(clonedVoices.userId, userId),
          eq(clonedVoices.personaId, requestedPersonaId),
          eq(clonedVoices.status, "completed")
        )
      );
    if (!ownedVoice) {
      return { response: NextResponse.json({ error: "That cloned voice is not ready yet" }, { status: 400 }) };
    }
    personaId = requestedPersonaId;
    voiceId = ownedVoice.id;
    voiceName = ownedVoice.name?.trim() || null;
  }

  const requestedDnaModelId = typeof body?.dnaModelId === "string" ? body.dnaModelId.trim() : "";
  if (requestedDnaModelId) {
    if (personaId) {
      return {
        response: NextResponse.json(
          { error: "A DNA model and a cloned voice cannot both sing a cover — pick one" },
          { status: 400 }
        ),
      };
    }
    const [ownedModel] = await db
      .select({ id: dnaModels.id, modelId: dnaModels.modelId })
      .from(dnaModels)
      .where(
        and(
          eq(dnaModels.userId, userId),
          eq(dnaModels.id, requestedDnaModelId),
          eq(dnaModels.status, "completed")
        )
      );
    if (!ownedModel?.modelId) {
      return { response: NextResponse.json({ error: "That DNA model is not ready yet" }, { status: 400 }) };
    }
    return { personaId, voiceId, voiceName, dnaModelId: ownedModel.modelId, dnaModelRowId: ownedModel.id };
  }

  return { personaId, voiceId, voiceName };
}

export interface CoverRowBase {
  userId: string;
  workspaceId: string | null;
  providerModel: string;
  prompt: string;
  lyrics: string | null;
  instrumental: boolean;
  artistName?: string | null;
  composerName?: string | null;
  writerName?: string | null;
  vocalGender?: string | null;
  ownVoice: boolean | null;
  voiceId: string | null;
  voiceName: string | null;
  dnaModelId: string | null;
}

/**
 * A submitted APIMart cover always yields two takes, so two rows are inserted
 * up front with the job ids the polling expects (`task_x` and `task_x:1`).
 */
export async function insertCoverRows(base: CoverRowBase, taskId: string, baseTitle: string) {
  const shared = {
    userId: base.userId,
    workspaceId: base.workspaceId,
    provider: "apimart" as const,
    providerModel: base.providerModel,
    prompt: base.prompt,
    lyrics: base.lyrics,
    instrumental: base.instrumental,
    artistName: base.artistName ?? null,
    composerName: base.composerName ?? null,
    writerName: base.writerName ?? null,
    vocalGender: base.vocalGender ?? null,
    status: "generating" as const,
    ownVoice: base.ownVoice,
    voiceId: base.voiceId,
    voiceName: base.voiceName,
    dnaModelId: base.dnaModelId,
  };

  return Promise.all([
    db.insert(tracks).values({ ...shared, title: `${baseTitle} (cover)`, jobId: taskId }).returning(),
    db
      .insert(tracks)
      .values({ ...shared, title: `${baseTitle} (cover 2)`, jobId: `${taskId}:1` })
      .returning(),
  ]);
}

export async function submitStyleCover(request: NextRequest, id: string) {
  const startedAt = Date.now();
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const [track] = await db
    .select()
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, auth.userId)));

  if (!track) return NextResponse.json({ error: "Track not found" }, { status: 404 });
  if (track.status !== "done") {
    return NextResponse.json({ error: "Wait until the track has finished before covering it" }, { status: 400 });
  }

  // A vocal APIMart generation is referenced by its task id; everything else
  // is covered from our own copy of the audio via uploadCover.
  const useTaskCover = track.provider === "apimart" && track.jobId?.startsWith("task_") && !track.instrumental;
  let sourceAudioKey: string | undefined;
  if (!useTaskCover) {
    const source = pickInspoAudioSource(track);
    if (!source) {
      return NextResponse.json(
        { error: "This track has no audio in storage, so it cannot be covered" },
        { status: 400 }
      );
    }
    sourceAudioKey = source.s3Key;
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const tags = typeof body?.tags === "string" ? body.tags.trim() : "";
  if (!tags) {
    return NextResponse.json({ error: "Describe the style you want the cover in" }, { status: 400 });
  }

  // An empty string is a deliberate "no lyrics"; undefined means "keep the
  // words of the source". Without any words at all the cover goes
  // instrumental — custom mode demands a prompt otherwise.
  const lyrics =
    typeof body?.lyrics === "string"
      ? body.lyrics.trim() || undefined
      : track.lyrics?.trim() || undefined;
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const version = isApimartCoverVersion(body?.version)
    ? body.version
    : isApimartCoverVersion(track.providerModel)
      ? track.providerModel
      : "v6.1";

  const singer = await verifyCoverSinger(auth.userId, body);
  if (singer.response) return singer.response;

  // Only false on the coverSong path, where the guard above already turned
  // instrumentals away; uploadCover covers a silent source as a purely
  // musical take.
  const coverInstrumental = useTaskCover ? false : Boolean(track.instrumental) || !lyrics;
  const baseTitle = (title || track.title?.trim() || "Untitled").slice(0, 240);

  try {
    const result = useTaskCover
      ? await createApimartCover({
          taskId: track.jobId!.split(":")[0],
          audioIndex: apimartAudioIndexForJobId(track.jobId!),
          version,
          tags,
          lyrics,
          title: baseTitle,
          personaId: singer.personaId,
          customModelId: singer.dnaModelId,
          negativeTags: typeof body?.negativeTags === "string" ? body.negativeTags : undefined,
          vocalGender:
            track.vocalGender === "male" ? "Male" : track.vocalGender === "female" ? "Female" : undefined,
        })
      : await createApimartUploadCover({
          audioUrl: await getPresignedUrl(sourceAudioKey!, COVER_SOURCE_URL_TTL_SECONDS),
          version,
          tags,
          lyrics,
          title: baseTitle,
          instrumental: coverInstrumental,
          personaId: singer.personaId,
          customModelId: singer.dnaModelId,
          negativeTags: typeof body?.negativeTags === "string" ? body.negativeTags : undefined,
          vocalGender:
            track.vocalGender === "male" ? "Male" : track.vocalGender === "female" ? "Female" : undefined,
        });

    // Both takes answer "which voice sang this" the way a normal generation
    // does, so the DNA ranking and the library chip keep working.
    const [first, second] = await insertCoverRows(
      {
        userId: auth.userId,
        workspaceId: track.workspaceId,
        providerModel: version,
        prompt: tags,
        lyrics: coverInstrumental ? null : (lyrics ?? null),
        instrumental: coverInstrumental,
        artistName: track.artistName,
        composerName: track.composerName,
        writerName: track.writerName,
        vocalGender: track.vocalGender,
        // Kept as a name so the row values read the same as the studio
        // generation paths; always false past the guards above.
        ownVoice: coverInstrumental ? null : Boolean(singer.personaId || singer.dnaModelId),
        voiceId: coverInstrumental ? null : singer.voiceId ?? null,
        voiceName: coverInstrumental ? null : singer.voiceName ?? null,
        dnaModelId: singer.dnaModelRowId ?? null,
      },
      result.taskId,
      baseTitle
    );

    await logApi({
      userId: auth.userId,
      type: "generation",
      provider: "apimart",
      endpoint: "/api/tracks/[id]/style-cover",
      request: JSON.stringify({
        trackId: id,
        route: useTaskCover ? "coverSong" : "uploadCover",
        sourceTaskId: useTaskCover ? track.jobId : sourceAudioKey,
        version,
        tags,
        title: baseTitle,
        personaId: singer.personaId,
        dnaModelId: singer.dnaModelRowId,
        lyrics: lyrics ? `${lyrics.length} chars` : null,
      }),
      response: JSON.stringify({ status: "generating", taskId: result.taskId }),
      statusCode: 200,
      duration: Date.now() - startedAt,
    });

    return NextResponse.json({ tracks: [first[0], second[0]] });
  } catch (error: any) {
    const message = error?.message || "Cover generation failed";
    await logApi({
      userId: auth.userId,
      type: "generation",
      provider: "apimart",
      endpoint: "/api/tracks/[id]/style-cover",
      request: JSON.stringify({ trackId: id, tags }),
      response: JSON.stringify({ error: message }),
      statusCode: error?.statusCode || 500,
      duration: Date.now() - startedAt,
    });
    return NextResponse.json({ error: message }, { status: error?.statusCode || 500 });
  }
}
