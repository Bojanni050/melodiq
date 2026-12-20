import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { clonedVoices } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";
import { uploadToS3, getPresignedUrl, deleteFromS3 } from "@/lib/s3";
import { generatePoYoVoice } from "@/lib/providers/poyo";
import { logApi } from "@/lib/logger";

const ALLOWED_MIME_TYPES = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave"];
const MAX_SIZE_BYTES = 20 * 1024 * 1024;
const PUBLIC_URL_TTL_SECONDS = 7 * 24 * 60 * 60;

function detectExtension(file: File): "mp3" | "wav" | null {
  const type = file.type.toLowerCase();
  if (type.includes("wav")) return "wav";
  if (type.includes("mp3") || type.includes("mpeg")) return "mp3";
  const name = file.name.toLowerCase();
  if (name.endsWith(".wav")) return "wav";
  if (name.endsWith(".mp3")) return "mp3";
  return null;
}

/**
 * Step 2 of PoYo's Suno Voice flow: upload the user's clean recording of the
 * verification phrase and start the voice generation task. The response row
 * stays pending with poyoStage "generate"; polling /api/voice/status/[id]
 * continues through the availability check.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const startTime = Date.now();
  const { id } = await params;
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  const rows = await db
    .select()
    .from(clonedVoices)
    .where(and(eq(clonedVoices.id, id), eq(clonedVoices.userId, userId)))
    .limit(1);
  if (rows.length === 0) {
    return NextResponse.json({ error: "Voice not found" }, { status: 404 });
  }
  const voice = rows[0];
  if (voice.provider !== "poyo") {
    return NextResponse.json({ error: "This voice does not use PoYo verification" }, { status: 400 });
  }
  if (voice.status !== "pending") {
    return NextResponse.json({ error: "This voice is no longer pending" }, { status: 400 });
  }
  if (voice.poyoStage !== "awaiting_verify" || !voice.verifyPhrase) {
    return NextResponse.json({ error: "No verification phrase is ready for this voice" }, { status: 400 });
  }

  const formData = await request.formData();
  const file = formData.get("audio");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "No verification recording provided" }, { status: 400 });
  }
  if (file.size > MAX_SIZE_BYTES) {
    return NextResponse.json({ error: "Recording must be 20MB or smaller" }, { status: 400 });
  }
  if (!ALLOWED_MIME_TYPES.includes(file.type.toLowerCase()) && !detectExtension(file)) {
    return NextResponse.json({ error: "Only mp3 or wav audio is accepted" }, { status: 400 });
  }

  const extension = detectExtension(file) || "mp3";
  let uploadedKey: string | null = null;

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const s3Key = `voices/${userId}/verify-${voice.id}-${Date.now()}.${extension}`;
    await uploadToS3(s3Key, buffer, extension === "wav" ? "audio/wav" : "audio/mpeg");
    uploadedKey = s3Key;
    const verifyUrl = await getPresignedUrl(s3Key, PUBLIC_URL_TTL_SECONDS);

    let gen: { taskId: string };
    try {
      gen = await generatePoYoVoice({
        taskId: voice.apimartTaskId,
        verifyUrl,
        name: voice.name ?? undefined,
        description: voice.describe ?? undefined,
        style: voice.styles ?? undefined,
      });
    } catch (error) {
      await deleteFromS3(s3Key).catch(() => {});
      uploadedKey = null;
      throw error;
    }

    const [updated] = await db
      .update(clonedVoices)
      .set({
        poyoStage: "generate",
        apimartTaskId: gen.taskId,
        verificationAudioUrl: verifyUrl,
        error: null,
        updatedAt: new Date(),
      })
      .where(eq(clonedVoices.id, voice.id))
      .returning();

    await logApi({
      userId,
      type: "generation",
      provider: "poyo",
      endpoint: "/api/voice/[id]/verify",
      request: JSON.stringify({ voiceId: voice.id, fileName: file.name, size: file.size }),
      response: JSON.stringify({ status: "pending", stage: "generate", taskId: gen.taskId }),
      statusCode: 200,
      duration: Date.now() - startTime,
    });

    return NextResponse.json({ voice: updated });
  } catch (error: any) {
    if (uploadedKey) await deleteFromS3(uploadedKey).catch(() => {});
    const errorMessage = error.message || "Could not submit the verification recording";
    await logApi({
      userId,
      type: "generation",
      provider: "poyo",
      endpoint: "/api/voice/[id]/verify",
      request: JSON.stringify({ voiceId: voice.id, fileName: file.name, size: file.size }),
      response: JSON.stringify({ error: errorMessage }),
      statusCode: error.statusCode || 500,
      duration: Date.now() - startTime,
    });
    return NextResponse.json({ error: errorMessage }, { status: error.statusCode || 500 });
  }
}
