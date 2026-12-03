/**
 * Where "Cover this track" may appear.
 *
 * APIMart's coverSong endpoint takes no audio file: it references the source
 * generation by `task_id` + `audio_index`. Only a track APIMart produced still
 * has that task id (stored in `jobId`), so uploads and every other provider are
 * out — no amount of local audio makes up for the missing task reference.
 *
 * `jobId` is `task_xxx` for the first take and `task_xxx:1` for the second, so
 * the prefix check decides, not the exact shape.
 */
export interface CoverCandidate {
  status: string;
  provider: string;
  jobId?: string | null;
  instrumental?: boolean | null;
}

export function canCoverTrack(track: CoverCandidate): boolean {
  if (track.status !== "done") return false;
  if (track.provider !== "apimart") return false;
  // The cover endpoint has no instrumental flag: a source without vocals would
  // come back with fresh auto-written lyrics, which is not a cover of it.
  if (track.instrumental) return false;
  return Boolean(track.jobId?.startsWith("task_"));
}
