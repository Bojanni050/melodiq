/**
 * Import an APIMart take from audio you downloaded somewhere else.
 *
 * Background: APIMart hands finished audio out on getapib.org, which is served
 * from Alibaba Cloud IPs. On 2026-12-10 those IPs stopped answering from the
 * production VPS at all (TCP connect to :80 and :443 just times out; the same
 * URLs load fine from another machine), so `syncApimartTrack` never got past the
 * download and four finished, already-paid generations sat at "failed".
 *
 * This script feeds those bytes in directly: download the file on a machine
 * that does reach the CDN, copy it into the container, and run this. Everything
 * after the download — format detection, duration, audio DNA, S3 upload, the
 * MP3/HD split and the row update — is the same code path a normal poll uses,
 * so the result is indistinguishable from a take MelodiQ fetched itself.
 *
 * Run with (inside the container, where the env is set):
 *   docker exec -i melodiq_app npx tsx --tsconfig tsconfig.json \
 *     scripts/import-apimart-audio.ts --track <trackId> --file /tmp/import/<trackId>.wav
 *
 * Options:
 *   --track <id>   the row to fill in (provider must be apimart, needs a jobId)
 *   --file <path>  the take's audio, inside the container
 *   --no-tcl       do not queue an aligned-lyrics job even if the setting is on
 */

import "./env";

import { readFileSync } from "fs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { syncApimartTrack } from "@/lib/apimart-track-sync";

function readArg(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

async function main() {
  const trackId = readArg("--track");
  const file = readArg("--file");

  if (!trackId || !file) {
    console.error(
      "usage: tsx --tsconfig tsconfig.json scripts/import-apimart-audio.ts --track <id> --file <path> [--no-tcl]"
    );
    process.exit(1);
  }

  const [track] = await db.select().from(tracks).where(eq(tracks.id, trackId));
  if (!track) {
    console.error(`Track ${trackId} not found.`);
    process.exit(1);
  }
  if (track.provider !== "apimart" || !track.jobId) {
    console.error(
      `Track ${trackId} is not an APIMart generation with a job id (provider=${track.provider}, jobId=${track.jobId ?? "null"}).`
    );
    process.exit(1);
  }

  let audioBuffer: Buffer;
  try {
    audioBuffer = readFileSync(file);
  } catch (error: any) {
    console.error(`Cannot read ${file}: ${error?.message ?? error}`);
    process.exit(1);
  }

  console.log(
    `${track.id} — ${track.title ?? "untitled"} (status=${track.status}, job ${track.jobId}): ${(
      audioBuffer.length / 1048576
    ).toFixed(1)} MB from ${file}`
  );

  const outcome = await syncApimartTrack(track, "scripts/import-apimart-audio", {
    audioBuffer,
    ...(process.argv.includes("--no-tcl") ? { autoTcl: false } : {}),
  });

  if (outcome.state === "done" || outcome.state === "failed") {
    const row = outcome.track;
    console.log(
      `  → ${outcome.state}: status=${row.status} s3Key=${row.s3Key ?? "null"} s3KeyHd=${
        row.s3KeyHd ?? "null"
      } duration=${row.duration ?? "null"}`
    );
  } else if (outcome.state === "expired") {
    console.log(`  → expired: ${outcome.reason}`);
  } else {
    console.log(`  → ${outcome.state}`);
  }

  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
