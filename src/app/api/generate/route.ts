export const runtime = "nodejs";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth } from "@/lib/require-auth";
import { validateProviderApiKeys } from "@/lib/settings";
import { users } from "@/db/schema";
import { checkRateLimit } from "@/lib/services/rateLimitService";
import { resolveTrackTitle, scheduleInstrumentalTitleUpgrade } from "@/lib/services/titleService";
import { insertPendingTrack, markTrackFailed, normalizeVocalGender } from "@/lib/services/trackService";
import { logApi } from "@/lib/logger";
import {
  dispatchMinimaxViaPoYo,
  dispatchPoYo,
  dispatchPoYoInspo,
  dispatchLyria,
  dispatchMinimax,
  dispatchTempolor,
  dispatchMusicGpt,
  dispatchMureka,
  dispatchHeartMula,
  dispatchApiframe,
  dispatchApimart,
  dispatchApimartInspo,
  type GenerationContext,
} from "@/lib/services/generationService";
import { supportsInspiration } from "@/lib/inspiration";
import { isDnaStrength, loadDnaContext } from "@/lib/dna/context-service";
import { mergeDnaIntoPrompt } from "@/lib/dna/context";
import { parseHabit } from "@/lib/dna/habits";
import { recordGenerationHabit, refreshDnaAfterGeneration } from "@/lib/dna/repository";
import { POYO_VOICE_MODELS } from "@/lib/providers/poyo";

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  const [ownerForArtistName] = await db
    .select({ artistAlias: users.artistAlias, name: users.name, writerAlias: users.writerAlias })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const defaultArtistName = ownerForArtistName?.artistAlias?.trim() || ownerForArtistName?.name?.trim() || null;
  const defaultWriterName = ownerForArtistName?.writerAlias?.trim() || defaultArtistName;

  if (!checkRateLimit(userId)) {
    return NextResponse.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
  }

  const body = await request.json();
  const {
    provider, providerModel, prompt, lyrics, instrumental, title,
    vocalGender, weirdness, styleInfluence, audioWeight, negativeTags,
    personaId, dnaModelId, artistName, writerName,
    apimartVariety, apimartMaxMode, apimartAudioFormat,
    poyoVariety,
    inspirationTrackIds, inspirationAudioWeight,
    dnaInfluence,
  } = body;

  // PoYo's V6 family uses a numeric 0-4 "variety" field (same range as the
  // UI's off/normal/high/extra/max labels, reused from the APIMart V6 control).
  const POYO_VARIETY_LEVELS: Record<string, number> = { off: 0, normal: 1, high: 2, extra: 3, max: 4 };
  const normalizedPoYoVariety = typeof poyoVariety === "string" ? POYO_VARIETY_LEVELS[poyoVariety] : undefined;

  const normalizedPrompt = typeof prompt === "string" ? prompt.trim() : "";
  const normalizedTitle = typeof title === "string" ? title.trim() : "";
  const resolvedArtistName = (typeof artistName === "string" ? artistName.trim() : "") || defaultArtistName;
  const resolvedWriterName = (typeof writerName === "string" ? writerName.trim() : "") || defaultWriterName;

  const allowedProviders = ["lyria", "poyo", "tempolor", "musicgpt", "minimax", "mureka", "heartmula", "apiframe", "apimart"];
  const poyoValidModels = ["V4", "V4_5", "V4_SALL", "V4_SPLUS", "V5", "V5_5", "V6", "V6_WILD", "V6_MINI"];
  const isMinimaxViaPoYo = provider === "poyo" && providerModel === "minimax-music-2.6";
  const normalizedPoYoModel = providerModel?.toUpperCase().replace(/[.-]/g, "_") || "V5_5";

  // Input validation
  if (!prompt || typeof prompt !== "string") {
    return NextResponse.json({ error: "prompt is required" }, { status: 400 });
  }
  if (prompt.length > 2000) {
    return NextResponse.json({ error: "prompt must be 2000 characters or fewer" }, { status: 400 });
  }
  if (lyrics !== undefined && lyrics !== null && (typeof lyrics !== "string" || lyrics.length > 10000)) {
    return NextResponse.json({ error: "lyrics must be 10000 characters or fewer" }, { status: 400 });
  }
  if (provider === "musicgpt" && typeof lyrics === "string" && lyrics.length > 3000) {
    return NextResponse.json({ error: "MusicGPT lyrics must be 3000 characters or fewer" }, { status: 400 });
  }
  if (provider === "minimax" && typeof lyrics === "string" && lyrics.length > 3000) {
    return NextResponse.json({ error: "Minimax lyrics must be 3000 characters or fewer" }, { status: 400 });
  }
  if (isMinimaxViaPoYo && typeof lyrics === "string" && lyrics.length > 3500) {
    return NextResponse.json({ error: "Minimax via PoYo lyrics must be 3500 characters or fewer" }, { status: 400 });
  }
  if (provider === "mureka" && !instrumental && !lyrics?.trim()) {
    return NextResponse.json({ error: "Mureka requires lyrics" }, { status: 400 });
  }
  if (provider === "heartmula" && !lyrics?.trim()) {
    return NextResponse.json({ error: "HeartMuLa requires lyrics with structure tags (e.g. [Verse], [Chorus], [intro-short])" }, { status: 400 });
  }
  if (provider === "apimart" && personaId && !instrumental && !lyrics?.trim()) {
    return NextResponse.json({ error: "Using a cloned voice requires lyrics (custom mode)" }, { status: 400 });
  }
  if (provider === "poyo" && personaId) {
    if (instrumental) {
      return NextResponse.json({ error: "A cloned voice cannot be used on an instrumental track" }, { status: 400 });
    }
    if (!lyrics?.trim()) {
      return NextResponse.json({ error: "Using a cloned voice requires lyrics (custom mode)" }, { status: 400 });
    }
    if (!POYO_VOICE_MODELS.includes(normalizedPoYoModel)) {
      return NextResponse.json(
        { error: `A PoYo cloned voice only works with ${POYO_VOICE_MODELS.join(", ")}` },
        { status: 400 }
      );
    }
  }
  // A DNA model carries both the style and the vocals it was trained on, so
  // APIMart refuses it together with a persona. The UI lets the user pick one;
  // the API enforces it too.
  const normalizedDnaModelId =
    typeof dnaModelId === "string" && dnaModelId.trim() ? dnaModelId.trim() : undefined;
  if (normalizedDnaModelId && provider !== "apimart") {
    return NextResponse.json({ error: "A DNA model only works with APIMart" }, { status: 400 });
  }
  if (normalizedDnaModelId && personaId) {
    return NextResponse.json({ error: "Choose a cloned voice or a DNA model, not both" }, { status: 400 });
  }
  // Empty or missing = no inspiration = normal generation. Only a
  // non-empty list takes the inspo path (and then requires APIMart or PoYo v6).
  const normalizedInspirationTrackIds = Array.isArray(inspirationTrackIds)
    ? [...new Set(inspirationTrackIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))].slice(0, 4)
    : [];
  if (normalizedInspirationTrackIds.length > 0 && !supportsInspiration(provider, providerModel)) {
    return NextResponse.json({ error: "Inspiration requires APIMart v6/v6.1 or PoYo v6/v5.5" }, { status: 400 });
  }
  // APIMart's inspo endpoint has no persona_id field, so reference audio and a
  // cloned voice can never travel together. Reject it instead of quietly
  // generating with a stranger's vocals: the Studio already leaves the persona
  // out and tells the user; this covers direct API calls.
  if (personaId && normalizedInspirationTrackIds.length > 0) {
    return NextResponse.json(
      { error: "A cloned voice cannot be combined with inspiration references" },
      { status: 400 },
    );
  }
  // The inspiration path sends reference audio instead of a custom model, so the
  // two cannot travel together.
  if (normalizedDnaModelId && normalizedInspirationTrackIds.length > 0) {
    return NextResponse.json(
      { error: "A DNA model cannot be combined with inspiration references" },
      { status: 400 },
    );
  }
  const normalizedInspirationAudioWeight =
    typeof inspirationAudioWeight === "number" && Number.isFinite(inspirationAudioWeight)
      ? Math.min(100, Math.max(0, Math.round(inspirationAudioWeight)))
      : 20;
  if (title !== undefined && title !== null && (typeof title !== "string" || title.length > 255)) {
    return NextResponse.json({ error: "title must be 255 characters or fewer" }, { status: 400 });
  }
  if (!allowedProviders.includes(provider)) {
    return NextResponse.json({ error: "Unknown provider" }, { status: 400 });
  }
  if (provider === "poyo" && !isMinimaxViaPoYo && !poyoValidModels.includes(normalizedPoYoModel)) {
    return NextResponse.json({ error: `Invalid PoYo model. Supported: ${poyoValidModels.join(", ")}` }, { status: 400 });
  }

  // Validate API keys
  const validation = await validateProviderApiKeys(provider);
  if (!validation.valid) {
    return NextResponse.json({ error: `Missing API configuration: ${validation.missing.join(", ")}. Please configure these in Settings.` }, { status: 400 });
  }

  // Habits (Melody DNA): one row per request, written before dispatch so a
  // provider failure still says something about how the user starts. Fire and
  // forget — logging a habit must never delay or fail a generation.
  const habit = parseHabit(body.habit);
  if (habit) {
    void recordGenerationHabit({
      userId,
      provider,
      providerModel: typeof providerModel === "string" ? providerModel : null,
      ...habit,
      // The name the track will actually be saved under, so this event can be
      // counted in that alias's profile (and in the account-wide one).
      artistAlias: resolvedArtistName,
    })
      // The habits cards read the stored snapshot, so without this a new event
      // only shows up after a manual rebuild. Same pattern as saved lyrics and
      // presets: refresh in the background, never on the request's critical path.
      .then(() => refreshDnaAfterGeneration(userId, resolvedArtistName))
      .catch((error) => {
        console.error("Failed to record generation habit:", error);
      });
  }

  // Melody DNA: opt-in per request ("off" when the field is absent, so API
  // clients keep their exact prompt). The hint is appended to the style string
  // the provider receives and is trimmed to fit — the user's own prompt is
  // never shortened.
  const dnaStrength = isDnaStrength(dnaInfluence) ? dnaInfluence : "off";
  let effectivePrompt = normalizedPrompt;
  if (dnaStrength !== "off") {
    const dnaContext = await loadDnaContext(userId, dnaStrength);
    effectivePrompt = mergeDnaIntoPrompt(normalizedPrompt, dnaContext.text, dnaStrength);
  }
  // The track stores the user's own text plus the hint in its own column, so
  // Reuse Prompt and edits never drag DNA tags back into the Studio. Merge only
  // ever appends, so everything past the original prompt is the hint.
  const dnaPromptHint =
    effectivePrompt !== normalizedPrompt
      ? effectivePrompt.slice(normalizedPrompt.length).replace(/^[\s,]+/, "")
      : null;

  // Resolve title from the user's own text plus the deterministic fallback —
  // uses the raw prompt, since DNA tags would only pull the title towards genre
  // words. The AI title for instrumental tracks is scheduled *after* the track
  // row exists (see below): it used to hold up every generation by 1-3s.
  const resolvedTitle = await resolveTrackTitle({ userTitle: normalizedTitle, instrumental: instrumental || false, prompt: normalizedPrompt, provider });

  const ctx: GenerationContext = {
    userId, startTime, provider, providerModel, prompt: effectivePrompt, originalPrompt: normalizedPrompt, dnaPromptHint, lyrics, instrumental: instrumental || false,
    resolvedTitle, resolvedArtistName, resolvedWriterName,
    vocalGender, weirdness, styleInfluence, audioWeight, negativeTags, personaId,
    dnaModelId: normalizedDnaModelId,
    normalizedPoYoModel, isMinimaxViaPoYo,
    apimartVariety, apimartMaxMode, apimartAudioFormat,
    poyoVariety: normalizedPoYoVariety,
    inspirationTrackIds: normalizedInspirationTrackIds,
    inspoAudioWeight: normalizedInspirationAudioWeight,
  };

  // Providers that manage their own track insertion
  if (isMinimaxViaPoYo) return dispatchMinimaxViaPoYo(ctx);
  if (provider === "poyo") {
    if (normalizedInspirationTrackIds.length > 0) return dispatchPoYoInspo(ctx);
    return dispatchPoYo(ctx);
  }

  // All remaining providers share a single upfront pending track insert
  const track = await insertPendingTrack({
    userId, provider, providerModel, prompt: normalizedPrompt, dnaPromptHint, lyrics: lyrics || null,
    instrumental: instrumental || false, title: resolvedTitle,
    artistName: resolvedArtistName, writerName: resolvedWriterName,
    vocalGender: normalizeVocalGender(vocalGender),
  });

  // Instrumental tracks have no lyrics for the client's /api/generate-title to
  // work from, so their title gets an AI upgrade here: after the row exists and
  // without holding up the dispatch. Only touches a title this flow set itself.
  // (Providers that insert their own row — PoYo and MiniMax-via-PoYo — return
  // earlier and keep the derived title.)
  if (!normalizedTitle && (instrumental || false)) {
    scheduleInstrumentalTitleUpgrade({ trackId: track.id!, prompt: normalizedPrompt, currentTitle: resolvedTitle });
  }

  try {
    if (provider === "lyria") return await dispatchLyria(ctx, track);
    if (provider === "minimax") return await dispatchMinimax(ctx, track);
    if (provider === "tempolor") return await dispatchTempolor(ctx, track);
    if (provider === "musicgpt") return await dispatchMusicGpt(ctx, track);
    if (provider === "mureka") return await dispatchMureka(ctx, track);
    if (provider === "heartmula") return await dispatchHeartMula(ctx, track);
    if (provider === "apiframe") return await dispatchApiframe(ctx, track);
    if (provider === "apimart") {
      if (normalizedInspirationTrackIds.length > 0) return await dispatchApimartInspo(ctx, track);
      return await dispatchApimart(ctx, track);
    }

    return NextResponse.json({ error: "Unknown provider" }, { status: 400 });
  } catch (error: any) {
    const isCopyright = error.message === "COPYRIGHT";
    const errorMessage = isCopyright
      ? "Copyright detected -> click Optimize in Studio to rewrite safely"
      : error.message || "Generation failed";

    await markTrackFailed(track.id!, errorMessage);

    await logApi({
      userId, type: "generation", provider, endpoint: "/api/generate",
      request: JSON.stringify({ provider, providerModel, prompt }),
      response: JSON.stringify({ error: error.message }),
      statusCode: error.statusCode || 500,
      duration: Date.now() - startTime,
    });

    return NextResponse.json({ error: errorMessage }, { status: isCopyright ? 400 : 500 });
  }
}
