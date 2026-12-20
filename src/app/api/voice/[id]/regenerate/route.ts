import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { clonedVoices } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";
import { regeneratePoYoVoicePhrase } from "@/lib/providers/poyo";
import { logApi } from "@/lib/logger";

/**
 * Asks PoYo for a replacement verification phrase when the shown one expired
 * or cannot be recorded. The original Validate Voice task id is reused; the
 * returned task id becomes the active phrase task for the next recording.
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
  if (voice.poyoStage !== "awaiting_verify") {
    return NextResponse.json({ error: "No verification phrase is ready for this voice" }, { status: 400 });
  }
  if (!voice.poyoValidateTaskId) {
    return NextResponse.json({ error: "Missing the original validation task" }, { status: 400 });
  }

  try {
    const regenerated = await regeneratePoYoVoicePhrase({ taskId: voice.poyoValidateTaskId });
    const [updated] = await db
      .update(clonedVoices)
      .set({
        poyoStage: "validate",
        apimartTaskId: regenerated.taskId,
        verifyPhrase: null,
        verificationAudioUrl: null,
        error: null,
        updatedAt: new Date(),
      })
      .where(eq(clonedVoices.id, voice.id))
      .returning();

    await logApi({
      userId,
      type: "generation",
      provider: "poyo",
      endpoint: "/api/voice/[id]/regenerate",
      request: JSON.stringify({ voiceId: voice.id }),
      response: JSON.stringify({ status: "pending", stage: "validate", taskId: regenerated.taskId }),
      statusCode: 200,
      duration: Date.now() - startTime,
    });

    return NextResponse.json({ voice: updated });
  } catch (error: any) {
    const errorMessage = error.message || "Could not regenerate the verification phrase";
    await logApi({
      userId,
      type: "generation",
      provider: "poyo",
      endpoint: "/api/voice/[id]/regenerate",
      request: JSON.stringify({ voiceId: voice.id }),
      response: JSON.stringify({ error: errorMessage }),
      statusCode: error.statusCode || 500,
      duration: Date.now() - startTime,
    });
    return NextResponse.json({ error: errorMessage }, { status: error.statusCode || 500 });
  }
}
