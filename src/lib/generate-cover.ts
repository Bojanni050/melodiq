import { db } from "@/db";
import { releases, tracks, coverImages } from "@/db/schema";
import { eq, and, isNotNull, isNull } from "drizzle-orm";
import { generateCoverArt } from "@/lib/providers/cover-art";
import { uploadToS3 } from "@/lib/s3";
import { logApi } from "@/lib/logger";
import sharp from "sharp";

async function detectImageFormat(buffer: Buffer): Promise<string | null> {
  try {
    const metadata = await sharp(buffer).metadata();
    return metadata.format || null;
  } catch {
    return null;
  }
}

export async function processAndUploadCover(rawBuffer: Buffer, trackId: string): Promise<{ s3KeyCover: string; s3KeyCoverThumb: string }> {
  const format = await detectImageFormat(rawBuffer);
  const isAvif = format === "avif";
  const isWebp = format === "webp";

  let fullBuffer: Buffer;
  let thumbBuffer: Buffer;
  let ext: string;
  let contentType: string;

  if (isAvif || isWebp) {
    fullBuffer = rawBuffer;
    thumbBuffer = await sharp(rawBuffer).resize(120, 120, { fit: "cover" }).toBuffer();
    ext = isAvif ? "avif" : "webp";
    contentType = isAvif ? "image/avif" : "image/webp";
  } else {
    [fullBuffer, thumbBuffer] = await Promise.all([
      sharp(rawBuffer).avif({ quality: 80 }).toBuffer(),
      sharp(rawBuffer).resize(120, 120, { fit: "cover" }).avif({ quality: 75 }).toBuffer(),
    ]);
    ext = "avif";
    contentType = "image/avif";
  }

  const s3KeyCover = `tracks/${trackId}/cover.${ext}`;
  const s3KeyCoverThumb = `tracks/${trackId}/cover_thumb.${ext}`;

  await Promise.all([
    uploadToS3(s3KeyCover, fullBuffer, contentType),
    uploadToS3(s3KeyCoverThumb, thumbBuffer, contentType),
  ]);

  return { s3KeyCover, s3KeyCoverThumb };
}

/**
 * Process a cover image for the multi-cover system (cover_images table).
 */
export async function processAndUploadCoverImage(rawBuffer: Buffer, entityId: string, coverId: string, entityType: "track" | "release"): Promise<{ s3Key: string; s3KeyThumb: string }> {
  const format = await detectImageFormat(rawBuffer);
  const isAvif = format === "avif";
  const isWebp = format === "webp";

  let fullBuffer: Buffer;
  let thumbBuffer: Buffer;
  let ext: string;
  let contentType: string;

  if (isAvif || isWebp) {
    fullBuffer = rawBuffer;
    thumbBuffer = await sharp(rawBuffer).resize(120, 120, { fit: "cover" }).toBuffer();
    ext = isAvif ? "avif" : "webp";
    contentType = isAvif ? "image/avif" : "image/webp";
  } else {
    [fullBuffer, thumbBuffer] = await Promise.all([
      sharp(rawBuffer).avif({ quality: 80 }).toBuffer(),
      sharp(rawBuffer).resize(120, 120, { fit: "cover" }).avif({ quality: 75 }).toBuffer(),
    ]);
    ext = "avif";
    contentType = "image/avif";
  }

  const prefix = entityType === "release" ? `release-${entityId}` : entityId;
  const s3Key = `tracks/${prefix}/covers/${coverId}.${ext}`;
  const s3KeyThumb = `tracks/${prefix}/covers/${coverId}_thumb.${ext}`;

  await Promise.all([
    uploadToS3(s3Key, fullBuffer, contentType),
    uploadToS3(s3KeyThumb, thumbBuffer, contentType),
  ]);

  return { s3Key, s3KeyThumb };
}

