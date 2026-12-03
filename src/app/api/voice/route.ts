import { NextResponse } from "next/server";
import { db } from "@/db";
import { clonedVoices, tracks } from "@/db/schema";
import { eq, desc, ne, and } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";

export async function GET() {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  // The source track title travels with the voice so the settings list can say
  // where a voice came from. A voice from a direct upload has no source track,
  // and a voice whose track was deleted keeps its row with a null title.
  //
  // Failed clones are left out: APIMart never produced a persona, so there is
  // no voice to pick, rename or hear — the row is only a record of the attempt.
  // It stays in the table (and in the API log) for diagnosis, but a rejected
  // upload should not end up in a list of voices.
  const rows = await db
    .select({
      voice: clonedVoices,
      sourceTrackTitle: tracks.title,
    })
    .from(clonedVoices)
    .leftJoin(tracks, eq(clonedVoices.sourceTrackId, tracks.id))
    .where(and(eq(clonedVoices.userId, userId), ne(clonedVoices.status, "failed")))
    .orderBy(desc(clonedVoices.createdAt));

  const voices = rows.map((row) => ({
    ...row.voice,
    sourceTrackTitle: row.sourceTrackTitle,
  }));

  return NextResponse.json({ voices });
}
