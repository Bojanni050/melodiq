import { NextResponse } from "next/server";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { releaseTracks, releases, tracks, users } from "@/db/schema";
import { prefixCdn } from "@/lib/cdn";
import { getCdnUrl } from "@/lib/cdn-server";

export const dynamic = "force-dynamic";

// Public, no auth: published album-type releases as lightweight cards for the
// Discover and Explore pages. Full tracklists are deliberately left out —
// /api/discover/releases/[id] is fetched only when an album is played.
export async function GET() {
  const albumRows = await db
    .select({
      id: releases.id,
      title: releases.title,
      artistName: releases.artistName,
      publishedAt: releases.publishedAt,
      s3KeyCover: releases.s3KeyCover,
      ownerArtistAlias: users.artistAlias,
      ownerName: users.name,
    })
    .from(releases)
    .leftJoin(users, eq(users.id, releases.userId))
    .where(and(eq(releases.isPublic, true), eq(releases.type, "album")))
    .orderBy(desc(releases.publishedAt));

  if (albumRows.length === 0) {
    return NextResponse.json({ albums: [] });
  }

  const albumIds = albumRows.map((album) => album.id);

  const trackRows = await db
    .select({
      releaseId: releaseTracks.releaseId,
      trackId: releaseTracks.trackId,
      s3KeyCover: tracks.s3KeyCover,
    })
    .from(releaseTracks)
    .innerJoin(tracks, eq(tracks.id, releaseTracks.trackId))
    .where(and(inArray(releaseTracks.releaseId, albumIds), eq(tracks.releaseStatus, "published")))
    .orderBy(asc(releaseTracks.position));

  const tracksByAlbum = new Map<string, typeof trackRows>();
  for (const row of trackRows) {
    const list = tracksByAlbum.get(row.releaseId) ?? [];
    list.push(row);
    tracksByAlbum.set(row.releaseId, list);
  }

  const cdnUrl = await getCdnUrl();

  return NextResponse.json({
    albums: albumRows.map((album) => {
      const albumTracks = tracksByAlbum.get(album.id) ?? [];
      const hasCover = !!album.s3KeyCover || albumTracks.some((row) => !!row.s3KeyCover);

      return {
        id: album.id,
        title: album.title,
        artistName: album.artistName || album.ownerArtistAlias || album.ownerName || "Unknown Artist",
        publishedAt: album.publishedAt,
        coverUrl: hasCover ? prefixCdn(cdnUrl, `/api/discover/releases/${album.id}/cover`) : null,
        trackCount: albumTracks.length,
        trackIds: albumTracks.map((row) => row.trackId),
      };
    }),
  });
}
