import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { requireAuth } from "@/lib/require-auth";
import { getCachedCover, coverResponse } from "@/lib/cover-cache";
import { submitStyleCover } from "@/lib/style-cover";

/**
 * Serves the track's current cover art as an image.
 *
 * The DB (`tracks.coverUrl`) and the card grid both point here, so this GET is
 * load-bearing: it was lost once when a POST was added to this file and every
 * card started 405ing.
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
 * @deprecated Style Cover moved to POST /api/tracks/[id]/style-cover.
 *
 * Kept as a shim for browser tabs still running the build that posted here
 * (commit 9d9a0a9). Remove once those can no longer be open — the dialog has
 * pointed at the new path since this change.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return submitStyleCover(request, id);
}
