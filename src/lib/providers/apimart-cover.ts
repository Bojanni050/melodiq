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
 *
 * The singer is optional and comes in two mutually exclusive forms: a
 * `persona_id` (a cloned voice) or a `custom_model_id` (one of the user's DNA
 * models). A custom model replaces `version` as well, so both are dropped
 * whenever a model is given.
 */

const VERSIONS = ["v6.1", "v6.1-wild", "v6", "v6-wild", "v6-mini"] as const;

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
  /**
   * APIMart custom model ("DNA model") to sing the cover. Replaces both
   * `version` and `persona_id` — the endpoint rejects those next to it.
   */
  customModelId?: string;
  negativeTags?: string;
  vocalGender?: "Male" | "Female";
  styleWeight?: number;
  weirdness?: number;
  audioWeight?: number;
  audioFormat?: "mp3" | "m4a" | "wav";
}

export interface ApimartUploadCoverParams {
  /** Public HTTP(S) URL of the source audio. Must live long enough (we presign for 7 days). */
  audioUrl: string;
  version?: ApimartCoverVersion;
  /** Target style. Required: without it the backend has nothing to cover into. */
  tags: string;
  /** Lyrics. When absent the cover must be instrumental — custom mode requires a prompt otherwise. */
  lyrics?: string;
  title?: string;
  /** Covers an instrumental source (or one without lyrics) as a purely musical take. */
  instrumental?: boolean;
  personaId?: string;
  customModelId?: string;
  negativeTags?: string;
  vocalGender?: "Male" | "Female";
  styleWeight?: number;
  weirdness?: number;
  audioWeight?: number;
  audioFormat?: "mp3" | "m4a" | "wav";
}

/**
 * Same contract as `buildApimartCoverBody`, but the source is named by an
 * `audio_url` instead of `task_id`/`audio_index`: the uploadCover endpoint
 * covers any audio file APIMart can fetch, which is how tracks whose
 * generations are not APIMart tasks (uploads, Mureka, MusicGPT, …) get covered.
 */
export function buildApimartUploadCoverBody(
  params: ApimartUploadCoverParams
): Record<string, unknown> {
  const customModelId = params.customModelId?.trim();
  const body: Record<string, unknown> = {
    model: "suno",
    audio_url: params.audioUrl,
    tags: params.tags.trim(),
  };

  if (!customModelId) body.version = params.version ?? "v6.1";

  const lyrics = params.lyrics?.trim();
  if (lyrics) body.prompt = lyrics;

  const title = params.title?.trim();
  if (title) body.title = title;

  // Without lyrics the backend demands a prompt in custom mode, so the cover
  // goes instrumental instead — same reasoning as the coverSong path. A caller
  // that really wants a prompt-less vocal take opts out with
  // `instrumental: false` (e.g. to lean on auto lyrics).
  if (!lyrics && params.instrumental !== false) body.instrumental = true;

  const personaId = params.personaId?.trim();
  if (personaId && !customModelId) body.persona_id = personaId;
  if (customModelId) body.custom_model_id = customModelId;

  const negativeTags = params.negativeTags?.trim();
  if (negativeTags) body.negative_tags = negativeTags;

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

export function buildApimartCoverBody(params: ApimartCoverParams): Record<string, unknown> {
  const customModelId = params.customModelId?.trim();
  const body: Record<string, unknown> = {
    model: "suno",
    task_id: params.taskId,
    audio_index: params.audioIndex ?? 1,
    tags: params.tags.trim(),
  };

  // A custom model carries its own version, so `version` must not be sent
  // alongside it. Without one the request needs the version it should render
  // with, which is the only place the caller has a say in it.
  if (!customModelId) body.version = params.version ?? "v6.1";

  const lyrics = params.lyrics?.trim();
  if (lyrics) body.prompt = lyrics;

  const title = params.title?.trim();
  if (title) body.title = title;

  const negativeTags = params.negativeTags?.trim();
  if (negativeTags) body.negative_tags = negativeTags;

  // Same mutual exclusion as the generation endpoint: a DNA model is the
  // voice, a persona is the voice, never both.
  const personaId = params.personaId?.trim();
  if (personaId && !customModelId) body.persona_id = personaId;
  if (customModelId) body.custom_model_id = customModelId;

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
