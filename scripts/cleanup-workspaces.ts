/**
 * Cleanup script: fold duplicate workspaces back into one and pick up the
 * tracks that never landed in theirs.
 *
 * Why this exists: `POST /api/workspaces` dedupes on the trimmed, lowercased
 * name, but the check and the insert are two separate statements. Two creations
 * for the same generated title in the same second both passed the check and both
 * inserted, so the library could show "Longing Doesn't Ask" and a second
 * "Longing Doesn't Ask" with the same tracks. And when the server answered a
 * create with `merged: true`, the client used to keep its own uuid, so the
 * follow-up `PATCH /api/tracks/<id>` pointed at a workspace that did not exist:
 * that track stayed outside the workspace while the others went in. Both are
 * fixed in the app now; this script repairs the rows that were already written.
 *
 * What it does, per user:
 *   1. Groups workspaces by (parent, normalized name). A group with more than
 *      one row is merged into a keeper: tracks are moved over, subfolders are
 *      re-parented, the extra rows are deleted.
 *   2. Tracks with no workspace, or with a workspace id that no longer exists,
 *      whose title matches a workspace name and that were created around the
 *      same moment as that workspace, are moved into it.
 *
 * Run with:
 *   npx tsx scripts/cleanup-workspaces.ts                    # dry run, everyone
 *   npx tsx scripts/cleanup-workspaces.ts --user you@mail.com # one user
 *   npx tsx scripts/cleanup-workspaces.ts --apply            # write
 *   npx tsx scripts/cleanup-workspaces.ts --user <id> --apply
 *
 * Requires DATABASE_URL (env, .env.local, or the container's env). See
 * scripts/env.ts for why that lives in its own module. On the VPS:
 *   docker compose exec app npx tsx --tsconfig tsconfig.json scripts/cleanup-workspaces.ts
 */

import "./env";

import { db } from "@/db";
import { tracks, users, workspaces } from "@/db/schema";
import { eq, inArray } from "drizzle-orm";
import { stripVariantSuffix } from "@/lib/track-title";

type WorkspaceRow = {
  id: string;
  userId: string;
  name: string;
  parentWorkspaceId: string | null;
  isDefault: boolean;
  createdAt: Date;
};

type TrackRow = {
  id: string;
  userId: string;
  title: string | null;
  workspaceId: string | null;
  createdAt: Date;
};

type MergePlan = {
  userId: string;
  nameKey: string;
  parentWorkspaceId: string | null;
  keep: WorkspaceRow;
  drops: WorkspaceRow[];
  trackIds: string[];
  childIds: string[];
};

