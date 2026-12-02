/**
 * POST /api/tracks/[id]/recover
 *
 * Collects a generation that MelodiQ no longer polls but the provider may still
 * have: a row the timeout sweep marked failed, or one stuck in pending.
 *
 * Why this exists: until 2026-12-02 a finished APIMart task could be thrown away
 * when the generation was started and the tab was then backgrounded for more
 * than the timeout. The audio was paid for and stayed available at the provider,
 * but nothing could ever pull it in again — the single-track GET returns early
 * for a failed row, and the only recovery that existed was for MusicGPT. This
 * endpoint asks the provider again and imports whatever is waiting.
 *
 * Outcomes:
 *   200 { track }      — imported (or the provider reports it failed/done)
 *   409 { error }      — the provider is still working on it
 *   502 { error }      — the provider could not be reached
 *   400 { error }      — nothing to recover (no job id / unsupported provider)
 */

import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { requireAuth } from "@/lib/require-auth";
import { syncApimartTrack } from "@/lib/apimart-track-sync";
import {
  extractPoYoErrorMessage,
  getPoYoStatus,
  getPoYoStatusValue,
} from "@/lib/providers/poyo";
import { syncPoYoTaskResult } from "@/lib/poyo-sync";
import { getOriginalPoYoTaskId } from "@/lib/request-wav-conversion";
import { GENERATION_EXPIRED_ERROR } from "@/lib/generation-timeout";

export const dynamic = "force-dynamic";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;
  const { id } = await params;

  const [track] = await db
    .select()
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, userId)));

  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  if (!track.jobId) {
    return NextResponse.json(
      { error: "Deze track heeft geen generatietaak bij de provider om te herstellen." },
      { status: 400 }
    );
  }

  if (track.provider === "apimart") {
    const outcome = await syncApimartTrack(track, "tracks/recover");

    if (outcome.state === "done" || outcome.state === "failed") {
      return NextResponse.json({ track: outcome.track });
    }
    if (outcome.state === "pending") {
      return NextResponse.json(
        { error: "De generatie loopt bij de provider nog. Probeer het zo opnieuw." },
        { status: 409 }
      );
    }
    if (outcome.state === "expired") {
      // Permanent, and worth saying out loud: this row will never get its
      // audio, so replace the timeout text with that fact instead of leaving
      // the user retrying a recovery that cannot succeed.
      const [updated] = await db
        .update(tracks)
        .set({ error: GENERATION_EXPIRED_ERROR })
        .where(and(eq(tracks.id, id), eq(tracks.userId, userId)))
        .returning();
      return NextResponse.json({ track: updated ?? track });
    }
    return NextResponse.json(
      { error: "Kon de status bij APIMart niet ophalen. Probeer het later opnieuw." },
      { status: 502 }
    );
  }

  if (track.provider === "poyo") {
    const sourceJobId = getOriginalPoYoTaskId(track.jobId);
    let status: unknown;
    try {
      status = await getPoYoStatus(sourceJobId);
    } catch (error: any) {
      console.error(
        `[tracks/recover] PoYo status fetch failed for task ${sourceJobId} (track ${track.id}):`,
        error?.message ?? error
      );
      return NextResponse.json(
        { error: "Kon de status bij de provider niet ophalen. Probeer het later opnieuw." },
        { status: 502 }
      );
    }

    const statusValue = getPoYoStatusValue(status);
    if (statusValue === "completed" || statusValue === "finished") {
      // Syncs every take that shares this task id.
      await syncPoYoTaskResult(sourceJobId, status);
    } else if (statusValue === "failed" || statusValue === "error") {
      await db
        .update(tracks)
        .set({
          status: "failed",
          error: extractPoYoErrorMessage(status) || "Generation failed",
        })
        .where(eq(tracks.id, track.id));
    } else {
      return NextResponse.json(
        { error: "De generatie loopt bij de provider nog. Probeer het zo opnieuw." },
        { status: 409 }
      );
    }

    const [refreshed] = await db
      .select()
      .from(tracks)
      .where(and(eq(tracks.id, id), eq(tracks.userId, userId)));
    return NextResponse.json({ track: refreshed ?? track });
  }

  return NextResponse.json(
    { error: "Herstellen wordt voor deze provider niet ondersteund." },
    { status: 400 }
  );
}
