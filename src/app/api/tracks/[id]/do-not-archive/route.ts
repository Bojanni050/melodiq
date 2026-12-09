import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";

// PATCH — zet of wis de "do not archive"-vlag van een track.
//
// De vlag beschermt een track tegen (bulk)archiveren: de Smart Archive slaat
// hem over en de bestaande archive-routes zijn hier niet van afhankelijk, dus
// er wordt niets aan de track zelf verwijderd of gewijzigd. Standaard staat de
// vlag uit; dit endpoint wisselt hem alleen.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  // id + userId in dezelfde query: een client-supplied id alleen is nooit
  // voldoende (zelfde IDOR-patroom als de rest van de API).
  const owned = await db
    .select({ id: tracks.id })
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, userId)))
    .limit(1);

  if (!owned[0]) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  let doNotArchive: unknown;
  try {
    ({ doNotArchive } = await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof doNotArchive !== "boolean") {
    return NextResponse.json({ error: "doNotArchive must be a boolean" }, { status: 400 });
  }

  try {
    await db
      .update(tracks)
      .set({ doNotArchive })
      .where(and(eq(tracks.id, id), eq(tracks.userId, userId)));
    return NextResponse.json({ success: true, doNotArchive });
  } catch (error: any) {
    console.error(`[do-not-archive] failed to update track ${id}:`, error?.message ?? error);
    return NextResponse.json({ error: "Failed to update track" }, { status: 500 });
  }
}
