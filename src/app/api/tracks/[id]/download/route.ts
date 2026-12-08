import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getPresignedUrl } from "@/lib/s3";
import { requireAuth } from "@/lib/require-auth";
import { contentTypeForFormat } from "@/lib/audio-format";

const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "flac", "ogg", "m4a", "webm"]);

/**
 * The extension in the object key is what the bytes actually are: every write
 * path names the key after the detected container. The DB `format` columns used
 * to be a provider hint (APIMart claimed audio/mpeg for WAV exports), so never
 * let them name a download on their own.
 */
function formatFromKey(key: string, fallback: string): string {
  const ext = key.split(".").pop()?.toLowerCase();
  return ext && AUDIO_EXTENSIONS.has(ext) ? ext : fallback;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const hd = searchParams.get("hd") === "true";

  const reqFormat = searchParams.get("format")?.toLowerCase();

  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  const result = await db
    .select({
      title: tracks.title,
      s3Key: tracks.s3Key,
      s3KeyHd: tracks.s3KeyHd,
      s3KeyOgg: tracks.s3KeyOgg,
      s3KeyMp3: tracks.s3KeyMp3,
      format: tracks.format,
      formatHd: tracks.formatHd,
    })
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, userId)));

  if (result.length === 0) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const track = result[0];
  if (!track.s3Key && !track.s3KeyHd && !track.s3KeyOgg && !track.s3KeyMp3) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  let s3Key: string;

  if (reqFormat === "ogg") {
    if (!track.s3KeyOgg) {
      return NextResponse.json({ error: "OGG version not available" }, { status: 409 });
    }
    s3Key = track.s3KeyOgg;
  } else if (reqFormat === "mp3") {
    // Only serve the requested conversion when it exists. Falling through to the
    // original here is how a "download MP3" click used to hand back a WAV.
    const mp3Key =
      track.s3KeyMp3 ?? (track.format === "mp3" ? track.s3Key : null);
    if (!mp3Key) {
      return NextResponse.json({ error: "MP3 version not available" }, { status: 409 });
    }
    s3Key = mp3Key;
  } else if (reqFormat && track.formatHd === reqFormat && track.s3KeyHd) {
    s3Key = track.s3KeyHd;
  } else {
    s3Key = hd && track.s3KeyHd ? track.s3KeyHd : (track.s3Key || track.s3KeyOgg || track.s3KeyMp3 || "");
  }

  const fmt = formatFromKey(
    s3Key,
    (hd && track.formatHd) || (reqFormat ?? track.format) || "mp3"
  );
  const rawName = track.title ?? "track";
  // HTTP header values must stay within Latin-1 — a title with e.g. Polish,
  // Turkish, or Cyrillic characters (ł, ş, я, ...) throws ERR_INVALID_CHAR
  // if used raw, which surfaced as a 500 on this route. Send an ASCII-safe
  // fallback in `filename` and the real name via the RFC 5987 `filename*`.
  const asciiName = rawName.replace(/[^\x20-\x7E]/g, "_");
  const filename = `${asciiName}.${fmt}`;
  const encodedFilename = encodeURIComponent(`${rawName}.${fmt}`);

  // Fetch the presigned URL then proxy the content server-side
  const presignedUrl = await getPresignedUrl(s3Key);
  const s3Response = await fetch(presignedUrl);

  if (!s3Response.ok) {
    return NextResponse.json({ error: "Failed to fetch audio" }, { status: 502 });
  }

  // Derive it from the resolved format rather than the stored object metadata:
  // objects written before the format fix carry audio/mpeg on WAV bytes.
  const contentType = contentTypeForFormat(fmt);

  return new NextResponse(s3Response.body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodedFilename}`,
      "Cache-Control": "private, no-store",
    },
  });
}
