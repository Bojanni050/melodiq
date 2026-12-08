import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";
import { deleteFromS3, uploadToS3 } from "@/lib/s3";
import { contentTypeForFormat } from "@/lib/audio-format";
import { computeAudioDna } from "@/lib/audio-dna";
import { extractAudioDuration } from "@/lib/audio-duration";
import { transcodeToMp3 } from "@/lib/transcode";
import {
  computeUploadAudioHash,
  detectUploadFormat,
  getUploadErrorMessage,
  isUniqueConstraintViolation,
} from "@/app/api/tracks/upload-helpers";

const MAX_REPLACE_UPLOAD_BYTES = 200 * 1024 * 1024;

/**
 * POST /api/tracks/[id]/replace-audio
 *
 * Vervangt het audiobestand van een bestaande track — bijvoorbeeld wanneer de
 * oorspronkelijke upload een fout of hik bevat en opnieuw uploaden een nieuwe
 * track zou opleveren. Multipart FormData met één veld: `file` (MP3, WAV, FLAC
 * of OGG, max 200MB).
 *
 * De nieuwe audio komt onder een versioned S3-key (`audio-<timestamp>.<ext>`)
 * en niet onder de bestaande key. Reden: de stream-URL krijgt een cachetoken
 * op basis van de s3-keys (zie playerUtils.audioVersionToken) en de
 * stream-route stuurt `immutable` cacheheaders. Bij dezelfde key zouden
 * browsers en de schijf-cache maandenlang de oude audio blijven serveren.
 *
 * Alle afgeleide bestanden (HD, MP3, OGG) van de oude audio worden gewist,
 * zodat playback-resolutie niet alsnog een oud bestand kiest. Voor niet-MP3
 * bronnen wordt op de achtergrond opnieuw een 320k MP3 gemaakt, net als bij de
 * upload-flow.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  const result = await db
    .select()
    .from(tracks)
    .where(and(eq(tracks.id, id), eq(tracks.userId, userId)));

  if (result.length === 0) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  const track = result[0];

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Could not read upload form data. Please reselect the file and try again." },
      { status: 400 }
    );
  }

  const entry = formData.get("file");
  if (!(entry instanceof File)) {
    return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
  }

  if (entry.size === 0) {
    return NextResponse.json({ error: "File is empty." }, { status: 400 });
  }

  if (entry.size > MAX_REPLACE_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Upload is too large. Current server limit is 200MB." },
      { status: 413 }
    );
  }

  const format = detectUploadFormat(entry);
  if (!format) {
    return NextResponse.json(
      { error: "Unsupported audio format. Upload an MP3, WAV, FLAC or OGG file." },
      { status: 400 }
    );
  }

  const previousKeys = [track.s3Key, track.s3KeyHd, track.s3KeyMp3, track.s3KeyOgg].filter(
    (key): key is string => typeof key === "string" && key.length > 0
  );

  try {
    const audioBuffer = Buffer.from(await entry.arrayBuffer());
    const version = Date.now();
    const s3Key = `tracks/${track.id}/audio-${version}.${format}`;
    const audioHash = computeUploadAudioHash(audioBuffer, format);

    const [duration, audioDna] = await Promise.all([
      extractAudioDuration(audioBuffer, format),
      computeAudioDna({
        audioBuffer,
        prompt: track.prompt ?? "",
        lyrics: track.instrumental ? null : track.lyrics,
        instrumental: track.instrumental,
      }),
    ]);

    await uploadToS3(s3Key, audioBuffer, contentTypeForFormat(format));

    // audio_id heeft een unique index op (user, provider, audioId). Dezelfde
    // audio kan al bij een andere track horen; dan laten we audioId leeg in
    // plaats van de hele vervanging te laten stuklopen op een 23505.
    const sameHash = await db
      .select({ id: tracks.id })
      .from(tracks)
      .where(and(eq(tracks.userId, userId), eq(tracks.audioId, audioHash)));
    const audioIdConflicts = sameHash.some((row) => row.id !== track.id);

    const baseUpdate = {
      s3Key,
      format,
      audioUrl: `/api/tracks/${track.id}/download`,
      // Afgeleiden van de oude audio zijn niet meer geldig.
      s3KeyHd: null,
      formatHd: null,
      audioUrlHd: null,
      s3KeyMp3: null,
      s3KeyOgg: null,
      duration,
      audioDna,
      // Advanced DNA is een analyse van de oude audio; opnieuw laten draaien
      // is een expliciete actie van de gebruiker.
      advancedDna: null,
      // Een lopende/afgebroken WAV-conversie hoort niet meer bij deze audio.
      wavJobId: null,
      wavUserRequested: false,
      wavRetryAt: null,
      wavRetryCount: 0,
      conversionId: null,
      audioId: audioIdConflicts ? null : audioHash,
      updatedAt: new Date(),
    };

    try {
      await db.update(tracks).set(baseUpdate).where(eq(tracks.id, track.id));
    } catch (error) {
      // Race: de hash kan tussen de check en de update alsnog bezet raken.
      if (!isUniqueConstraintViolation(error)) throw error;
      await db
        .update(tracks)
        .set({ ...baseUpdate, audioId: null })
        .where(eq(tracks.id, track.id));
    }

    // Oude bestanden pas opruimen nadat de rij naar de nieuwe key wijst.
    const staleKeys = previousKeys.filter((key) => key !== s3Key);
    await Promise.all(
      staleKeys.map((key) =>
        deleteFromS3(key).catch((error) => {
          console.warn(`[replace-audio] Could not delete stale S3 object ${key}:`, error);
        })
      )
    );

    // Net als bij upload: niet-lossy bronnen krijgen een MP3 voor snelle
    // standaard-playback. De guard op s3Key voorkomt dat een tweede vervanging
    // intussen is ingehaald door deze transcode.
    if (format !== "mp3" && format !== "ogg") {
      void (async () => {
        try {
          const mp3Buffer = await transcodeToMp3(audioBuffer, 320);
          const mp3Key = `tracks/${track.id}/audio-${version}.mp3`;
          await uploadToS3(mp3Key, mp3Buffer, contentTypeForFormat("mp3"));
          await db
            .update(tracks)
            .set({ s3KeyMp3: mp3Key, updatedAt: new Date() })
            .where(and(eq(tracks.id, track.id), eq(tracks.s3Key, s3Key)));
        } catch (error) {
          console.warn(`[replace-audio] Background MP3 transcode failed for track ${track.id}:`, error);
        }
      })();
    }

    return NextResponse.json({
      success: true,
      trackId: track.id,
      s3Key,
      format,
      duration,
    });
  } catch (error: unknown) {
    console.error(`[replace-audio] failed for track ${id}:`, error);
    return NextResponse.json(
      { error: getUploadErrorMessage(error, "Failed to replace audio") },
      { status: 500 }
    );
  }
}
