import { callLLMWithAudio } from "@/lib/providers/llm";
import { db } from "@/db";
import { tracks, users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { resolveDnaAudioSource, LLM_AUDIO_MAX_BYTES } from "@/lib/dna-audio-source";
import { logToFile } from "@/lib/file-logger";

const ANALYSIS_LANGUAGE_NAME: Record<string, string> = {
  en: "English",
  nl: "Dutch",
};

const LOG_FILE = "track-dna.log";
function log(message: string): void {
  console.info(message);
  logToFile(LOG_FILE, message);
}
function warn(message: string, error?: unknown): void {
  console.warn(message, error ?? "");
  logToFile(LOG_FILE, error ? `${message} ${error instanceof Error ? error.stack || error.message : String(error)}` : message);
}

export interface AdvancedDnaResult {
  summary: string | null;
  lyricsAnalysis: string | null;
  compositionAnalysis: string | null;
  tips: string[];
  compositionScore: number | null;
  vocalScore: number | null;
  productionScore: number | null;
  overallScore: number | null;
}

function parseAdvancedDna(raw: string | null): AdvancedDnaResult | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AdvancedDnaResult;
  } catch {
    return null;
  }
}

// "Advanced Track DNA" — the deep-dive analysis that actually listens to the
// rendered audio (unlike the quick text-only "Analyze Composition" score),
// combined with the lyrics/style prompt, to produce a written critique and
// concrete improvement tips.
export async function analyzeAdvancedDna(
  trackId: string,
  { forceRefresh = false }: { forceRefresh?: boolean } = {}
): Promise<AdvancedDnaResult | null> {
  const [track] = await db.select().from(tracks).where(eq(tracks.id, trackId)).limit(1);
  if (!track) {
    log(`[advanced-dna] track ${trackId}: skip (not found)`);
    return null;
  }

  // Return the cached result unless a refresh is explicitly requested.
  if (!forceRefresh && track.advancedDna) {
    const cached = parseAdvancedDna(track.advancedDna);
    if (cached) {
      log(`[advanced-dna] track ${trackId}: using cached result (tips=${cached.tips.length})`);
      return cached;
    }
  }
  log(`[advanced-dna] track ${trackId}: starting analysis (forceRefresh=${forceRefresh}, instrumental=${!!track.instrumental})`);

  // Always analyse the smallest available audio file: ogg -> mp3 -> transcode
  // Always analysed as MP3 (see resolveDnaAudioSource). The byte budget keeps
  // the upload under the provider's request limit — long tracks used to fail
  // with HTTP 413 because the base64 body crossed it.
  const audioSource = await resolveDnaAudioSource(track, { maxBytes: LLM_AUDIO_MAX_BYTES });
  if (!audioSource) {
    warn(`[advanced-dna] track ${trackId}: no audio file available (no mp3/ogg and transcode failed)`);
    return null;
  }
  const lyrics = track.lyrics?.trim() || null;
  const prompt = track.prompt || null;
  const hasLyrics = !!lyrics && !track.instrumental;

  const [owner] = await db.select({ language: users.language }).from(users).where(eq(users.id, track.userId)).limit(1);
  const languageName = ANALYSIS_LANGUAGE_NAME[owner?.language || "en"] || ANALYSIS_LANGUAGE_NAME.en;

  const systemPrompt = `You are a professional music producer, songwriter, and critic.

Write your entire analysis (summary, lyricsAnalysis, compositionAnalysis, tips) in ${languageName} — that's the app's interface language for this user. This applies regardless of what language the lyrics or the style/prompt are in.

Listen closely to the audio and perform a thorough, in-depth analysis of the song, then give up to 5 actionable tips for improvement.

Where to draw each judgment from — this matters:
- Base compositionAnalysis primarily on what you actually HEAR: arrangement, structure (intro/verse/chorus/bridge flow), dynamics and build across sections, instrumentation, mix balance, vocal performance and delivery, production quality. Describe it as if you were listening blind.
- Base lyricsAnalysis primarily on the LYRICS TEXT itself (if provided): rhyme scheme, imagery, structure, narrative/emotional throughline, word choice, how well the lyrics match the vocal delivery you hear.
- The style/prompt is background context ONLY — it's the user's own generation instruction, not something to judge the song against or lean on for analysis. Use it at most to understand intended genre/mood; never cite it as evidence for a critique point. If your analysis would just be restating the prompt, that's a sign you're not listening/reading closely enough — dig into specifics only the audio or lyrics reveal.

Rules:
- Return ONLY strict JSON, no markdown, no code fences, no explanation outside the JSON.
- Format exactly: {"summary": "max 2 short sentences describing the song", "lyricsAnalysis": "a thorough paragraph (4-6 sentences) on lyrics quality", "compositionAnalysis": "a thorough paragraph (4-6 sentences) on composition/mix quality, grounded in what you actually hear", "tips": ["tip1", "tip2", "tip3", "tip4", "tip5"], "compositionScore": <number 1-10, one decimal>, "vocalScore": <number 1-10, one decimal, or null if there are no vocals>, "productionScore": <number 1-10, one decimal>}
- summary: max 2 concise sentences capturing tempo/mood/genre feel and the song's subject or theme, e.g. "Midtempo ballad about losing your youth, built around warm acoustic guitar and soft strings." Ground the instrumentation part in what you actually hear.
- Each tip: 1-2 sentences, specific and actionable, and grounded in something specific you heard or read — not generic songwriting advice.
- Maximum 5 tips (fewer OK if not applicable).
- If lyrics are not available, set lyricsAnalysis to null.
- compositionScore: 1-10 rating of the composition itself — structure, arrangement, melodic/harmonic development, dynamics and build across sections.
- vocalScore: 1-10 rating of the vocal performance — pitch accuracy, delivery, emotion, phrasing, how well it sits in the mix. null when the track is an instrumental or has no vocals.
- productionScore: 1-10 rating of the production/mix — clarity, balance, stereo image, loudness/ mastering feel, overall polish.
- Never assume the gender, identity, or background of the vocalist, narrator, or protagonist. Only say "he"/"she" (or a gendered noun like "man"/"vrouw") when the lyrics themselves make that explicit; otherwise use neutral wording — "the vocalist", "the narrator", "the protagonist" (in Dutch: "de vocalist", "de verteller", "de hoofdpersoon"). Guessing a gender from the sound of a voice is not allowed.
- Be honest and critical — the goal is improvement.`;

  let userText = hasLyrics ? `Lyrics:\n${lyrics!.slice(0, 4000)}` : "Lyrics: none (instrumental or not provided)";
  userText += `\n\nStyle/prompt (background context only, not the basis for your analysis): ${prompt || "Not provided"}`;

  try {
    log(
      `[advanced-dna] track ${trackId}: using ${audioSource.format} (${audioSource.s3Key}, ${audioSource.audioBuffer?.length ?? 0} bytes), hasLyrics=${hasLyrics}`
    );

    const raw = await callLLMWithAudio(
      "advanced",
      audioSource.audioBuffer,
      audioSource.format,
      systemPrompt,
      userText,
      "[llm][advanced]"
    );

    const cleaned = raw.replace(/^```[a-zA-Z]*\s*/g, "").replace(/\s*```$/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      warn(`[advanced-dna] track ${trackId}: could not find JSON in model response: ${JSON.stringify(cleaned.slice(0, 500))}`);
      return null;
    }

    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    const parseScore = (value: unknown): number | null => {
      const num = Number(value);
      if (value == null || !Number.isFinite(num)) return null;
      if (num < 1 || num > 10) return null;
      return Math.round(num * 10) / 10;
    };
    const compositionScore = parseScore(parsed.compositionScore);
    const vocalScore = parseScore(parsed.vocalScore);
    const productionScore = parseScore(parsed.productionScore);
    const subScores = [compositionScore, vocalScore, productionScore].filter((s): s is number => s != null);
    const overallScore = subScores.length > 0 ? Math.round((subScores.reduce((a, b) => a + b, 0) / subScores.length) * 10) / 10 : null;
    const result: AdvancedDnaResult = {
      summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, 400) : null,
      lyricsAnalysis: typeof parsed.lyricsAnalysis === "string" ? parsed.lyricsAnalysis : null,
      compositionAnalysis: typeof parsed.compositionAnalysis === "string" ? parsed.compositionAnalysis : null,
      tips: Array.isArray(parsed.tips) ? parsed.tips.filter((t: unknown): t is string => typeof t === "string").slice(0, 5) : [],
      compositionScore,
      vocalScore,
      productionScore,
      overallScore,
    };

    // Persist the result so it survives page reloads.
    await db.update(tracks).set({ advancedDna: JSON.stringify(result) }).where(eq(tracks.id, trackId));

    log(
      `[advanced-dna] track ${trackId}: success (tips=${result.tips.length}, summary=${result.summary?.length ?? 0} chars, lyricsAnalysis=${result.lyricsAnalysis?.length ?? 0} chars, compositionAnalysis=${result.compositionAnalysis?.length ?? 0} chars)`
    );
    return result;
  } catch (error) {
    warn(`[advanced-dna] analysis failed for track ${trackId}:`, error);
    // The route reports the reason to the user, so the provider's own message
    // (translated by toAudioProviderError) must survive instead of becoming a
    // generic 502. A failed JSON.parse is the one failure worth rewording.
    if (error instanceof SyntaxError) {
      throw new Error("The model returned a response that wasn't valid JSON — try again or switch Advanced DNA model.");
    }
    throw error instanceof Error ? error : new Error(String(error));
  }
}