async function insertGeneratedCoverIntoCoverImages(
  userId: string,
  entityType: "track" | "release",
  entityId: string,
  imageBuffer: Buffer
): Promise<void> {
  try {
    const coverId = crypto.randomUUID();
    const { s3Key, s3KeyThumb } = await processAndUploadCoverImage(imageBuffer, entityId, coverId, entityType);

    // Get current max position for this entity
    const existing = await db
      .select({ position: coverImages.position })
      .from(coverImages)
      .where(and(eq(coverImages.entityType, entityType), eq(coverImages.entityId, entityId), eq(coverImages.userId, userId)))
      .orderBy(coverImages.position);

    const nextPosition = existing.length > 0 ? Math.max(...existing.map((e) => e.position)) + 1 : 0;

    // Check if there's already a generated cover — if so, replace it
    const existingGenerated = await db
      .select({ id: coverImages.id })
      .from(coverImages)
      .where(and(eq(coverImages.entityType, entityType), eq(coverImages.entityId, entityId), eq(coverImages.userId, userId), eq(coverImages.isGenerated, true)))
      .limit(1);

    if (existingGenerated[0]) {
      // Delete old generated cover from S3 and DB
      const oldCover = await db.select().from(coverImages).where(eq(coverImages.id, existingGenerated[0].id));
      if (oldCover[0]) {
        try {
          const { deleteFromS3 } = await import("@/lib/s3");
          await deleteFromS3(oldCover[0].s3Key);
          if (oldCover[0].s3KeyThumb) await deleteFromS3(oldCover[0].s3KeyThumb);
        } catch { /* ignore S3 delete errors */ }
        await db.delete(coverImages).where(eq(coverImages.id, existingGenerated[0].id));
      }
    }

    await db.insert(coverImages).values({
      userId,
      entityType,
      entityId,
      s3Key,
      s3KeyThumb,
      position: existingGenerated[0] ? (existing.find((e) => e.position >= 0)?.position ?? 0) : nextPosition,
      isMain: false,
      isGenerated: true,
    });

    console.log(`[cover-art] inserted generated cover into cover_images for ${entityType} ${entityId}`);
  } catch (error: any) {
    console.warn(`[cover-art] failed to insert generated cover into cover_images:`, error?.message ?? error);
  }
}

// Cover-art calls used to be invisible in the Logs page (console only). Log
// them like the other generation providers so it is answerable whether a
// generate/regenerate actually ran, whether it reused a cover, and what it
// returned. Never throws: logging must not break the cover flow.
async function logCoverArtCall(entry: {
  userId: string;
  operation: "generate" | "regenerate";
  request: Record<string, unknown>;
  response: Record<string, unknown>;
  startedAt: number;
  statusCode: number;
}): Promise<void> {
  try {
    await logApi({
      userId: entry.userId,
      type: "generation",
      provider: "cloudflare",
      endpoint: `cover-art/${entry.operation}`,
      request: JSON.stringify({ model: "@cf/black-forest-labs/flux-2-klein-9b", ...entry.request }),
      response: JSON.stringify(entry.response),
      statusCode: entry.statusCode,
      duration: Date.now() - entry.startedAt,
    });
  } catch (error: any) {
    console.error(`[cover-art] failed to log call:`, error?.message ?? error);
  }
}

/**
 * Genereert cover art voor een enkele track (Lyria, MiniMax, MusicGPT).
 * Hergebruikt een bestaande cover als dezelfde prompt al eerder gebruikt werd.
 * Faalt altijd stil.
 */
export async function generateAndSaveCoverArt(track: {
  id: string;
  userId: string;
  title: string | null;
  prompt: string;
  instrumental: boolean;
  lyrics?: string | null;
}, options?: { forceNew?: boolean }): Promise<void> {
  const startedAt = Date.now();
  const operation = options?.forceNew ? "regenerate" : "generate";
  const request = { trackId: track.id, forceNew: options?.forceNew === true, prompt: track.prompt };

  try {
    // Zonder prompt is er niets om op te matchen: anders zouden alle uploads
    // zonder prompt dezelfde (eerst gevonden) cover hergebruiken.
    const shouldReuse = !options?.forceNew && track.prompt.trim().length > 0;
    const existing = shouldReuse
      ? await findExistingCover({
          userId: track.userId,
          prompt: track.prompt,
        })
      : null;

    if (existing?.s3KeyCover) {
      await db
        .update(tracks)
        .set({
          s3KeyCover: existing.s3KeyCover,
          coverUrl: `/api/tracks/${track.id}/cover`,
          updatedAt: new Date(),
        })
        .where(eq(tracks.id, track.id));

      console.log(`[cover-art] reused existing cover for track ${track.id}`);
      await logCoverArtCall({ userId: track.userId, operation, request, response: { status: "reused", s3KeyCover: existing.s3KeyCover }, startedAt, statusCode: 200 });
      return;
    }

    const imageBuffer = await generateCoverArt({
      prompt: track.prompt,
      title: track.title || "Untitled",
      instrumental: track.instrumental,
      lyrics: track.lyrics,
    });

    const { s3KeyCover, s3KeyCoverThumb } = await processAndUploadCover(imageBuffer, track.id);

    await db
      .update(tracks)
      .set({
        s3KeyCover,
        s3KeyCoverThumb,
        coverUrl: `/api/tracks/${track.id}/cover`,
        updatedAt: new Date(),
      })
      .where(eq(tracks.id, track.id));

    console.log(`[cover-art] generated new cover for track ${track.id}`);
    await logCoverArtCall({ userId: track.userId, operation, request, response: { status: "done", s3KeyCover }, startedAt, statusCode: 200 });

    // Also insert into cover_images table so it appears in CoverManager
    await insertGeneratedCoverIntoCoverImages(track.userId, "track", track.id, imageBuffer);
  } catch (error: any) {
    console.warn(`[cover-art] failed for track ${track.id}:`, error?.message ?? error);
    await logCoverArtCall({ userId: track.userId, operation, request, response: { status: "error", error: error?.message ?? String(error) }, startedAt, statusCode: 500 });
  }
}

