export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";
import { transcribeLyricsFromAudio } from "@/lib/lyrics-transcription";

/**
 * Transcribes a track's lyrics from its rendered audio with the Track DNA LLM
 * model (the audio-capable one). If the track already has lyrics the client
 * has to confirm first and send `{ overwrite: true }`; without that the route
 * answers 409 so a stale row can never be overwritten silently.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;
  const { id } = await params;

  const [track] = await db
    .select({
      status: tracks.status,
      instrumental: tracks.instrumental,
      lyrics: tracks.lyrics,
    })
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, userId)))
    .limit(1);

  if (!track) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }
  if (track.status !== "done") {
    return NextResponse.json({ error: "Track isn't ready yet" }, { status: 400 });
  }
  if (track.instrumental) {
    return NextResponse.json(
      { error: "This track is marked as instrumental — there are no vocals to transcribe." },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const overwrite = body && typeof body === "object" && (body as { overwrite?: unknown }).overwrite === true;
  if (track.lyrics?.trim() && !overwrite) {
    return NextResponse.json(
      {
        error: "This track already has lyrics. Confirm to overwrite them.",
        code: "LYRICS_EXIST",
      },
      { status: 409 }
    );
  }

  try {
    const lyrics = await transcribeLyricsFromAudio(id);
    return NextResponse.json({ trackId: id, lyrics });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Lyrics transcription failed" },
      { status: 502 }
    );
  }
}
