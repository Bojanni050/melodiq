import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { clonedVoices, dnaModels, tracks } from "@/db/schema";
import { requireAuth } from "@/lib/require-auth";
import { createApimartCover } from "@/lib/providers/apimart";
import { apimartAudioIndexForJobId } from "@/lib/apimart-wav";
import { isApimartCoverVersion } from "@/lib/providers/apimart-cover";
import { getCachedCover, coverResponse } from "@/lib/cover-cache";
import { logApi } from "@/lib/logger";

/**
 * Serves the track's current cover art as an image.
 *
 * The DB (`tracks.coverUrl`) and the card grid both point here, so this route
 * carries two unrelated responsibilities: GET = the image, POST = Style Cover.
 * The image handler was lost once when the POST was added and every card
 * started 405ing, so keep both in this file.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  const result = await db
    // Projected: this route runs once per visible card, and the tracks row
    // carries multi-KB lyrics/DNA blobs that nothing here reads.
    .select({ s3KeyCover: tracks.s3KeyCover, s3KeyCoverThumb: tracks.s3KeyCoverThumb })
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, userId)));

  if (result.length === 0) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const track = result[0];
  if (!track.s3KeyCover) {
    return NextResponse.json({ error: "No cover art available" }, { status: 404 });
  }

  const isThumb = new URL(request.url).searchParams.get("thumb") === "1";
  const s3Key = isThumb && track.s3KeyCoverThumb ? track.s3KeyCoverThumb : track.s3KeyCover;

  try {
    const cover = await getCachedCover(s3Key);
    return coverResponse(request, cover, "private");
  } catch (error: any) {
    console.error(`[cover-cache] failed for track ${id}:`, error?.message ?? error);
    // Return a cacheable 404 so the browser stops retrying on every poll
    return NextResponse.json(
      { error: "Cover not found" },
      {
        status: 404,
        headers: { "Cache-Control": "private, max-age=300" },
      }
    );
  }
}

/**
 * Re-sings a finished APIMart track in a different style (Style Cover).
 *
 * A cover is a new generation, so this never touches the source row: it submits
 * one APIMart task and inserts the two takes it will produce (`task_x` and
 * `task_x:1`), which the normal APIMart polling picks up and stores like any
 * other generation.
 *
 * The words default to the source track's lyrics — a cover with new lyrics is
 * just a new song — but the caller may send its own. The singer is optional: a
 * cloned voice (`personaId`) or one of the user's DNA models (`dnaModelId`),
 * never both, because APIMart rejects the two together.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  const [track] = await db
    .select()
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, auth.userId)));

  if (!track) return NextResponse.json({ error: "Track not found" }, { status: 404 });
  if (track.provider !== "apimart" || !track.jobId?.startsWith("task_")) {
    return NextResponse.json(
      { error: "Only tracks APIMart generated can be covered — the endpoint needs the original task id" },
      { status: 400 }
    );
  }
  if (track.status !== "done") {
    return NextResponse.json({ error: "Wait until the track has finished before covering it" }, { status: 400 });
  }
  if (track.instrumental) {
    return NextResponse.json(
      { error: "The cover endpoint has no instrumental mode — a cover needs a track with vocals" },
      { status: 400 }
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const tags = typeof body?.tags === "string" ? body.tags.trim() : "";
  if (!tags) {
    return NextResponse.json({ error: "Describe the style you want the cover in" }, { status: 400 });
  }

  // An empty string is a deliberate "no lyrics" (instrumental cover); undefined
  // means "keep the words of the source".
  const lyrics =
    typeof body?.lyrics === "string"
      ? body.lyrics.trim() || undefined
      : track.lyrics?.trim() || undefined;
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const version = isApimartCoverVersion(body?.version)
    ? body.version
    : isApimartCoverVersion(track.providerModel)
      ? track.providerModel
      : "v6";

  // A cloned voice may sing the cover, but only one the caller owns and that
  // APIMart has finished building — same check the studio generation does.
  let verifiedPersonaId: string | undefined;
  let verifiedVoiceId: string | null = null;
  let verifiedVoiceName: string | null = null;
  const requestedPersonaId = typeof body?.personaId === "string" ? body.personaId.trim() : "";
  if (requestedPersonaId) {
    const [ownedVoice] = await db
      .select({ id: clonedVoices.id, name: clonedVoices.name })
      .from(clonedVoices)
      .where(
        and(
          eq(clonedVoices.userId, auth.userId),
          eq(clonedVoices.personaId, requestedPersonaId),
          eq(clonedVoices.status, "completed")
        )
      );
    if (!ownedVoice) {
      return NextResponse.json({ error: "That cloned voice is not ready yet" }, { status: 400 });
    }
    verifiedPersonaId = requestedPersonaId;
    verifiedVoiceId = ownedVoice.id;
    verifiedVoiceName = ownedVoice.name?.trim() || null;
  }

  // A DNA model sings instead of the persona, and APIMart rejects the two
  // together, so this is a choice rather than an addition. The row id is what
  // the tracks point at; the APIMart model id is what the request needs.
  const requestedDnaModelId = typeof body?.dnaModelId === "string" ? body.dnaModelId.trim() : "";
  let verifiedDnaModelId: string | undefined;
  let verifiedDnaModelRowId: string | null = null;
  if (requestedDnaModelId) {
    if (verifiedPersonaId) {
      return NextResponse.json(
        { error: "A DNA model and a cloned voice cannot both sing a cover — pick one" },
        { status: 400 }
      );
    }
    const [ownedModel] = await db
      .select({ id: dnaModels.id, modelId: dnaModels.modelId })
      .from(dnaModels)
      .where(
        and(
          eq(dnaModels.userId, auth.userId),
          eq(dnaModels.id, requestedDnaModelId),
          eq(dnaModels.status, "completed")
        )
      );
    if (!ownedModel?.modelId) {
      return NextResponse.json({ error: "That DNA model is not ready yet" }, { status: 400 });
    }
    verifiedDnaModelId = ownedModel.modelId;
    verifiedDnaModelRowId = ownedModel.id;
  }

  // Always false past the guard above; kept as a name so the row values below
  // read the same as in the studio generation paths.
  const instrumental = false;
  const baseTitle = (title || track.title?.trim() || "Untitled").slice(0, 240);

  try {
    const result = await createApimartCover({
      taskId: track.jobId.split(":")[0],
      audioIndex: apimartAudioIndexForJobId(track.jobId),
      version,
      tags,
      lyrics: instrumental ? undefined : lyrics,
      title: baseTitle,
      personaId: verifiedPersonaId,
      customModelId: verifiedDnaModelId,
      negativeTags: typeof body?.negativeTags === "string" ? body.negativeTags : undefined,
      vocalGender: track.vocalGender === "male" ? "Male" : track.vocalGender === "female" ? "Female" : undefined,
    });

    // Both takes answer "which voice sang this" the way a normal generation
    // does, so the DNA ranking and the library chip keep working.
    const voiceFields = {
      ownVoice: instrumental ? null : Boolean(verifiedPersonaId || verifiedDnaModelId),
      voiceId: instrumental ? null : verifiedVoiceId,
      voiceName: instrumental ? null : verifiedVoiceName,
    };
    const modelFields = { dnaModelId: verifiedDnaModelRowId };
    const shared = {
      userId: auth.userId,
      workspaceId: track.workspaceId,
      provider: "apimart" as const,
      providerModel: version,
      prompt: tags,
      lyrics: instrumental ? null : (lyrics ?? null),
      instrumental,
      artistName: track.artistName,
      composerName: track.composerName,
      writerName: track.writerName,
      vocalGender: track.vocalGender,
      status: "generating" as const,
      ...voiceFields,
      ...modelFields,
    };

    const [first, second] = await Promise.all([
      db
        .insert(tracks)
        .values({ ...shared, title: `${baseTitle} (cover)`, jobId: result.taskId })
        .returning(),
      db
        .insert(tracks)
        .values({ ...shared, title: `${baseTitle} (cover 2)`, jobId: `${result.taskId}:1` })
        .returning(),
    ]);

    await logApi({
      userId: auth.userId,
      type: "generation",
      provider: "apimart",
      endpoint: "/api/tracks/[id]/cover",
      request: JSON.stringify({
        trackId: id,
        sourceTaskId: track.jobId,
        version,
        tags,
        title: baseTitle,
        personaId: verifiedPersonaId,
        dnaModelId: verifiedDnaModelRowId,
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
      endpoint: "/api/tracks/[id]/cover",
      request: JSON.stringify({ trackId: id, tags }),
      response: JSON.stringify({ error: message }),
      statusCode: error?.statusCode || 500,
      duration: Date.now() - startedAt,
    });
    return NextResponse.json({ error: message }, { status: error?.statusCode || 500 });
  }
}
