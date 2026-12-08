/**
 * Repair APIMart tracks whose stored file is not the MP3 its key and label claim.
 *
 * Why this exists: APIMart reports `audio/mpeg` and an `.mp3` URL while its task
 * result is a 40 MB WAV export (or, less often, an M4A/Opus file). apimart-track-sync
 * stored those bytes under `tracks/{id}/audio.mp3` with format='mp3', so the
 * library's MP3 badge downloaded lossless audio named `.mp3`.
 *
 * The new sync path inspects the bytes instead of the provider's metadata. This
 * script fixes the tracks that were written before that change: the provider's
 * original becomes the HD download (`audio_hd.<real ext>`) and the primary key
 * is replaced with a real 320 kbps MP3, so both badges are honest.
 *
 * Run with:
 *   npx tsx scripts/repair-apimart-audio-format.ts                # dry run, first 25
 *   npx tsx scripts/repair-apimart-audio-format.ts --all          # dry run, everything
 *   npx tsx scripts/repair-apimart-audio-format.ts --apply --limit 5
 *   npx tsx scripts/repair-apimart-audio-format.ts --apply --all --concurrency 2
 *   npx tsx scripts/repair-apimart-audio-format.ts --track 53ebbf --apply
 *
 * Requires DATABASE_URL and the S3 settings (env, .env.local, or the container's
 * env — see scripts/env.ts). ffmpeg must be available to the process.
 */

import "./env";

import { db } from "@/db";
import { tracks } from "@/db/schema";
import { and, asc, eq, isNull, like, sql } from "drizzle-orm";
import { downloadFromS3, getPresignedUrl, uploadToS3 } from "@/lib/s3";
import { contentTypeForFormat } from "@/lib/audio-format";
import { transcodeToMp3 } from "@/lib/transcode";

type DetectedFormat = "mp3" | "wav" | "flac" | "ogg" | "m4a" | "webm";

/**
 * Same header sniffing as detectAudioFormatFromBuffer() in lib/audio-format.ts.
 * Kept local so the repair can run against a container that still holds the
 * pre-fix source.
 */
function detectFormat(buffer: Buffer): DetectedFormat | null {
  if (buffer.length < 12) return null;
  const ascii = (start: number, end: number) => buffer.toString("latin1", start, end);
  if (ascii(0, 4) === "fLaC") return "flac";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "wav";
  if (ascii(0, 4) === "OggS") return "ogg";
  if (ascii(0, 3) === "ID3") return "mp3";
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0 && ((buffer[1] >> 3) & 0x03) !== 0x01) return "mp3";
  if (ascii(4, 8) === "ftyp") return "m4a";
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return "webm";
  return null;
}

type Row = {
  id: string;
  title: string | null;
  provider: string | null;
  format: string | null;
  formatHd: string | null;
  s3Key: string | null;
  s3KeyHd: string | null;
};

type Outcome =
  | { id: string; title: string; status: "fixed"; detected: DetectedFormat; beforeMB: number; afterMB: number }
  | { id: string; title: string; status: "already-mp3" }
  | { id: string; title: string; status: "skipped"; reason: string }
  | { id: string; title: string; status: "failed"; reason: string };

function formatFromKey(key: string): string | null {
  const ext = key.split(".").pop()?.toLowerCase();
  return ext && ["mp3", "wav", "flac", "ogg", "m4a", "webm"].includes(ext) ? ext : null;
}


function parseArgs(argv: string[]) {
  const options = { apply: false, all: false, limit: 25, concurrency: 2, track: null as string | null };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--all") options.all = true;
    else if (arg === "--limit") options.limit = Math.max(1, Number(argv[++i]) || options.limit);
    else if (arg === "--concurrency") options.concurrency = Math.min(4, Math.max(1, Number(argv[++i]) || 2));
    else if (arg === "--track") options.track = argv[++i] ?? null;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: npx tsx scripts/repair-apimart-audio-format.ts [--apply] [--all | --limit N] [--track <id|prefix>] [--concurrency N]",
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  return options;
}

function mb(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10;
}

