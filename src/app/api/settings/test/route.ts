import { NextResponse } from "next/server";
import axios from "axios";
import { requireAuth } from "@/lib/require-auth";
import { withMeasuredSampling } from "@/lib/sampling-capability-store";
import { getOpenRouterCatalog } from "@/lib/openrouter-catalog";
import { orderWaveSpeedCandidates, rememberWaveSpeedUrl } from "@/lib/wave-speed";

async function testWaveSpeedApiKey(apiKey: string): Promise<{ ok: true; info: string } | { ok: false; info: string }> {
  // The endpoint that answered last time is tried first (src/lib/wave-speed.ts),
  // so a repeated key test costs one request instead of twelve.
  const candidates = orderWaveSpeedCandidates();

  let lastMessage = "Request failed";

  for (const url of candidates) {
    try {
      const res = await axios.get(url, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 10000,
        validateStatus: () => true,
      });

      if (res.status === 404) {
        lastMessage = `404 on ${url}`;
        continue;
      }

      if (res.status === 401 || res.status === 403) {
        return { ok: false, info: `Unauthorized (${res.status}). Check WAVESPEED_API_KEY.` };
      }

      if (res.status < 200 || res.status >= 300) {
        const message =
          (res.data && typeof res.data === "object" && (res.data as any).message) ||
          (res.data && typeof res.data === "object" && (res.data as any).error) ||
          `HTTP ${res.status}`;
        lastMessage = `${res.status} on ${url}: ${typeof message === "string" ? message : "Request failed"}`;
        continue;
      }

      rememberWaveSpeedUrl(url);
      const credits = (res.data as any)?.data?.credits ?? (res.data as any)?.credits ?? (res.data as any)?.data?.balance ?? (res.data as any)?.balance;
      const info = credits !== undefined ? `Connected — ${credits} credits` : "Connected — WaveSpeed API is active";
      return { ok: true, info };
    } catch (error: any) {
      lastMessage = error?.message || "Network error";
    }
  }

  return { ok: false, info: `Failed (404): could not find a working WaveSpeed endpoint. Last: ${lastMessage}` };
}

// DeepInfra's native catalog (https://api.deepinfra.com/models/list) is public,
// so it can't prove a key is valid — a minimal 1-token chat completion can. The
// cheapest non-deprecated text model in that catalog is used so the check costs
// (almost) nothing. Deprecated models are skipped: they may be gone server-side.
async function testDeepInfraApiKey(apiKey: string): Promise<{ ok: boolean; info: string }> {
  try {
    const modelsRes = await axios.get("https://api.deepinfra.com/models/list", {
      timeout: 15000,
    });

    const catalog: any[] = Array.isArray(modelsRes.data) ? modelsRes.data : [];
    const chatModels = catalog.filter(
      (m: any) =>
        m.type === "text-generation" && !m.deprecated && !m.private && m.pricing?.type === "tokens"
    );
    if (chatModels.length === 0) {
      return { ok: false, info: "Reached DeepInfra, but its catalog listed no chat models." };
    }

    const cost = (m: any) =>
      (m.pricing?.cents_per_input_token ?? Number.MAX_SAFE_INTEGER) +
      (m.pricing?.cents_per_output_token ?? 0);
    const model = chatModels.reduce((cheapest: any, m: any) => (cost(m) < cost(cheapest) ? m : cheapest));

    const res = await axios.post(
      "https://api.deepinfra.com/v1/openai/chat/completions",
      {
        model: model.model_name,
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 1,
      },
      {
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        timeout: 20000,
        validateStatus: () => true,
      }
    );

    if (res.status === 401 || res.status === 403) {
      return { ok: false, info: `Unauthorized (${res.status}). Check DEEPINFRA_API_KEY.` };
    }
    if (res.status < 200 || res.status >= 300) {
      const message = res.data?.error?.message || res.data?.message || `HTTP ${res.status}`;
      return { ok: false, info: `Failed (${res.status}): ${typeof message === "string" ? message : "Request failed"}` };
    }

    return { ok: true, info: `Connected — DeepInfra API is active (tested ${model.model_name})` };
  } catch (error: any) {
    return { ok: false, info: `Network error: ${error?.message || "request failed"}` };
  }
}

