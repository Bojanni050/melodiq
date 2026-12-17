import axios from "axios";
import { getSetting } from "@/lib/settings";
import { generateImagePrompt } from "@/lib/providers/llm";
import { generateApimartImage } from "@/lib/providers/apimart-image";

const CLOUDFLARE_AI_RUN_BASE = "https://api.cloudflare.com/client/v4/accounts";
// Cloudflare-hosted model, so it is called through the path form
// (/ai/run/<model>) instead of the AI Gateway unified endpoint that takes
// "model" in the body. Its REST input is multipart/form-data and only
// "prompt" is documented, so no size fields are sent.
const IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-9b";

type CloudflareAiResponse = {
  state?: string;
  result?: {
    image?: string;
  };
  success?: boolean;
  errors?: Array<{ message?: string }>;
};

interface GenerateCoverArtArgs {
  prompt: string;
  title: string;
  instrumental: boolean;
  lyrics?: string | null;
}

// Dispatches to the configured image-generation backend: Cloudflare Workers AI
// (default) or APIMart's Z-Image Turbo, which reuses the APIMART_API_KEY that
// music generation already uses.
export async function generateCoverArt(args: GenerateCoverArtArgs): Promise<Buffer> {
  const provider = (await getSetting("IMAGE_GEN_PROVIDER")) || process.env.IMAGE_GEN_PROVIDER || "cloudflare";

  // "pixazo" is a leftover value from the removed Pixazo backend; treat it as
  // the default so an unmigrated settings row doesn't break cover generation.
  if (provider === "cloudflare" || provider === "pixazo") {
    return generateCoverArtViaCloudflare(args);
  }
  if (provider === "apimart") {
    return generateCoverArtViaApimart(args);
  }

  throw new Error(`Unknown image generation provider "${provider}". Check IMAGE_GEN_PROVIDER in Settings.`);
}

async function generateCoverArtViaApimart({
  prompt,
  title,
  instrumental,
  lyrics,
}: GenerateCoverArtArgs): Promise<Buffer> {
  const imagePrompt = await buildImagePrompt({ prompt, title, instrumental, lyrics });
  return generateApimartImage(imagePrompt);
}

async function generateCoverArtViaCloudflare({
  prompt,
  title,
  instrumental,
  lyrics,
}: GenerateCoverArtArgs): Promise<Buffer> {
  const accountId = (await getSetting("CLOUDFLARE_ACCOUNT_ID")) || process.env.CLOUDFLARE_ACCOUNT_ID || "";
  const apiToken = (await getSetting("CLOUDFLARE_API_TOKEN")) || process.env.CLOUDFLARE_API_TOKEN || "";

  if (!accountId) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID not configured");
  }
  if (!apiToken) {
    throw new Error("CLOUDFLARE_API_TOKEN not configured");
  }

  const imagePrompt = await buildImagePrompt({ prompt, title, instrumental, lyrics });

  let generateRes: { data: CloudflareAiResponse };
  try {
    // This model's REST input is multipart/form-data (Cloudflare's schema
    // rejects a JSON body with "required properties at '/' are 'multipart'").
    // Axios serialises native FormData and sets the boundary itself, so no
    // Content-Type header here.
    const formData = new FormData();
    formData.append("prompt", imagePrompt);

    generateRes = await axios.post<CloudflareAiResponse>(
      `${CLOUDFLARE_AI_RUN_BASE}/${accountId}/ai/run/${IMAGE_MODEL}`,
      formData,
      {
        headers: {
          Authorization: `Bearer ${apiToken}`,
        },
        timeout: 120000,
      }
    );
  } catch (error: any) {
    // axios' own message ("Request failed with status code 402") hides what
    // Cloudflare actually said; keep the status and body so the Logs page
    // shows the real cause (auth, quota, billing, ...).
    const status = error?.response?.status;
    const data = error?.response?.data;
    const detail = data ? (typeof data === "string" ? data : JSON.stringify(data)) : error?.message;
    throw new Error(`Cloudflare${status ? ` ${status}` : ""}: ${detail}`);
  }

  const image = generateRes.data?.result?.image;

  if (!image) {
    const errors = generateRes.data?.errors?.map((e) => e.message).filter(Boolean).join("; ");
    throw new Error(
      `Cloudflare: no image in response${errors ? ` — ${errors}` : ` — ${JSON.stringify(generateRes.data)}`}`
    );
  }

  // Z-Image Turbo returns a presigned URL; other Workers AI image models
  // return the image itself as base64, so accept both.
  if (/^https?:\/\//.test(image)) {
    return await downloadImage(image);
  }

  return Buffer.from(image, "base64");
}

async function downloadImage(url: string): Promise<Buffer> {
  const res = await axios.get(url, { responseType: "arraybuffer", timeout: 30000 });
  return Buffer.from(res.data);
}

async function buildImagePrompt({
  prompt,
  title,
  instrumental,
  lyrics,
}: {
  prompt: string;
  title: string;
  instrumental: boolean;
  lyrics?: string | null;
}): Promise<string> {
  const type = instrumental ? "instrumental" : "vocal";

  let visualSummary: string;
  try {
    visualSummary = await generateImagePrompt(prompt, title, instrumental, lyrics);
  } catch {
    // fallback if LLM fails
    visualSummary = prompt.replace(/[^\w\s,.-]/g, " ").slice(0, 150).trim();
  }

  // APIMart's image models cap prompts at 800 characters; the fixed wrapper
  // around the summary is ~300, so 500 leaves it room without cutting the
  // "no text, no logos" tail.
  visualSummary = visualSummary.slice(0, 500).trim();

  return (
    `Create an expressive, artsy album cover for a ${type} music track. ` +
    `${visualSummary} ` +
    `Ensure the artwork is rendered in the specified style with high quality, dramatic composition, bold contrast, atmospheric color grading, tactile grain, and layered depth. ` +
    `Square format, no text, no letters, no logos, no watermarks.`
  );
}