/**
 * Genereert één cover art voor een batch tracks (PoYo/Tempolor multi-song).
 * Wordt direct aangeroepen vanuit de generate route, parallel aan audio generatie.
 * Wijst de cover toe aan ALLE tracks in de batch tegelijk.
 * Hergebruikt een bestaande cover als dezelfde prompt al eerder gebruikt werd.
 * Faalt altijd stil.
 */
export async function generateAndSaveCoverArtForBatch(batch: {
  tracks: Array<{
    id: string;
    userId: string;
    prompt: string;
    title: string | null;
    instrumental: boolean;
    lyrics?: string | null;
  }>;
}, options?: { forceNew?: boolean }): Promise<void> {
  if (batch.tracks.length === 0) return;

  const primary = batch.tracks[0];
  const startedAt = Date.now();
  const operation = options?.forceNew ? "regenerate" : "generate";
  const request = { trackIds: batch.tracks.map((t) => t.id), forceNew: options?.forceNew === true, prompt: primary.prompt };

  try {
    let s3KeyCover: string;
    let s3KeyCoverThumb: string;
    let outcome: "reused" | "done" = "done";

    const existing = options?.forceNew
      ? null
      : await findExistingCover({
          userId: primary.userId,
          prompt: primary.prompt,
        });

    if (existing?.s3KeyCover) {
      s3KeyCover = existing.s3KeyCover;
      s3KeyCoverThumb = existing.s3KeyCoverThumb ?? s3KeyCover.replace(/cover\.(webp|avif|jpg|png)$/, "cover_thumb.$1");
      outcome = "reused";
      console.log(`[cover-art] reusing existing cover for batch of ${batch.tracks.length}`);
    } else {
      const imageBuffer = await generateCoverArt({
        prompt: primary.prompt,
        title: primary.title || "Untitled",
        instrumental: primary.instrumental,
        lyrics: primary.lyrics,
      });

      const result = await processAndUploadCover(imageBuffer, primary.id);
      s3KeyCover = result.s3KeyCover;
      s3KeyCoverThumb = result.s3KeyCoverThumb;
      console.log(`[cover-art] generated new cover for batch of ${batch.tracks.length}`);
    }

    // Wijs cover toe aan alle tracks in de batch
    await Promise.all(
      batch.tracks.map((t) =>
        db
          .update(tracks)
          .set({
            s3KeyCover,
            s3KeyCoverThumb,
            coverUrl: `/api/tracks/${t.id}/cover`,
          })
          .where(eq(tracks.id, t.id))
      )
    );

    await logCoverArtCall({ userId: primary.userId, operation, request, response: { status: outcome, s3KeyCover }, startedAt, statusCode: 200 });
  } catch (error: any) {
    console.warn(`[cover-art] batch failed:`, error?.message ?? error);
    await logCoverArtCall({ userId: primary.userId, operation, request, response: { status: "error", error: error?.message ?? String(error) }, startedAt, statusCode: 500 });
  }
}