// Hopscotch's /v1/models needs the key, so it doubles as the key check and the
// catalog source. Each entry is an OpenAI model object plus a `uniblock` block
// with capabilities, context window and the provider's list price.
async function testHopscotchApiKey(
  apiKey: string
): Promise<{ ok: boolean; info: string; models?: any[] }> {
  try {
    const res = await axios.get("https://api.hopscotchlabs.ai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      timeout: 15000,
      validateStatus: () => true,
    });

    if (res.status === 401 || res.status === 403) {
      return { ok: false, info: `Unauthorized (${res.status}). Check HOPSCOTCH_API_KEY.` };
    }
    if (res.status < 200 || res.status >= 300) {
      const message = res.data?.error?.message || res.data?.message || `HTTP ${res.status}`;
      return {
        ok: false,
        info: `Failed (${res.status}): ${typeof message === "string" ? message : "Request failed"}`,
      };
    }

    const entries: any[] = Array.isArray(res.data?.data)
      ? res.data.data
      : Array.isArray(res.data?.models)
        ? res.data.models
        : Array.isArray(res.data)
          ? res.data
          : [];

    // `input_rate_thousandths` / `output_rate_thousandths` are thousandths of a
    // currency unit per million tokens; LLMModel stores USD per token.
    const perToken = (thousandths: unknown): number | undefined => {
      const n = Number(thousandths);
      return Number.isFinite(n) && n > 0 ? n / 1000 / 1_000_000 : undefined;
    };
    const isYes = (value: unknown) => value === true || value === "yes";

    const models = entries
      .map((m: any) => {
        const ext = m.uniblock || {};
        const capabilities = ext.capabilities || {};
        const families: string[] = Array.isArray(ext.endpoint_families) ? ext.endpoint_families : [];
        // Hopscotch names the OpenAI chat family "chat_completions" (verified
        // live 2026-11-19: 647 of 763 catalog entries carry it alone), so the
        // match list needs that spelling too — otherwise the picker drops
        // nearly every model and shows only the responses/messages strays.
        const servesChat =
          families.length === 0 ||
          families.some((f) =>
            ["chat", "chat_completions", "responses", "completions", "messages"].includes(
              String(f).toLowerCase()
            )
          );
        if (!servesChat) return null;

        const promptRate = perToken(ext.input_rate_thousandths);
        const completionRate = perToken(ext.output_rate_thousandths) ?? promptRate;
        // Hopscotch records what a model accepts in uniblock.modalities_in
        // (text/image/audio/pdf/video); capabilities.vision/audio exist but
        // are false across the whole catalog. Read both so the Advanced DNA
        // audio filter and the vision flag survive either source changing.
        const modalitiesIn: string[] = Array.isArray(ext.modalities_in)
          ? ext.modalities_in.map((x: unknown) => String(x).toLowerCase())
          : [];
        const inputModalities = ["text"];
        if (isYes(capabilities.vision) || modalitiesIn.includes("image")) {
          inputModalities.push("image");
        }
        if (isYes(capabilities.audio) || modalitiesIn.includes("audio")) {
          inputModalities.push("audio");
        }

        const providers: string[] = Array.isArray(ext.provider_display_names)
          ? ext.provider_display_names.filter(Boolean)
          : [];
        const description =
          (typeof ext.description === "string" && ext.description) ||
          [ext.author, providers.length ? `via ${providers.join(", ")}` : ""]
            .filter(Boolean)
            .join(" ");

        return {
          id: m.id,
          name: ext.display_name || m.id,
          description,
          pricing: {
            prompt: promptRate ?? 0,
            completion: completionRate ?? 0,
          },
          context_length: ext.context_window_tokens ?? 0,
          architecture: {
            modality: `${inputModalities.join("+")}->text`,
            tokenizer: "",
            instruct_type: m.owned_by || "",
          },
          capabilities: {
            inputModalities,
            outputModalities: ["text"],
          },
        };
      })
      .filter(Boolean);

    return { ok: true, info: `Connected — ${models.length} models available`, models };
  } catch (error: any) {
    return { ok: false, info: `Network error: ${error?.message || "request failed"}` };
  }
}

