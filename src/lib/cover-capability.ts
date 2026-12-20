/**
 * Whether "Cover this track" should be offered for a track.
 *
 * Covers run at APIMart, but that says nothing about who generated the track.
 * An APIMart generation is covered through `coverSong`, which references the
 * source by its task id — so the track's own S3 copy does not matter there.
 * Everything else (uploads, Mureka, MusicGPT, Tempolor, …) goes through
 * `uploadCover`, which fetches the audio from our presigned S3 copy and
 * therefore only needs the audio to actually exist in our storage.
 *
 * Instrumental sources are fine on the uploadCover path (`instrumental: true`),
 * but not on the coverSong path — there the backend writes new lyrics over a
 * vocal-less source, which is not a cover.
 */
export interface CoverCandidate {
  status: string;
  provider?: string | null;
  jobId?: string | null;
  s3Key?: string | null;
  s3KeyHd?: string | null;
  s3KeyMp3?: string | null;
  s3KeyOgg?: string | null;
  instrumental?: boolean | null;
}

export function canCoverTrack(track: CoverCandidate): boolean {
  if (track.status !== "done") return false;

  const hasS3Audio = Boolean(track.s3Key || track.s3KeyMp3 || track.s3KeyHd || track.s3KeyOgg);
  const isApimartTask = track.provider === "apimart" && track.jobId?.startsWith("task_");

  // A vocal APIMart generation goes through coverSong, which references the
  // source by task id — our own copy of the audio is irrelevant there.
  if (isApimartTask && !track.instrumental) return true;

  // Everything else (non-APIMart tracks, instrumental sources) is covered via
  // uploadCover, and that fetches the file from our own storage.
  return hasS3Audio;
}