type StrayPlan = {
  userId: string;
  track: TrackRow;
  workspace: WorkspaceRow;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A generated track is created within seconds of its workspace. Anything older
// than this around the workspace's own creation is a different song that just
// happens to share the title, so it must not be adopted.
const STRAY_LOOKBACK_MS = 15 * 60 * 1000;

function parseArgs(argv: string[]) {
  const options = { apply: false, user: null as string | null };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--user") options.user = argv[++i] ?? null;
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: npx tsx scripts/cleanup-workspaces.ts [--apply] [--user <email|id>]");
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  return options;
}

// Matches the server-side dedupe: strip the internal variant marker, then trim,
// collapse whitespace and lowercase, so "Title" and "Title (2)" land in one group.
function normalizeName(value: string) {
  return stripVariantSuffix(value).replace(/\s+/g, " ").trim().toLowerCase();
}

function groupKey(workspace: Pick<WorkspaceRow, "userId" | "parentWorkspaceId" | "name">) {
  return `${workspace.userId}|${workspace.parentWorkspaceId ?? ""}|${normalizeName(workspace.name)}`;
}

function shortId(id: string) {
  return id.slice(0, 8);
}

function formatDate(value: Date) {
  return value.toISOString().replace("T", " ").slice(0, 16);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  let userId = options.user?.trim() || null;
  if (userId && !UUID_RE.test(userId)) {
    const [match] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, userId.toLowerCase()))
      .limit(1);

    if (!match) {
      console.error(`No user found for "${options.user}".`);
      process.exit(1);
    }
    userId = match.id;
  }

  const workspaceRows = (await db
    .select({
      id: workspaces.id,
      userId: workspaces.userId,
      name: workspaces.name,
      parentWorkspaceId: workspaces.parentWorkspaceId,
      isDefault: workspaces.isDefault,
      createdAt: workspaces.createdAt,
    })
    .from(workspaces)
    .where(userId ? eq(workspaces.userId, userId) : undefined)
    .orderBy(workspaces.createdAt)) as WorkspaceRow[];

  if (workspaceRows.length === 0) {
    console.log("No workspaces found — nothing to do.");
    return;
  }

  const trackRows = (await db
    .select({
      id: tracks.id,
      userId: tracks.userId,
      title: tracks.title,
      workspaceId: tracks.workspaceId,
      createdAt: tracks.createdAt,
    })
    .from(tracks)
    .where(userId ? eq(tracks.userId, userId) : undefined)) as TrackRow[];

  const tracksByWorkspace = new Map<string, TrackRow[]>();
  for (const track of trackRows) {
    if (!track.workspaceId) continue;
    const list = tracksByWorkspace.get(track.workspaceId);
    if (list) list.push(track);
    else tracksByWorkspace.set(track.workspaceId, [track]);
  }

  // ── 1. Duplicate workspaces ────────────────────────────────────────────
  const groups = new Map<string, WorkspaceRow[]>();
  for (const workspace of workspaceRows) {
    const key = groupKey(workspace);
    const list = groups.get(key);
    if (list) list.push(workspace);
    else groups.set(key, [workspace]);
  }

  const mergePlans: MergePlan[] = [];

  for (const [nameKey, group] of groups) {
    if (group.length < 2) continue;

    // Keeper: the default one when the group somehow holds it, then the row
    // carrying the most tracks, then the oldest, then the id — deterministic,
    // so two dry runs agree on what would happen.
    const sorted = [...group].sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      const aCount = tracksByWorkspace.get(a.id)?.length ?? 0;
      const bCount = tracksByWorkspace.get(b.id)?.length ?? 0;
      if (aCount !== bCount) return bCount - aCount;
      const aTime = a.createdAt.getTime();
      const bTime = b.createdAt.getTime();
      if (aTime !== bTime) return aTime - bTime;
      return a.id.localeCompare(b.id);
    });

    const [keep, ...drops] = sorted;
    const dropIds = new Set(drops.map((drop) => drop.id));

    mergePlans.push({
      userId: keep.userId,
      nameKey,
      parentWorkspaceId: keep.parentWorkspaceId,
      keep,
      drops,
      trackIds: drops.flatMap((drop) => (tracksByWorkspace.get(drop.id) ?? []).map((track) => track.id)),
      childIds: workspaceRows
        .filter((workspace) => workspace.parentWorkspaceId && dropIds.has(workspace.parentWorkspaceId))
        .map((workspace) => workspace.id),
    });
  }

  // ── 2. Tracks that never landed in their workspace ──────────────────────
  const knownWorkspaceIds = new Set(workspaceRows.map((workspace) => workspace.id));

  const workspacesByName = new Map<string, WorkspaceRow[]>();
  for (const workspace of workspaceRows) {
    const key = `${workspace.userId}|${normalizeName(workspace.name)}`;
    const list = workspacesByName.get(key);
    if (list) list.push(workspace);
    else workspacesByName.set(key, [workspace]);
  }

  const strayPlans: StrayPlan[] = [];

  for (const track of trackRows) {
    const hasWorkspace = track.workspaceId && knownWorkspaceIds.has(track.workspaceId);
    if (hasWorkspace || !track.title) continue;

    const candidates = workspacesByName.get(`${track.userId}|${normalizeName(track.title)}`);
    if (!candidates || candidates.length === 0) continue;

    // The workspace is created first and the track a few seconds later; a
    // root workspace is the one the studio auto-creates, so prefer it.
    const shifted = candidates
      .filter((candidate) => track.createdAt.getTime() >= candidate.createdAt.getTime() - STRAY_LOOKBACK_MS)
      .sort((a, b) => {
        if (a.parentWorkspaceId !== b.parentWorkspaceId) return a.parentWorkspaceId ? 1 : -1;
        return Math.abs(a.createdAt.getTime() - track.createdAt.getTime()) -
          Math.abs(b.createdAt.getTime() - track.createdAt.getTime());
      });

    const target = shifted[0];
    if (!target) continue;

    strayPlans.push({ userId: track.userId, track, workspace: target });
  }

  // ── Report ────────────────────────────────────────────────────────────
  if (mergePlans.length === 0 && strayPlans.length === 0) {
    console.log("Nothing to clean up: no duplicate workspaces, no stray tracks.");
    return;
  }

  console.log(options.apply ? "Applying cleanup:\n" : "Dry run (pass --apply to write):\n");

  for (const plan of mergePlans) {
    console.log(`Workspace "${plan.keep.name}" (parent: ${plan.parentWorkspaceId ? shortId(plan.parentWorkspaceId) : "none"})`);
    console.log(
      `  keep  ${shortId(plan.keep.id)}  ${String(tracksByWorkspace.get(plan.keep.id)?.length ?? 0).padStart(3)} tracks  created ${formatDate(plan.keep.createdAt)}${plan.keep.isDefault ? "  (default)" : ""}`,
    );
    for (const drop of plan.drops) {
      console.log(
        `  drop  ${shortId(drop.id)}  ${String(tracksByWorkspace.get(drop.id)?.length ?? 0).padStart(3)} tracks  created ${formatDate(drop.createdAt)}`,
      );
    }
    if (plan.trackIds.length > 0) console.log(`  → move ${plan.trackIds.length} track(s) to the keeper`);
    if (plan.childIds.length > 0) console.log(`  → re-parent ${plan.childIds.length} subfolder(s) to the keeper`);
    console.log("");
  }

  for (const plan of strayPlans) {
    const reason = plan.track.workspaceId ? `dangling workspace ${shortId(plan.track.workspaceId)}` : "no workspace";
    console.log(
      `Stray track ${shortId(plan.track.id)} "${plan.track.title}" (${reason}, created ${formatDate(plan.track.createdAt)})`,
    );
    console.log(`  → into "${plan.workspace.name}" ${shortId(plan.workspace.id)}\n`);
  }

  if (!options.apply) {
    console.log(
      `${mergePlans.length} duplicate workspace group(s), ${strayPlans.length} stray track(s). Nothing written.`,
    );
    return;
  }

  await db.transaction(async (tx) => {
    for (const plan of mergePlans) {
      const dropIds = plan.drops.map((drop) => drop.id);

      if (plan.trackIds.length > 0) {
        await tx
          .update(tracks)
          .set({ workspaceId: plan.keep.id, updatedAt: new Date() })
          .where(inArray(tracks.id, plan.trackIds));
      }

      if (plan.childIds.length > 0) {
        await tx
          .update(workspaces)
          .set({ parentWorkspaceId: plan.keep.id, updatedAt: new Date() })
          .where(inArray(workspaces.id, plan.childIds));
      }

      await tx.delete(workspaces).where(inArray(workspaces.id, dropIds));
    }

    for (const plan of strayPlans) {
      await tx
        .update(tracks)
        .set({ workspaceId: plan.workspace.id, updatedAt: new Date() })
        .where(eq(tracks.id, plan.track.id));
    }
  });

  console.log(
    `Done: merged ${mergePlans.length} duplicate workspace group(s), moved ${strayPlans.length} stray track(s).`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
