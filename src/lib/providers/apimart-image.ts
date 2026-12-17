import axios from "axios";
import { getApimartApiKey, mapApimartError } from "@/lib/providers/apimart";
import { apimartAudioRequest } from "@/lib/apimart-audio-proxy";

const APIMART_ROOT_URL = "https://api.apimart.ai";

export const APIMART_IMAGE_MODEL = "z-image-turbo";
export const APIMART_IMAGE_RESOLUTION = "2K";

const PROMPT_MAX_CHARS = 800;
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 120000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Generate one square cover image through APIMart's hosted Z-Image Turbo
 * model and return it as a Buffer. APIMart's image endpoint is asynchronous:
 * POST returns a task_id, then GET /v1/tasks/{id} is polled until it completes
 * (image at data.result.images[0].url[0]). Uses the same APIMART_API_KEY as
 * music generation. Downloads go through APIMART_AUDIO_PROXY when configured,
 * because the production host cannot reach APIMart's CDN directly.
 */
export async function generateApimartImage(prompt: string): Promise<Buffer> {
  const apiKey = await getApimartApiKey();

  let taskId: string;
  try {
    const response = await axios.post(
      `${APIMART_ROOT_URL}/v1/images/generations`,
      {
        model: APIMART_IMAGE_MODEL,
        prompt: prompt.slice(0, PROMPT_MAX_CHARS),
        size: "1:1",
        resolution: APIMART_IMAGE_RESOLUTION,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 30000,
      }
    );

    taskId = response.data?.data?.[0]?.task_id;
    if (!taskId) {
      throw new Error(`APIMart returned no task_id: ${JSON.stringify(response.data)}`);
    }
  } catch (error: any) {
    if (error.response) {
      throw new Error(`APIMart: ${mapApimartError(error).message}`);
    }
    throw error;
  }

  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);

    let task: any;
    try {
      const response = await axios.get(`${APIMART_ROOT_URL}/v1/tasks/${taskId}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        timeout: 15000,
      });
      task = response.data?.data;
    } catch (error: any) {
      if (error.response) {
        throw new Error(`APIMart: ${mapApimartError(error).message}`);
      }
      throw error;
    }

    const status = String(task?.status ?? "").toLowerCase();
    if (status === "failed") {
      throw new Error(
        `APIMart: image generation failed${task?.error?.message ? ` — ${task.error.message}` : ""}`
      );
    }
    if (status === "completed") {
      const imageUrl = task?.result?.images?.[0]?.url?.[0];
      if (!imageUrl) {
        throw new Error(`APIMart: completed task has no image URL: ${JSON.stringify(task)}`);
      }
      return await downloadApimartImage(imageUrl);
    }
    // submitted / pending / processing -> keep polling
  }

  throw new Error(
    `APIMart: image generation timed out after ${POLL_TIMEOUT_MS / 1000}s (task ${taskId})`
  );
}

async function downloadApimartImage(imageUrl: string): Promise<Buffer> {
  const target = apimartAudioRequest(imageUrl);
  const res = await axios.get(target.url, {
    responseType: "arraybuffer",
    timeout: 30000,
    headers: target.headers,
  });
  return Buffer.from(res.data);
}
