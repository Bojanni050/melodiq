/**
 * Import APIMart generations that MelodiQ gave up on too early.
 *
 * Background: until 2026-12-02 GET /api/tracks marked every generation older
 * than 15 minutes as "Generation timed out" *before* asking the provider, so a
 * task that finished while the app was in the background was thrown away with
 * its paid audio still waiting at APIMart. That sweep is fixed, but the rows it
 * already produced are still marked failed. This script runs the same
 * collection path the recovery button uses, once per row.
 *
 * Stale rows are harmless to retry: APIMart either still knows the task (audio
 * gets imported and the row becomes done) or it no longer does (the row keeps
 * its state and is reported as unavailable).
 *
 * Run with (inside the container, where the env is set):
 *   docker exec melodiq_app npx tsx --tsconfig tsconfig.json scripts/recover-apimart-timeouts.ts --dry-run
 *   docker exec melodiq_app npx tsx --tsconfig tsconfig.json scripts/recover-apimart-timeouts.ts
 *
 * Options:
 *   --dry-run        only list what would be recovered
 *   --limit N        stop after N tracks (default: all)
 *   --user <email>   restrict to one account
 */

import "./env";

import { and, eq, like, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { tracks, users } from "@/db/schema";
import { syncApimartTrack } from "@/lib/apimart-track-sync";
import { GENERATION_TIMEOUT_ERROR } from "@/lib/generation-timeout";

const DRY_RUN = process.argv.includes("--dry-run");

function readArg(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

const LIMIT = Number.parseInt(readArg("--limit") ?? "", 10);
const USER_EMAIL = readArg("--user");

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const where = and(
    eq(tracks.provider, "apimart"),
    eq(tracks.status, "failed"),
    like(tracks.error, `${GENERATION_TIMEOUT_ERROR}%`),
    isNotNull(tracks.jobId)
  );

  const rows = await db
    .select({
      track: tracks,
      email: users.email,
    })
    .from(tracks)
    .leftJoin(users, eq(users.id, tracks.userId))
    .where(where)
    .orderBy(tracks.createdAt);

  const filtered = USER_EMAIL ? rows.filter((row) => row.email === USER_EMAIL) : rows;
  const selected = Number.isFinite(LIMIT) && LIMIT > 0 ? filtered.slice(0, LIMIT) : filtered;

  console.log(
    `${selected.length} timed-out APIMart track(s) to check${DRY_RUN ? " (dry run)" : ""}` +
      (USER_EMAIL ? ` for ${USER_EMAIL}` : "") +
      "."
  );

  const counts = { done: 0, failed: 0, pending: 0, unavailable: 0 };

  for (const [index, row] of selected.entries()) {
    const label = `[${index + 1}/${selected.length}] ${row.track.id} — ${row.track.title ?? "untitled"} (${row.track.createdAt.toISOString()})`;

    if (DRY_RUN) {
      console.log(`${label} → job ${row.track.jobId}`);
      continue;
    }

    let outcome: Awaited<ReturnType<typeof syncApimartTrack>>;
    try {
      outcome = await syncApimartTrack(row.track, "recover-script", { autoTcl: false });
    } catch (error: any) {
      // Never let one row end the batch.
      console.error(`  unexpected error:`, error?.message ?? error);
      outcome = { state: "unavailable" };
    }
    counts[outcome.state] += 1;
    console.log(`${label} → ${outcome.state}`);

    // Gentle on the provider: two takes of one generation share a task, and a
    // full run visits dozens of them.
    await sleep(400);
  }

  if (!DRY_RUN) {
    console.log(
      `\nDone: ${counts.done} imported, ${counts.failed} failed at the provider, ` +
        `${counts.pending} still running, ${counts.unavailable} unreachable/expired.`
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
