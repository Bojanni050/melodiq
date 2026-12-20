import axios from "axios";
import { getSetting } from "@/lib/settings";
import { buildApimartInspoBody } from "@/lib/providers/apimart-inspo";
import { buildApimartDownloadBody } from "@/lib/providers/apimart-download";
import { buildApimartPersonaBody } from "@/lib/providers/apimart-persona";
import { buildApimartCoverBody, buildApimartUploadCoverBody, type ApimartCoverParams, type ApimartUploadCoverParams } from "@/lib/providers/apimart-cover";
import { buildApimartGenerationBody, type ApimartGenerationParams } from "@/lib/providers/apimart-generation-body";

export type { ApimartGenerationParams };

const APIMART_BASE_URL = "https://api.apimart.ai/v1/music";
const APIMART_ROOT_URL = "https://api.apimart.ai";

export interface ApimartTrackResult {
  audioUrl: string;
  imageUrl?: string;
  title?: string;
  duration?: number;
}

export interface ApimartTaskStatus {
  status: "pending" | "completed" | "failed";
  progress?: number;
  tracks: ApimartTrackResult[];
  error?: string;
  rawResult?: unknown;
}

export async function getApimartApiKey(): Promise<string> {
  const key = (await getSetting("APIMART_API_KEY")) || process.env.APIMART_API_KEY;
  if (!key) throw new Error("APIMART_API_KEY not configured");
  return key;
}

export function mapApimartError(error: any): { message: string; statusCode?: number; duration: number } {
  const statusCode = error.response?.status;
  const data = error.response?.data;
  const message =
    data?.error?.message ||
    data?.message ||
    (statusCode === 400 && "Invalid request to APIMart (check version/custom mode fields)") ||
    (statusCode === 401 && "APIMart API key is invalid") ||
    (statusCode === 402 && "APIMart account has insufficient credits") ||
    (statusCode === 403 && "APIMart request forbidden") ||
    (statusCode === 429 && "APIMart rate limit exceeded, try again shortly") ||
    (statusCode && statusCode >= 500 && "APIMart service is temporarily unavailable") ||
    error.message ||
    "APIMart request failed";

  return { message, statusCode, duration: 0 };
}