const TEST_ENDPOINTS: Record<string, { url: string; keyPrefix: string; method: "GET" | "POST"; authHeader?: string; authPrefix?: string; body?: Record<string, unknown> }> = {  lyria: {
    url: "https://generativelanguage.googleapis.com/v1beta/models",
    keyPrefix: "",
    method: "GET",
    authHeader: "x-goog-api-key",
  },
  poyo: {
    url: "https://api.poyo.ai/api/user/balance",
    keyPrefix: "",
    method: "GET",
  },
  tempolor: {
    url: "https://api.tempolor.com/open-apis/v1/account/billing",
    keyPrefix: "",
    method: "POST",
    authPrefix: "",  // key is the full Authorization value (e.g. Tempo-xxxxx-3w)
  },
  musicgpt: {
    url: "https://api.musicgpt.com/api/public/v1/MusicAI",
    keyPrefix: "",
    method: "POST",
  },
  openrouter: {
    url: "https://openrouter.ai/api/v1/key",
    keyPrefix: "",
    method: "GET",
  },
  openai: {
    url: "https://api.openai.com/v1/models",
    keyPrefix: "",
    method: "GET",
  },
  edenai: {
    // No dedicated "whoami" endpoint is documented; a minimal 1-token chat
    // completion is cheap and returns 401/403 for an invalid key.
    url: "https://api.edenai.run/v3/chat/completions",
    keyPrefix: "",
    method: "POST",
    body: { model: "openai/gpt-4o-mini", messages: [{ role: "user", content: "hi" }], max_tokens: 1 },
  },
  apiframe: {
    url: "https://api.apiframe.ai/v2/me",
    keyPrefix: "",
    method: "GET",
    authHeader: "X-API-Key",
  },
  apimart: {
    // No dedicated "whoami" endpoint is documented; a nonexistent task id returns
    // 404 for a valid key and 401 for an invalid one, which is enough to test auth.
    url: "https://api.apimart.ai/v1/music/tasks/melodiq-key-test",
    keyPrefix: "",
    method: "GET",
  },
  quicklrc: {
    // No dedicated "whoami" endpoint is documented; an empty body is missing
    // the required fileUrl and returns 400 for a valid key, 401 for an invalid one.
    url: "https://www.quicklrc.com/api/v1/transcribe",
    keyPrefix: "",
    method: "POST",
  },
  elevenlabs: {
    // /v1/user requires broad account-read scope, which a key restricted to
    // just the Forced Alignment endpoint won't have — test against forced
    // alignment itself instead. An empty body is missing the required
    // file/text fields and returns 400/422 for a valid (even if restricted)
    // key, 401 for an invalid one.
    url: "https://api.elevenlabs.io/v1/forced-alignment",
    keyPrefix: "",
    method: "POST",
    authHeader: "xi-api-key",
  },
};

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  const body = await request.json();
  const { provider, apiKey } = body;

  if (!provider || !apiKey) {
    return NextResponse.json({ error: "Provider and apiKey are required" }, { status: 400 });
  }

  if (provider === "mureka") {
    const result = await testWaveSpeedApiKey(apiKey);
    return NextResponse.json({ success: result.ok, message: result.info });
  }

  if (provider === "deepinfra") {
    const result = await testDeepInfraApiKey(apiKey);
    return NextResponse.json({ success: result.ok, message: result.info });
  }

  if (provider === "minimax") {
    // MiniMax removed the key-scoped balance endpoint: GET /v1/user_balance is
    // 404 and its replacement /v1/admin/balance refuses a normal `sk-` key. The
    // only other authenticated call is a paid music generation, so there is
    // nothing cheap left to verify the key against.
    return NextResponse.json({
      success: false,
      message:
        "Not verifiable — MiniMax has no read endpoint for a normal API key (its balance API now needs an admin key). Generations run through PoYo while MINIMAX_USE_POYO is on, so check PoYo's credits instead.",
    });
  }

  if (provider === "hopscotch") {
    const result = await testHopscotchApiKey(apiKey);
    return NextResponse.json({
      success: result.ok,
      message: result.info,
      models: await withMeasuredSampling(result.models || [], "hopscotch"),
    });
  }

  const endpoint = TEST_ENDPOINTS[provider];
  if (!endpoint) {
    return NextResponse.json({ error: `Unknown provider: ${provider}` }, { status: 400 });
  }

  try {
    const response = await axios({
      method: endpoint.method,
      url: endpoint.url,
      data: endpoint.body,
      headers: {
        ...(endpoint.authHeader
          ? { [endpoint.authHeader]: apiKey }
          : { Authorization: `${endpoint.authPrefix ?? "Bearer "}${apiKey}` }),
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      timeout: 10000,
    });

    let info = "Connected";
    let models: any[] = [];

    if (provider === "poyo") {
      info = `Connected — ${response.data.data?.credits_amount ?? "unknown"} credits`;
    } else if (provider === "tempolor") {
      info = `Connected — ${response.data.data?.balance ?? "unknown"} credits`;
    } else if (provider === "musicgpt") {
      info = `Connected — MusicGPT API is active`;
    } else if (provider === "mureka") {
      const credits = response.data?.data?.credits ?? response.data?.credits;
      info = credits !== undefined ? `Connected — ${credits} credits` : "Connected — WaveSpeed API is active";
    } else if (provider === "apiframe") {
      info = `Connected — APIFrame is active (Max concurrent jobs: ${response.data?.maxConcurrentJobs ?? "unknown"})`;
    } else if (provider === "openrouter") {
      info = `Connected — ${response.data.data?.label || response.data.data?.credits !== undefined ? `${response.data.data.credits} credits` : "authenticated"}`;
      try {
        // Same hour-cached catalogue the Lyrics Studio picker uses
        // (src/lib/openrouter-catalog.ts) — no second 850 KB fetch.
        models = await getOpenRouterCatalog();
      } catch {
        models = [];
      }
    } else if (provider === "openai") {
      info = `Connected — ${response.data.data?.length ?? 0} models available`;
    } else if (provider === "edenai") {
      info = `Connected — Eden AI API is active`;
    } else if (provider === "lyria") {
      info = `Connected — ${response.data.models?.length ?? response.data.data?.length ?? "unknown"} models available`;
    } else if (provider === "elevenlabs") {
      info = "Connected — ElevenLabs API is active";
    }

    return NextResponse.json({
      success: true,
      message: info,
      models: await withMeasuredSampling(models, provider === "openrouter" ? "openrouter" : String(provider)),
    });
  } catch (error: any) {
    const status = error.response?.status;
    const message = error.response?.data?.error?.message || error.response?.data?.message || error.message;

    if (provider === "musicgpt" && status === 422) {
      return NextResponse.json({
        success: true,
        message: "Connected — MusicGPT API key is valid (test payload rejected with 422 validation, expected).",
      });
    }

    if (provider === "apimart" && (status === 404 || status === 400)) {
      return NextResponse.json({
        success: true,
        message: "Connected — APIMart API key is valid (test task id not found, as expected).",
      });
    }

    if (provider === "quicklrc" && status === 400) {
      return NextResponse.json({
        success: true,
        message: "Connected — QuickLRC API key is valid (test request rejected with 400 validation, expected).",
      });
    }

    if (provider === "elevenlabs" && (status === 400 || status === 422)) {
      return NextResponse.json({
        success: true,
        message: "Connected — ElevenLabs API key is valid (test request rejected with validation error, as expected).",
      });
    }

    return NextResponse.json(
      { success: false, message: `Failed (${status || "network error"}): ${message}` },
      { status: 200 }
    );
  }
}
