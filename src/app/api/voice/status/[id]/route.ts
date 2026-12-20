import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { clonedVoices } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";
import { getApimartTaskStatus } from "@/lib/providers/apimart";
import {
  checkPoYoVoice,
  extractPoYoVoiceResult,
  getPoYoVoiceTask,
} from "@/lib/providers/poyo";

type VoiceRow = typeof clonedVoices.$inferSelect;

// The APIMart createVoice docs don't pin down the exact field name for the
// resulting persona id — they explicitly warn that there is no "fixed
// result.voice_id response format". So probe the likely candidates, both at
// the top level and one level deeper, and log the raw result whenever a task
// completes so we can confirm which field it actually is.
function extractPersonaId(result: any): string | null {
  if (!result || typeof result !== "object") return null;

  const direct =
    result.persona_id ??
    result.personaId ??
    result.audio_id ??
    result.audioId ??
    result.voice_id ??
    result.voiceId ??
    result.id ??
    (Array.isArray(result.music) ? result.music[0]?.audio_id ?? result.music[0]?.id : null);

  if (typeof direct === "string" && direct) return direct;

  // Some responses nest the persona in a list or an object.
  const nested = [
    ...(Array.isArray(result.voices) ? result.voices : []),
    ...(Array.isArray(result.voice_list) ? result.voice_list : []),
    ...(Array.isArray(result.personas) ? result.personas : []),
    result.persona,
    result.voice,
  ].filter((entry) => entry && typeof entry === "object");

  for (const entry of nested) {
    const id =
      entry.persona_id ?? entry.personaId ?? entry.voice_id ?? entry.voiceId ?? entry.audio_id ?? entry.id;
    if (typeof id === "string" && id) return id;
  }

  return null;
}

async function completeVoice(voice: VoiceRow, userId: string, personaId: string) {
  // The first voice to complete selects itself, so a user with existing
  // clones keeps hearing their voice without touching a picker. Once a
  // selection exists it is never stolen — choosing is /api/voice/select.
  const existingSelection = await db
    .select({ id: clonedVoices.id })
    .from(clonedVoices)
    .where(and(eq(clonedVoices.userId, userId), eq(clonedVoices.isSelected, true)))
    .limit(1);

  const [updated] = await db
    .update(clonedVoices)
    .set({
      status: "completed",
      personaId,
      error: null,
      poyoStage: null,
      ...(existingSelection.length === 0 ? { isSelected: true } : {}),
      updatedAt: new Date(),
    })
    .where(eq(clonedVoices.id, voice.id))
    .returning();

  return NextResponse.json({ voice: updated });
}

async function failVoice(voice: VoiceRow, error: string) {
  const [updated] = await db
    .update(clonedVoices)
    .set({ status: "failed", error, updatedAt: new Date() })
    .where(eq(clonedVoices.id, voice.id))
    .returning();

  return NextResponse.json({ voice: updated });
}

async function pollPoYoVoice(voice: VoiceRow, userId: string) {
  const payload = await getPoYoVoiceTask(voice.apimartTaskId);
  const result = extractPoYoVoiceResult(payload);

  console.log(
    `[voice/status] PoYo voice ${voice.id} stage=${voice.poyoStage ?? "none"} task=${voice.apimartTaskId} → status=${result.status} voice_status=${result.voiceStatus ?? "none"} phrase=${Boolean(result.validateInfo)} voice=${Boolean(result.voiceId)} available=${result.isAvailable ?? "unknown"} error=${result.error ?? "none"}`
  );

  const taskFailed = result.status === "failed";
  const taskFinished = result.status === "finished";

  if (voice.poyoStage === "validate") {
    // The phrase can arrive before the task flips to finished.
    if (result.validateInfo) {
      const [updated] = await db
        .update(clonedVoices)
        .set({
          poyoStage: "awaiting_verify",
          verifyPhrase: result.validateInfo,
          error: null,
          updatedAt: new Date(),
        })
        .where(eq(clonedVoices.id, voice.id))
        .returning();
      return NextResponse.json({ voice: updated });
    }
    if (taskFailed) return failVoice(voice, result.error || "PoYo voice validation failed");
    if (taskFinished) return failVoice(voice, "PoYo did not return a verification phrase");
    return NextResponse.json({ voice });
  }

  if (voice.poyoStage === "generate") {
    if (result.voiceId) {
      // Keep the voice id before the check so a check failure can still
      // complete the voice — the generated id already exists at PoYo.
      try {
        const check = await checkPoYoVoice({ taskId: voice.apimartTaskId });
        const [updated] = await db
          .update(clonedVoices)
          .set({
            personaId: result.voiceId,
            poyoStage: "check",
            apimartTaskId: check.taskId,
            error: null,
            updatedAt: new Date(),
          })
          .where(eq(clonedVoices.id, voice.id))
          .returning();
        return NextResponse.json({ voice: updated });
      } catch (checkError: any) {
        console.warn(`[voice/status] PoYo availability check could not start for ${voice.id}:`, checkError?.message ?? checkError);
        return completeVoice(voice, userId, result.voiceId);
      }
    }
    if (taskFailed) return failVoice(voice, result.error || "PoYo voice generation failed");
    if (taskFinished) return failVoice(voice, "PoYo did not return a voice id");
    return NextResponse.json({ voice });
  }

  if (voice.poyoStage === "check") {
    if (result.isAvailable === false) {
      return failVoice(voice, "PoYo reports this voice is no longer available");
    }
    if (result.isAvailable === true && voice.personaId) {
      return completeVoice(voice, userId, voice.personaId);
    }
    // If the check itself failed or finished without a value, do not discard a
    // voice id PoYo already generated: complete it and let music generation
    // report any real availability problem.
    if ((taskFailed || taskFinished) && voice.personaId) {
      return completeVoice(voice, userId, voice.personaId);
    }
    if (taskFailed) return failVoice(voice, result.error || "PoYo voice check failed");
    return NextResponse.json({ voice });
  }

  if (taskFailed) return failVoice(voice, result.error || "PoYo voice task failed");
  return NextResponse.json({ voice });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  const rows = await db
    .select()
    .from(clonedVoices)
    .where(and(eq(clonedVoices.id, id), eq(clonedVoices.userId, userId)));

  if (rows.length === 0) {
    return NextResponse.json({ error: "Voice not found" }, { status: 404 });
  }

  const voice = rows[0];
  if (voice.status !== "pending") {
    return NextResponse.json({ voice });
  }

  try {
    if (voice.provider === "poyo") {
      return await pollPoYoVoice(voice, userId);
    }

    const status = await getApimartTaskStatus(voice.apimartTaskId);

    // Log every poll, not just the successful one: a createVoice task that
    // never completes is the hard case to debug, and the raw payload is the
    // only thing that shows what APIMart actually returns.
    console.log(
      `[voice/status] task ${voice.apimartTaskId} → status=${status.status} raw=${JSON.stringify(status.rawResult ?? null)} error=${status.error ?? "none"}`
    );

    if (status.status === "completed") {
      const personaId = extractPersonaId(status.rawResult);
      if (personaId) return completeVoice(voice, userId, personaId);
      return failVoice(voice, "APIMart did not return a usable persona id");
    }

    if (status.status === "failed") {
      return failVoice(voice, status.error || "Voice cloning failed");
    }

    return NextResponse.json({ voice });
  } catch (e: any) {
    console.error(`[voice/status] polling failed for voice ${voice.id}:`, e?.message ?? e);
    return NextResponse.json({ voice });
  }
}