async function processTrack(row: Row, apply: boolean): Promise<Outcome> {
  const title = row.title ?? "(untitled)";
  if (!row.s3Key) return { id: row.id, title, status: "skipped", reason: "no s3 key" };

  let head: Buffer;
  try {
    // Range read through the presigned URL: a dry run over thousands of tracks
    // must not pull tens of gigabytes of audio.
    const presignedUrl = await getPresignedUrl(row.s3Key);
    const headResponse = await fetch(presignedUrl, { headers: { Range: "bytes=0-15" } });
    if (!headResponse.ok) throw new Error(`HTTP ${headResponse.status}`);
    head = Buffer.from(await headResponse.arrayBuffer());
  } catch (error: any) {
    return { id: row.id, title, status: "failed", reason: `head: ${error?.message ?? error}` };
  }

  const detected = detectFormat(head);
  if (!detected) {
    return { id: row.id, title, status: "skipped", reason: "unrecognised header" };
  }
  if (detected === "mp3") return { id: row.id, title, status: "already-mp3" };

  if (!apply) {
    return { id: row.id, title, status: "fixed", detected, beforeMB: 0, afterMB: 0 };
  }

  let original: Buffer;
  try {
    original = await downloadFromS3(row.s3Key);
  } catch (error: any) {
    return { id: row.id, title, status: "failed", reason: `download: ${error?.message ?? error}` };
  }

  let mp3Buffer: Buffer;
  try {
    mp3Buffer = await transcodeToMp3(original, 320);
  } catch (error: any) {
    return { id: row.id, title, status: "failed", reason: `transcode: ${error?.message ?? error}` };
  }
  if (detectFormat(mp3Buffer) !== "mp3") {
    return { id: row.id, title, status: "failed", reason: "transcode produced no MP3" };
  }

  const hdKey = row.s3KeyHd ?? `tracks/${row.id}/audio_hd.${detected}`;
  // A track that already has an HD file keeps it; the provider original in the
  // primary slot is redundant once a real MP3 replaces it.
  const hdFormat = row.s3KeyHd ? (row.formatHd ?? formatFromKey(row.s3KeyHd) ?? detected) : detected;
  try {
    // Store the provider original first (when there is no HD yet): if anything
    // fails after this, the take still exists and a later run can finish the job.
    if (!row.s3KeyHd) {
      await uploadToS3(hdKey, original, contentTypeForFormat(detected));
    }
    await uploadToS3(row.s3Key, mp3Buffer, "audio/mpeg");
  } catch (error: any) {
    return { id: row.id, title, status: "failed", reason: `upload: ${error?.message ?? error}` };
  }

  await db
    .update(tracks)
    .set({
      format: "mp3",
      formatHd: hdFormat,
      s3KeyHd: hdKey,
      audioUrlHd: `/api/tracks/${row.id}/download?hd=true`,
    })
    .where(eq(tracks.id, row.id));

  return { id: row.id, title, status: "fixed", detected, beforeMB: mb(original.length), afterMB: mb(mp3Buffer.length) };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  const filters = [
    eq(tracks.status, "done"),
    isNull(tracks.deletedAt),
    like(tracks.s3Key, "%.mp3"),
  ];
  if (options.track) {
    // tracks.id is a uuid column, so a prefix match needs a text cast.
    filters.push(sql`${tracks.id}::text like ${`${options.track}%`}`);
  }

  const base = db
    .select({
      id: tracks.id,
      title: tracks.title,
      provider: tracks.provider,
      format: tracks.format,
      formatHd: tracks.formatHd,
      s3Key: tracks.s3Key,
      s3KeyHd: tracks.s3KeyHd,
    })
    .from(tracks)
    .where(and(...filters))
    .orderBy(asc(tracks.createdAt));

  const rows: Row[] = options.all ? await base : await base.limit(options.limit);

  console.log(
    `${options.apply ? "APPLY" : "DRY RUN"} — ${rows.length} candidate track(s), concurrency ${options.concurrency}`,
  );

  let index = 0;
  const outcomes: Outcome[] = [];
  async function worker() {
    while (index < rows.length) {
      const row = rows[index++];
      const position = index;
      let outcome: Outcome;
      try {
        outcome = await processTrack(row, options.apply);
      } catch (error: any) {
        outcome = { id: row.id, title: row.title ?? "(untitled)", status: "failed", reason: String(error?.message ?? error) };
      }
      outcomes.push(outcome);
      const detail =
        outcome.status === "fixed"
          ? `${outcome.detected} ${outcome.beforeMB} MB -> mp3 ${outcome.afterMB} MB`
          : outcome.status === "failed" || outcome.status === "skipped"
            ? outcome.reason
            : "real mp3";
      console.log(`[${position}/${rows.length}] ${outcome.status.padEnd(11)} ${outcome.title} (${row.id.slice(0, 8)}) ${detail}`);
    }
  }
  await Promise.all(Array.from({ length: options.concurrency }, worker));

  const counts = outcomes.reduce<Record<string, number>>((acc, outcome) => {
    acc[outcome.status] = (acc[outcome.status] ?? 0) + 1;
    return acc;
  }, {});
  console.log("\nSummary:", counts);
  if (!options.apply) console.log("Nothing written. Re-run with --apply to store the repairs.");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
