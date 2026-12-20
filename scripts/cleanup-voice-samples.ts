/**
 * Cleanup script: remove voice-cloning samples that no `cloned_voices` row
 * points at any more.
 *
 * Why this exists: both voice routes upload their sample to S3 *before* they
 * ask APIMart to accept it, and only write the database row when APIMart
 * answers with a task id. A rejected sample (wrong length, bad audio, provider
 * hiccup) therefore leaves an object in `voices/` that nothing will ever read.
 * The length limit APIMart enforces (10–240s) is what filled that folder up.
 *
 * A key counts as referenced when the stored `source_audio_url` of any voice
 * contains it — that is a presigned URL, so only the path half is compared.
 * Fresh objects are left alone so an upload that is still in flight cannot be
 * deleted from under a running request.
 *
 * Run with:
 *   npx tsx scripts/cleanup-voice-samples.ts                     # dry run
 *   npx tsx scripts/cleanup-voice-samples.ts --apply             # delete
 *   npx tsx scripts/cleanup-voice-samples.ts --min-age-hours 0   # include fresh uploads
 *   npx tsx scripts/cleanup-voice-samples.ts --user you@mail.com # one user's folder
 *
 * Requires DATABASE_URL (env, .env.local, or the container's env) and the S3
 * settings. See scripts/env.ts.
 */

import "./env";

import { db } from "@/db";
import { clonedVoices, users } from "@/db/schema";
import { eq, or } from "drizzle-orm";
import { deleteFromS3, listS3Objects } from "@/lib/s3";

const DEFAULT_MIN_AGE_HOURS = 24;

type Options = {
  apply: boolean;
  minAgeHours: number;
  user: string | null;
};

function parseArgs(argv: string[]): Options {
  const options: Options = { apply: false, minAgeHours: DEFAULT_MIN_AGE_HOURS, user: null };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--min-age-hours")
      options.minAgeHours = Math.max(0, Number(argv[++i]) || DEFAULT_MIN_AGE_HOURS);
    else if (arg === "--user") options.user = argv[++i] ?? null;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: npx tsx scripts/cleanup-voice-samples.ts [--apply] [--min-age-hours N] [--user <email|id>]"
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  return options;
}

/**
 * The bucket key hidden in a presigned URL: everything from `voices/` up to the
 * query string. Returns null for rows that never stored a URL (the persona
 * route keeps an `apimart-persona:` reference instead).
 */
function keyFromSourceUrl(url: string | null): string | null {
  if (!url) return null;
  const marker = url.indexOf("voices/");
  if (marker === -1) return null;
  const path = url.slice(marker);
  const queryStart = path.indexOf("?");
  return queryStart === -1 ? path : path.slice(0, queryStart);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  let userFilter: string | null = null;
  if (options.user) {
    const [match] = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.email, options.user), eq(users.id, options.user)))
      .limit(1);
    if (!match) {
      console.error(`No user found for "${options.user}"`);
      process.exitCode = 1;
      return;
    }
    userFilter = match.id;
  }

  const voiceRows = await db
    .select({
      id: clonedVoices.id,
      sourceAudioUrl: clonedVoices.sourceAudioUrl,
      verificationAudioUrl: clonedVoices.verificationAudioUrl,
    })
    .from(clonedVoices);

  const referenced = new Set<string>();
  for (const row of voiceRows) {
    for (const url of [row.sourceAudioUrl, row.verificationAudioUrl]) {
      const key = url ? keyFromSourceUrl(url) : null;
      if (key) referenced.add(key);
    }
  }

  const prefix = userFilter ? `voices/${userFilter}/` : "voices/";
  const objects = await listS3Objects(prefix);
  const cutoff = Date.now() - options.minAgeHours * 3_600_000;

  const orphaned = objects.filter((object) => {
    if (referenced.has(object.key)) return false;
    // An object without a timestamp cannot be proven fresh; deleting is the
    // point of the script, and a sample is only reachable through its row.
    const modified = object.lastModified?.getTime();
    return modified === undefined || modified < cutoff;
  });

  const orphanedBytes = orphaned.reduce((total, object) => total + object.size, 0);
  const storedBytes = objects.reduce((total, object) => total + object.size, 0);

  console.log(
    `${options.apply ? "Deleting" : "Dry run — nothing is deleted"}: ` +
      `${objects.length} sample(s) under ${prefix} (${formatBytes(storedBytes)}), ` +
      `${voiceRows.length} voice row(s) with ${referenced.size} referenced sample(s).\n`
  );

  if (objects.length === 0) {
    console.log("Nothing in the bucket for this prefix.");
    return;
  }

  if (orphaned.length === 0) {
    console.log(`No orphans older than ${options.minAgeHours}h.`);
    return;
  }

  let deleted = 0;
  let freed = 0;
  let failed = 0;

  for (const object of orphaned) {
    const age = object.lastModified
      ? `${Math.floor((Date.now() - object.lastModified.getTime()) / 3_600_000)}h old`
      : "no timestamp";
    console.log(`  ${object.key}  ${formatBytes(object.size)}  ${age}`);

    if (!options.apply) continue;

    try {
      await deleteFromS3(object.key);
      deleted += 1;
      freed += object.size;
    } catch (error) {
      failed += 1;
      console.error(`    failed: ${(error as Error).message}`);
    }
  }

  console.log(
    `\n${orphaned.length} orphan(s), ${formatBytes(orphanedBytes)}.` +
      (options.apply
        ? ` Deleted ${deleted}, failed ${failed}, freed ${formatBytes(freed)}.`
        : " Dry run only — rerun with --apply to delete these.")
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