export async function createApimartGeneration(
  params: ApimartGenerationParams
): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();

  const body = buildApimartGenerationBody(params);

  try {
    const response = await axios.post(`${APIMART_BASE_URL}/generations`, body, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });

    const taskId = response.data?.data?.[0]?.task_id;
    if (!taskId) {
      throw new Error(`APIMart returned no task_id. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] generation submitted — taskId=${taskId}`);
    return { taskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

export interface ApimartInspoParams {
  audioUrls: string[];
  version: string;
  tags?: string;
  prompt?: string;
  title?: string;
  negativeTags?: string;
  styleWeight?: number;
  weirdness?: number;
  audioWeight?: number;
  vocalGender?: "Male" | "Female";
  variety?: "off" | "normal" | "high" | "extra" | "max";
  maxMode?: boolean;
  audioFormat?: "mp3" | "m4a" | "wav";
}

export async function createApimartInspo(
  params: ApimartInspoParams
): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();

  const body = buildApimartInspoBody(params);

  try {
    const response = await axios.post(`${APIMART_BASE_URL}/generations/inspo`, body, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });

    const taskId = response.data?.data?.[0]?.task_id;
    if (!taskId) {
      throw new Error(`APIMart returned no task_id for inspo. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] inspo generation submitted — taskId=${taskId}`);
    return { taskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

export async function createApimartVoice(audioUrl: string): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();

  try {
    const response = await axios.post(
      `${APIMART_BASE_URL}/generations/createVoice`,
      { model: "suno", audio_url: audioUrl },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 30000,
      }
    );

    const taskId = response.data?.data?.[0]?.task_id;
    if (!taskId) {
      throw new Error(`APIMart returned no task_id for createVoice. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] voice creation submitted — taskId=${taskId}`);
    return { taskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

/**
 * Creates a Singer Persona straight from a finished Suno generation.
 *
 * This is the documented way to reuse a voice: it takes the `task_id` of the
 * generation (plus the 1-based `audio_index`) and returns a persona id once
 * the task completes. The `createVoice` endpoint takes a raw audio URL
 * instead, but it has no fixed result shape and it fails outright on longer
 * tracks — so the persona route is preferred wherever the source track is
 * still known to APIMart.
 */
export async function createApimartPersona(params: {
  taskId: string;
  audioIndex?: number;
  name: string;
  styles?: string;
  describe?: string;
  vocalStartS?: number;
  vocalEndS?: number;
}): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();
  const body = buildApimartPersonaBody(params);

  try {
    const response = await axios.post(`${APIMART_BASE_URL}/generations/persona`, body, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });

    const taskId = response.data?.data?.[0]?.task_id;
    if (!taskId) {
      throw new Error(`APIMart returned no task_id for persona. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] persona creation submitted — taskId=${taskId}`);
    return { taskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

/**
 * Starts a Style Cover of a finished Suno generation.
 *
 * The source is named by `task_id` + `audio_index`, just like the persona
 * endpoint, so the caller needs nothing but the track's `jobId`. Like every
 * generation on APIMart this is async and billed: the returned `task_id` is
 * polled through the normal track sync, and a submitted cover always yields
 * two takes (`task_x` and `task_x:1`).
 */
export async function createApimartCover(params: ApimartCoverParams): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();
  const body = buildApimartCoverBody(params);

  try {
    const response = await axios.post(`${APIMART_BASE_URL}/generations/coverSong`, body, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });

    const taskId = response.data?.data?.[0]?.task_id;
    if (!taskId) {
      throw new Error(`APIMart returned no task_id for coverSong. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] style cover submitted — source=${params.taskId} taskId=${taskId}`);
    return { taskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

/**
 * Starts a Style Cover from a raw audio URL (`uploadCover`).
 *
 * The coverSong endpoint can only re-sing a generation APIMart itself made,
 * because it references the source by task id. uploadCover drops that
 * requirement: it fetches any public audio file and covers it, which is how
 * uploads and other providers (Mureka, MusicGPT, Tempolor, …) get covered —
 * MelodIQ presigns its own S3 copy for a week so APIMart can download it.
 *
 * Same async contract as every APIMart generation: the returned `task_id` is
 * polled through the normal track sync and yields two takes.
 */
export async function createApimartUploadCover(
  params: ApimartUploadCoverParams
): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();
  const body = buildApimartUploadCoverBody(params);

  try {
    const response = await axios.post(`${APIMART_BASE_URL}/generations/uploadCover`, body, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: 30000,
    });

    const taskId = response.data?.data?.[0]?.task_id;
    if (!taskId) {
      throw new Error(`APIMart returned no task_id for uploadCover. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] upload cover submitted — taskId=${taskId}`);
    return { taskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

/**
 * Trains a custom Suno model from reference clips (`createModel`).
 *
 * This is the only documented route from outside audio to a reusable sound:
 * 6–24 publicly reachable MP3/WAV/M4A URLs, and APIMart returns a `model_id`
 * that is passed to a generation as `custom_model_id`. Everything is trained —
 * the voice in the clips as much as the production — and one bad file fails the
 * whole run, so callers resolve the URLs and check them before calling.
 */
export async function createApimartModel(params: {
  name: string;
  audioUrls: string[];
}): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();

  try {
    const response = await axios.post(
      `${APIMART_BASE_URL}/generations/createModel`,
      { model: "suno", name: params.name, audio_urls: params.audioUrls },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 30000,
      }
    );

    const taskId = response.data?.data?.[0]?.task_id;
    if (!taskId) {
      throw new Error(`APIMart returned no task_id for createModel. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] model creation submitted — taskId=${taskId} clips=${params.audioUrls.length}`);
    return { taskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

export async function createApimartAlignedLyrics(
  taskId: string,
  audioIndex: number
): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();

  try {
    const response = await axios.post(
      `${APIMART_BASE_URL}/generations/alignedLyrics`,
      { model: "suno", task_id: taskId, audio_index: audioIndex },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 30000,
      }
    );

    const lyricsTaskId = response.data?.data?.[0]?.task_id;
    if (!lyricsTaskId) {
      throw new Error(`APIMart returned no task_id for alignedLyrics. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] aligned lyrics submitted — taskId=${lyricsTaskId}`);
    return { taskId: lyricsTaskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

export async function createApimartWav(
  taskId: string,
  audioIndex: number
): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();

  try {
    // /generations/download replaced the deprecated /generations/wav; asking
    // for formats:["wav"] is documented as equivalent, and it is the endpoint
    // new integrations are supposed to use.
    const body = buildApimartDownloadBody({ taskId, audioIndex, formats: ["wav"] });
    const response = await axios.post(
      `${APIMART_BASE_URL}/generations/download`,
      body,
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 30000,
      }
    );

    const wavTaskId = response.data?.data?.[0]?.task_id;
    if (!wavTaskId) {
      throw new Error(`APIMart returned no task_id for wav export. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] wav export submitted — taskId=${wavTaskId}`);
    return { taskId: wavTaskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

export async function createApimartStems(
  taskId: string,
  audioIndex: number,
  stemType: string
): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();

  try {
    const response = await axios.post(
      `${APIMART_BASE_URL}/generations/stems`,
      { model: "suno", task_id: taskId, audio_index: audioIndex, stem_type: stemType },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 30000,
      }
    );

    const stemTaskId = response.data?.data?.[0]?.task_id;
    if (!stemTaskId) {
      throw new Error(`APIMart returned no task_id for stem extraction. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] stem extraction submitted — taskId=${stemTaskId}`);
    return { taskId: stemTaskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

export async function createApimartRemaster(
  taskId: string,
  audioIndex: number,
  version: string,
  variationCategory: "subtle" | "normal" | "high"
): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();

  try {
    const response = await axios.post(
      `${APIMART_BASE_URL}/generations/remaster`,
      {
        model: "suno",
        task_id: taskId,
        audio_index: audioIndex,
        version,
        variation_category: variationCategory,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 30000,
      }
    );

    const masterTaskId = response.data?.data?.[0]?.task_id;
    if (!masterTaskId) {
      throw new Error(`APIMart returned no task_id for remaster. Response: ${JSON.stringify(response.data)}`);
    }

    console.log(`[apimart] remaster submitted — taskId=${masterTaskId}`);
    return { taskId: masterTaskId };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

export async function createApimartSectionReplacement(params: {
  taskId: string;
  audioIndex: number;
  startSeconds: number;
  endSeconds: number;
  version: string;
  infillLyrics?: string;
  prompt?: string;
  title?: string;
  tags?: string;
  negativeTags?: string;
}): Promise<{ taskId: string }> {
  const apiKey = await getApimartApiKey();
  const response = await axios.post(
    `${APIMART_BASE_URL}/generations/replaceMusic`,
    {
      model: "suno",
      task_id: params.taskId,
      audio_index: params.audioIndex,
      start_s: params.startSeconds,
      end_s: params.endSeconds,
      version: params.version,
      infill_lyrics: params.infillLyrics || undefined,
      prompt: params.prompt || undefined,
      title: params.title || undefined,
      tags: params.tags || undefined,
      negative_tags: params.negativeTags || undefined,
    },
    { headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, timeout: 30000 }
  );
  const taskId = response.data?.data?.[0]?.task_id;
  if (!taskId) throw new Error(`APIMart returned no task_id for section replacement. Response: ${JSON.stringify(response.data)}`);
  return { taskId };
}

export async function getApimartCredits(): Promise<number | null> {
  try {
    const apiKey = await getApimartApiKey();
    // /v1/balance is token-level (quota on this specific key — often
    // "unlimited" even when the underlying account balance isn't).
    // /v1/user/balance is the actual account-wide remaining balance, which
    // is what should be shown as "credits" here.
    const response = await axios.get(`${APIMART_ROOT_URL}/v1/user/balance`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 10000,
    });

    const data = response.data;
    if (typeof data?.remain_credits === "number" && data.remain_credits >= 0) {
      return Math.round(data.remain_credits);
    }
    if (typeof data?.remain_balance === "number" && data.remain_balance >= 0) {
      return Math.round(data.remain_balance);
    }
    return null;
  } catch (error: any) {
    console.warn("[apimart] Failed to fetch credits:", error?.message ?? error);
    return null;
  }
}

export async function getApimartRawTaskStatus(taskId: string): Promise<any> {
  const apiKey = await getApimartApiKey();

  try {
    const response = await axios.get(`${APIMART_BASE_URL}/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 15000,
    });
    return response.data;
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}

export async function getApimartTaskStatus(taskId: string): Promise<ApimartTaskStatus> {
  const apiKey = await getApimartApiKey();

  try {
    const response = await axios.get(`${APIMART_BASE_URL}/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 15000,
    });

    const data = response.data?.data;
    const rawStatus = (data?.status ?? "pending").toLowerCase();
    const music = Array.isArray(data?.result?.music) ? data.result.music : [];

    return {
      status: rawStatus === "completed" ? "completed" : rawStatus === "failed" ? "failed" : "pending",
      progress: typeof data?.progress === "number" ? data.progress : undefined,
      tracks: music.map((m: any) => ({
        audioUrl: m.audio_url,
        imageUrl: m.image_url,
        title: m.title,
        duration: m.duration,
      })),
      error: data?.error?.message,
      rawResult: data?.result,
    };
  } catch (error: any) {
    if (error.response) throw mapApimartError(error);
    throw error;
  }
}
