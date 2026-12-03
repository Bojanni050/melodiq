/**
 * Whether "Create voice from this track" should be offered for a track.
 *
 * Voice cloning runs at APIMart, but that says nothing about who generated the
 * track: the route reads the audio from our own S3 copy and clips it to a
 * 120-second window, so provider-agnostic tracks (Mureka, MusicGPT, uploads,
 * Tempolor, …) are just as usable as APIMart and PoYo. What a track does need
 * is a finished vocal take that we actually store — a provider URL is not
 * enough, because `createVoice` has to fetch the file minutes later and those
 * links expire.
 */
export interface VoiceCloneCandidate {
  status: string;
  instrumental?: boolean | null;
  s3Key?: string | null;
  s3KeyHd?: string | null;
  s3KeyMp3?: string | null;
  s3KeyOgg?: string | null;
}

export function canCloneVoiceFromTrack(track: VoiceCloneCandidate): boolean {
  if (track.status !== "done") return false;
  // An instrumental has no voice to extract; APIMart would clone nothing.
  if (track.instrumental) return false;
  return Boolean(track.s3Key || track.s3KeyMp3 || track.s3KeyHd || track.s3KeyOgg);
}