/**
 * Genereert cover art voor een release, geïnspireerd door één van zijn tracks
 * (de eerste die wordt toegevoegd). Slaat over als de release al een cover heeft,
 * tenzij options.forceNew — dan wordt altijd een verse afbeelding gegenereerd en
 * de bestaande cover overschreven (gebruikt door de "Regenerate cover" actie).
 * Faalt altijd stil.
 */
export async function generateAndSaveReleaseCoverArt(release: {
  id: string;
  userId: string;
}, inspirationTrack: {
  title: string | null;
  prompt: string;
  instrumental: boolean;
  lyrics?: string | null;
}, options?: { forceNew?: boolean }): Promise<void> {
  const startedAt = Date.now();
  const operation = options?.forceNew ? "regenerate" : "generate";
  const request = { releaseId: release.id, forceNew: options?.forceNew === true, prompt: inspirationTrack.prompt };

  try {
    const existingRelease = await db
      .select({ s3KeyCover: releases.s3KeyCover })
      .from(releases)
      .where(and(eq(releases.id, release.id), eq(releases.userId, release.userId)))
      .limit(1);

    if (!existingRelease[0]) return;
    if (existingRelease[0].s3KeyCover && !options?.forceNew) {
      // Already has a cover (user-uploaded or previously generated) — don't overwrite.
      await logCoverArtCall({ userId: release.userId, operation, request, response: { status: "skipped", reason: "already has cover" }, startedAt, statusCode: 200 });
      return;
    }

    const shouldReuse = !options?.forceNew;
    const existingTrackCover = shouldReuse
      ? await findExistingCover({
          userId: release.userId,
          prompt: inspirationTrack.prompt,
        })
      : null;

    let s3KeyCover: string;
    let s3KeyCoverThumb: string;
    let outcome: "reused" | "done" = "done";

    if (existingTrackCover?.s3KeyCover) {
      s3KeyCover = existingTrackCover.s3KeyCover;
      s3KeyCoverThumb = existingTrackCover.s3KeyCoverThumb ?? s3KeyCover.replace(/cover\.(webp|avif|jpg|png)$/, "cover_thumb.$1");
      outcome = "reused";
      console.log(`[cover-art] reused existing cover for release ${release.id}`);
    } else {
      const imageBuffer = await generateCoverArt({
        prompt: inspirationTrack.prompt,
        title: inspirationTrack.title || "Untitled",
        instrumental: inspirationTrack.instrumental,
        lyrics: inspirationTrack.lyrics,
      });

      const result = await processAndUploadCover(imageBuffer, `release-${release.id}`);
      s3KeyCover = result.s3KeyCover;
      s3KeyCoverThumb = result.s3KeyCoverThumb;
      console.log(`[cover-art] generated new cover for release ${release.id}`);

      // Also insert into cover_images table so it appears in CoverManager
      await insertGeneratedCoverIntoCoverImages(release.userId, "release", release.id, imageBuffer);
    }

    const whereClause = options?.forceNew
      ? and(eq(releases.id, release.id), eq(releases.userId, release.userId))
      : and(eq(releases.id, release.id), eq(releases.userId, release.userId), isNull(releases.s3KeyCover));

    await db
      .update(releases)
      .set({
        s3KeyCover,
        s3KeyCoverThumb,
        updatedAt: new Date(),
      })
      .where(whereClause);

    await logCoverArtCall({ userId: release.userId, operation, request, response: { status: outcome, s3KeyCover }, startedAt, statusCode: 200 });
  } catch (error: any) {
    console.warn(`[cover-art] failed for release ${release.id}:`, error?.message ?? error);
    await logCoverArtCall({ userId: release.userId, operation, request, response: { status: "error", error: error?.message ?? String(error) }, startedAt, statusCode: 500 });
  }
}

async function findExistingCover(track: {
  userId: string;
  prompt: string;
}): Promise<{ s3KeyCover: string; s3KeyCoverThumb: string | null } | null> {
  const result = await db
    .select({ s3KeyCover: tracks.s3KeyCover, s3KeyCoverThumb: tracks.s3KeyCoverThumb })
    .from(tracks)
    .where(
      and(
        eq(tracks.userId, track.userId),
        eq(tracks.prompt, track.prompt),
        isNotNull(tracks.s3KeyCover)
      )
    )
    .limit(1);

  return result[0]?.s3KeyCover
    ? { s3KeyCover: result[0].s3KeyCover, s3KeyCoverThumb: result[0].s3KeyCoverThumb ?? null }
    : null;
}
