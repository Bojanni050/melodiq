/**
 * Body for APIMart's Style Cover endpoint.
 *
 * Contract: https://docs.apimart.ai/en/api-reference/audios/suno/cover-song
 *
 * A cover references the source generation by `task_id` plus a 1-based
 * `audio_index` — exactly like the persona endpoint — and returns a new task
 * that re-sings the same song in the style given by `tags`.
 *
 * `custom` is never sent: the backend infers it from the fields. Any `tags`
 * (or `prompt`) present means custom mode, which is what a cover always wants
 * here — the style comes from the user, the words come from the source track.
 * Inspiration mode would need `gpt_description` and lets the model improvise,
 * which is not a cover.
 */

const VERSIONS = ["v6", "v6-wild", "v6-mini"] as const;

export type ApimartCoverVersion = (typeof VERSIONS)[number];

export function isApimartCoverVersion(value: unknown): value is ApimartCoverVersion {
  return typeof value === "string" && (VERSIONS as readonly string[]).includes(value);
}

/** Both weights are 0.00–1.00; anything else is a hard 400 at submission. */
function weight01(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

export interface ApimartCoverParams {
  taskId: string;
  audioIndex?: number;
  version?: ApimartCoverVersion;
  /** Target style. Required: without it the backend has nothing to cover into. */
  tags: string;
  /** Lyrics. Omitted, the model writes new words — not a cover of the source. */
  lyrics?: string;
  title?: string;
  /** Cloned voice to sing the cover. Mutually exclusive with a custom model. */
  personaId?: string;
  negativeTags?: string;
  vocalGender?: "Male" | "Female";
  styleWeight?: number;
  weirdness?: number;
  audioWeight?: number;
  audioFormat?: "mp3" | "m4a" | "wav";
}

export function buildApimartCoverBody(params: ApimartCoverParams): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: "suno",
    task_id: params.taskId,
    audio_index: params.audioIndex ?? 1,
    version: params.version ?? "v6",
    tags: params.tags.trim(),
  };

  const lyrics = params.lyrics?.trim();
  if (lyrics) body.prompt = lyrics;

  const title = params.title?.trim();
  if (title) body.title = title;

  const negativeTags = params.negativeTags?.trim();
  if (negativeTags) body.negative_tags = negativeTags;

  const personaId = params.personaId?.trim();
  if (personaId) body.persona_id = personaId;

  if (params.vocalGender === "Male" || params.vocalGender === "Female") {
    body.vocal_gender = params.vocalGender;
  }

  const styleWeight = weight01(params.styleWeight);
  if (typeof styleWeight === "number") body.style_weight = styleWeight;
  const weirdness = weight01(params.weirdness);
  if (typeof weirdness === "number") body.weirdness = weirdness;
  const audioWeight = weight01(params.audioWeight);
  if (typeof audioWeight === "number") body.audio_weight = audioWeight;

  if (params.audioFormat === "m4a" || params.audioFormat === "wav") {
    body.audio_format = params.audioFormat;
  }

  return body;
}
