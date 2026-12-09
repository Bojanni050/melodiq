import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/db";
import { tracks } from "@/db/schema";
import type { AudioDna } from "@/lib/songs";

// Tunable — no real user data to calibrate against yet, easy to adjust here.
export const DEFAULT_SIMILARITY_THRESHOLD = 0.55;

// A signal must score at least this high (on its own 0..1 scale) to be
// listed as a "matched on" reason for a pair. Title never counts here —
// it's a weak extra signal, never a standalone trigger.
const MATCH_SIGNAL_THRESHOLD = 0.5;

// A confident language mismatch scores 0, not a fraction. It is a contradiction
// rather than a partial match, and a fraction cannot express how much: any
// penalty high enough to sink a shared style-prompt pair also sank a genuine
// near-identical lyric pair. Scoring 0 at weight 0.3 gets both right — a
// same-style song in another language drops to ~0.50 (below the threshold)
// while near-identical lyrics land at ~0.57 and still group.
//
// It is a scored signal rather than a hard filter for the same reason: the
// `tracks.language` column is only populated for tracks the user has actually
// played (see language-detect.ts), so splitting strictly on language would
// silently drop most pairs on a cold library. An unknown language contributes
// nothing at all, leaving such a pair scored exactly as it was before.
const WEIGHTS = { lyrics: 0.4, prompt: 0.3, audioDna: 0.15, title: 0.05, language: 0.3 } as const;

export type SimilarityMatchSignal = "lyrics" | "prompt" | "audioDna" | "title" | "language";

export type SimilarityCandidateGroup = {
  id: string;
  trackIds: string[];
  score: number;
  matchedOn: SimilarityMatchSignal[];
  // Dominant language across the group, for display. Null when the members
  // disagree or none of them has a known language.
  language: string | null;
};

export type TrackForSimilarity = {
  id: string;
  title: string | null;
  lyrics: string | null;
  prompt: string | null;
  audioDna: AudioDna | null;
  language?: string | null;
};

// Language names arrive from an LLM ("Dutch"), from the Lyric Studio picker
// ("Nederlands", "nl"), or from a user's own input — all free-form. Normalising
// to a canonical English key keeps "Dutch", "dutch" and "Nederlands" from
// looking like three different languages. Unlisted languages fall back to the
// lowercased trimmed string, so an unexpected value still groups consistently
// with itself instead of never matching anything.
const LANGUAGE_ALIASES: Record<string, string> = {
  dutch: "dutch",
  nederlands: "dutch",
  nl: "dutch",
  english: "english",
  engels: "english",
  en: "english",
  spanish: "spanish",
  espanol: "spanish",
  es: "spanish",
  french: "french",
  francais: "french",
  fr: "french",
  german: "german",
  deutsch: "german",
  duits: "german",
  de: "german",
  italian: "italian",
  italiaans: "italian",
  it: "italian",
  portuguese: "portuguese",
  portugues: "portuguese",
  pt: "portuguese",
  swedish: "swedish",
  svenska: "swedish",
  sv: "swedish",
  norwegian: "norwegian",
  norsk: "norwegian",
  danish: "danish",
  dansk: "danish",
  finnish: "finnish",
  suomi: "finnish",
  polish: "polish",
  polski: "polish",
  russian: "russian",
  russkiy: "russian",
  turkish: "turkish",
  turkce: "turkish",
  arabic: "arabic",
  hebrew: "hebrew",
  greek: "greek",
  japanese: "japanese",
  korean: "korean",
  chinese: "chinese",
};

const LANGUAGE_DISPLAY: Record<string, string> = {
  dutch: "Dutch",
  english: "English",
  spanish: "Spanish",
  french: "French",
  german: "German",
  italian: "Italian",
  portuguese: "Portuguese",
  swedish: "Swedish",
  norwegian: "Norwegian",
  danish: "Danish",
  finnish: "Finnish",
  polish: "Polish",
  russian: "Russian",
  turkish: "Turkish",
  arabic: "Arabic",
  hebrew: "Hebrew",
  greek: "Greek",
  japanese: "Japanese",
  korean: "Korean",
  chinese: "Chinese",
};

/** Canonical key for a language label, or null when absent or explicitly unknown. */
export function normalizeLanguage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/[.!]+$/, "");
  if (!key || key === "unknown" || key === "onbekend") return null;
  return LANGUAGE_ALIASES[key] ?? key;
}

/** Human-readable label for a canonical language key. */
export function languageLabel(key: string | null): string | null {
  if (!key) return null;
  return LANGUAGE_DISPLAY[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((token) => token.length > 0)
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

// Token-set Jaccard similarity, 0..1. Cheap and explainable — good enough
// for an O(n^2) pairwise scan over a user's library, no external dependency.
export function computeTextSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  return jaccard(tokenize(a ?? ""), tokenize(b ?? ""));
}

// Per-track token cache keyed by object identity, so groupBySimilarity's
// O(n^2) pairwise scan tokenizes each track's lyrics/prompt/title once
// instead of ~n times (lyrics can be large — this matters at library scale).
const tokenCache = new WeakMap<TrackForSimilarity, { lyrics: Set<string>; prompt: Set<string>; title: Set<string> }>();

function tokensFor(track: TrackForSimilarity) {
  let cached = tokenCache.get(track);
  if (!cached) {
    cached = {
      lyrics: tokenize(track.lyrics ?? ""),
      prompt: tokenize(track.prompt ?? ""),
      title: tokenize(track.title ?? ""),
    };
    tokenCache.set(track, cached);
  }
  return cached;
}

// Heuristic 0..1 distance (lower = closer) over the existing AudioDna JSON
// fields — there's no real audio fingerprint/embedding in this codebase, so
// this approximates "audioDna nearness" from tempo/key/energy/loudness/tags.
export function computeAudioDnaDistance(a: AudioDna | null, b: AudioDna | null): number {
  if (!a || !b) return 1;

  const parts: number[] = [];

  if (a.tempo != null && b.tempo != null) {
    parts.push(Math.min(1, Math.abs(a.tempo - b.tempo) / 60));
  }
  if (a.energy != null && b.energy != null) {
    parts.push(Math.min(1, Math.abs(a.energy - b.energy) / 100));
  }
  if (a.loudness != null && b.loudness != null) {
    parts.push(Math.min(1, Math.abs(a.loudness - b.loudness) / 20));
  }
  if (a.key != null && b.key != null) {
    parts.push(a.key === b.key ? 0 : 1);
  }
  if (a.atmosphereTags && b.atmosphereTags && (a.atmosphereTags.length > 0 || b.atmosphereTags.length > 0)) {
    const similarity = jaccard(
      new Set(a.atmosphereTags.map((t) => t.toLowerCase())),
      new Set(b.atmosphereTags.map((t) => t.toLowerCase()))
    );
    parts.push(1 - similarity);
  }

  if (parts.length === 0) return 1;
  return parts.reduce((sum, p) => sum + p, 0) / parts.length;
}

// Weighted aggregate over available signals. Missing signals (e.g. no
// lyrics on an instrumental) are dropped and the rest reweighted, rather
// than penalized. If lyrics/prompt/audioDna are ALL unavailable for a pair,
// title alone must never carry a match — score is forced to 0 in that case.
export function computePairScore(
  trackA: TrackForSimilarity,
  trackB: TrackForSimilarity
): { score: number; matchedOn: SimilarityMatchSignal[] } {
  const signals: { key: SimilarityMatchSignal; value: number; weight: number }[] = [];
  const tokensA = tokensFor(trackA);
  const tokensB = tokensFor(trackB);

  if (trackA.lyrics?.trim() && trackB.lyrics?.trim()) {
    signals.push({ key: "lyrics", value: jaccard(tokensA.lyrics, tokensB.lyrics), weight: WEIGHTS.lyrics });
  }
  if (trackA.prompt?.trim() && trackB.prompt?.trim()) {
    signals.push({ key: "prompt", value: jaccard(tokensA.prompt, tokensB.prompt), weight: WEIGHTS.prompt });
  }
  if (trackA.audioDna && trackB.audioDna) {
    signals.push({
      key: "audioDna",
      value: 1 - computeAudioDnaDistance(trackA.audioDna, trackB.audioDna),
      weight: WEIGHTS.audioDna,
    });
  }

  const hasPrimarySignal = signals.length > 0;

  // Language is a confidence signal, not a gate: it only contributes when both
  // sides actually have a detected language. Same language scores 1; a clear
  // mismatch scores 0, which is enough to outweigh a shared style prompt while
  // still letting near-identical lyrics win the pair.
  const langA = normalizeLanguage(trackA.language);
  const langB = normalizeLanguage(trackB.language);
  if (langA && langB) {
    signals.push({
      key: "language",
      value: langA === langB ? 1 : 0,
      weight: WEIGHTS.language,
    });
  }

  // Title is only ever added alongside at least one primary signal — with
  // no lyrics/prompt/audioDna to compare, there's no basis for a match.
  // Skipped when both titles are empty too, so two untitled tracks don't
  // get penalized by a spurious empty-vs-empty comparison.
  if (hasPrimarySignal && (trackA.title?.trim() || trackB.title?.trim())) {
    signals.push({ key: "title", value: jaccard(tokensA.title, tokensB.title), weight: WEIGHTS.title });
  }

  if (!hasPrimarySignal) return { score: 0, matchedOn: [] };

  const totalWeight = signals.reduce((sum, s) => sum + s.weight, 0);
  const score = signals.reduce((sum, s) => sum + s.value * s.weight, 0) / totalWeight;
  const matchedOn = signals.filter((s) => s.key !== "title" && s.value >= MATCH_SIGNAL_THRESHOLD).map((s) => s.key);

  return { score, matchedOn };
}

// Whether both tracks actually carry the data a signal needs. Used when
// summarising a finished group: a signal is only advertised when it matched in
// the majority of the pairs where it could be compared, so one stray pair
// cannot label a whole group.
function isSignalComparable(
  signal: SimilarityMatchSignal,
  a: TrackForSimilarity,
  b: TrackForSimilarity
): boolean {
  switch (signal) {
    case "lyrics":
      return !!(a.lyrics?.trim() && b.lyrics?.trim());
    case "prompt":
      return !!(a.prompt?.trim() && b.prompt?.trim());
    case "audioDna":
      return !!(a.audioDna && b.audioDna);
    case "language":
      return !!(normalizeLanguage(a.language) && normalizeLanguage(b.language));
    case "title":
      return !!(a.title?.trim() || b.title?.trim());
  }
}

// Signals that can be shown as a reason for a group. Title is deliberately
// absent: it never carries a match on its own (see computePairScore).
const GROUP_SIGNALS: SimilarityMatchSignal[] = ["lyrics", "prompt", "audioDna", "language"];

// Pure, unit-testable: pairwise scoring + average-linkage clustering. Groups of
// size 1 (no match) are dropped.
//
// The previous implementation used single-linkage union-find: any pair above
// the threshold merged two clusters, so A~B and B~C pulled A and C into one
// group even when A and C were barely related. A library with a handful of
// variants could collapse into one giant "duplicate" group that way. Average
// linkage fixes that: a track only joins a group when its *mean* score against
// every current member clears the threshold. That still lets a real family of
// variants grow (each new version resembles the family, not just one sibling),
// and it guarantees the reported group score stays at or above the threshold.
export function groupBySimilarity(
  tracksForSimilarity: TrackForSimilarity[],
  minScore: number = DEFAULT_SIMILARITY_THRESHOLD
): SimilarityCandidateGroup[] {
  // The score matrix is indexed by position, so a duplicated id would make two
  // rows overwrite each other's scores. The DB cannot produce one, but the
  // function is exported and used in tests, so guard it here.
  const tracks: TrackForSimilarity[] = [];
  const seenIds = new Set<string>();
  for (const track of tracksForSimilarity) {
    if (seenIds.has(track.id)) continue;
    seenIds.add(track.id);
    tracks.push(track);
  }

  const n = tracks.length;
  if (n < 2) return [];

  // Pairwise scores in a flat float matrix. Tokenization is already cached per
  // track, so during cluster growth a lookup is much cheaper than another
  // computePairScore call, and a Float32Array avoids an n² object graph.
  const scores = new Float32Array(n * n);
  const qualifyingEdges: { a: number; b: number; score: number }[] = [];

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const { score, matchedOn } = computePairScore(tracks[i], tracks[j]);
      scores[i * n + j] = score;
      scores[j * n + i] = score;
      if (score >= minScore && matchedOn.length > 0) {
        qualifyingEdges.push({ a: i, b: j, score });
      }
    }
  }

  // Strongest pairs become seeds. A seed only starts a group when neither of
  // its tracks was claimed by an earlier (stronger) group.
  qualifyingEdges.sort((x, y) => y.score - x.score);

  const assigned = new Uint8Array(n);
  const groupMembers: number[][] = [];

  for (const seed of qualifyingEdges) {
    if (assigned[seed.a] || assigned[seed.b]) continue;

    const members = [seed.a, seed.b];
    assigned[seed.a] = 1;
    assigned[seed.b] = 1;

    // Running sum of each unassigned track's score against the group, kept up
    // to date as members are added, so the average is O(1) per candidate.
    const scoreSum = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      if (assigned[k]) continue;
      scoreSum[k] = scores[k * n + seed.a] + scores[k * n + seed.b];
    }

    for (;;) {
      let best = -1;
      let bestAverage = minScore;

      for (let k = 0; k < n; k++) {
        if (assigned[k]) continue;
        const average = scoreSum[k] / members.length;
        if (average >= bestAverage) {
          best = k;
          bestAverage = average;
        }
      }

      if (best < 0) break;

      assigned[best] = 1;
      members.push(best);
      for (let k = 0; k < n; k++) {
        if (assigned[k]) continue;
        scoreSum[k] += scores[k * n + best];
      }
    }

    groupMembers.push(members);
  }

  return groupMembers
    .map((members) => {
      // Honest group score: the mean of *every* pair inside the group, not just
      // the accepted links (the old code averaged only edges above the
      // threshold, so a chained group reported an inflated number).
      let scoreSum = 0;
      let pairCount = 0;
      const signalHits = new Map<SimilarityMatchSignal, number>();
      const signalComparable = new Map<SimilarityMatchSignal, number>();

      for (let x = 0; x < members.length; x++) {
        for (let y = x + 1; y < members.length; y++) {
          const a = tracks[members[x]];
          const b = tracks[members[y]];
          scoreSum += scores[members[x] * n + members[y]];
          pairCount++;

          const { matchedOn } = computePairScore(a, b);
          for (const signal of matchedOn) {
            signalHits.set(signal, (signalHits.get(signal) ?? 0) + 1);
          }
          for (const signal of GROUP_SIGNALS) {
            if (isSignalComparable(signal, a, b)) {
              signalComparable.set(signal, (signalComparable.get(signal) ?? 0) + 1);
            }
          }
        }
      }

      const matchedOn = GROUP_SIGNALS.filter((signal) => {
        const hits = signalHits.get(signal) ?? 0;
        const comparable = signalComparable.get(signal) ?? 0;
        return hits > 0 && hits * 2 >= comparable;
      }).sort((a, b) => (signalHits.get(b) ?? 0) - (signalHits.get(a) ?? 0));

      // A group only gets a language when every member that has one agrees; a
      // single outlier (say one translated track in a Dutch group) leaves the
      // label off rather than claiming something untrue.
      const memberLanguages = members
        .map((index) => normalizeLanguage(tracks[index].language))
        .filter((language): language is string => language !== null);
      const uniqueLanguages = new Set(memberLanguages);
      const language = uniqueLanguages.size === 1 ? Array.from(uniqueLanguages)[0] : null;

      return {
        // The seed track anchors the id so it stays stable while the group's
        // membership grows or its other members are archived.
        id: tracks[members[0]].id,
        trackIds: members.map((index) => tracks[index].id),
        score: pairCount > 0 ? scoreSum / pairCount : 0,
        matchedOn,
        language,
      };
    })
    .sort((a, b) => b.score - a.score);
}

function parseAudioDnaJson(raw: string | null): AudioDna | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AudioDna;
  } catch {
    return null;
  }
}

// Thin DB-fetch wrapper around the pure groupBySimilarity.
export async function findDuplicateCandidateGroups(
  userId: string,
  options?: { minScore?: number }
): Promise<SimilarityCandidateGroup[]> {
  const rows = await db
    .select({
      id: tracks.id,
      title: tracks.title,
      lyrics: tracks.lyrics,
      prompt: tracks.prompt,
      audioDna: tracks.audioDna,
      language: tracks.language,
      releaseStatus: tracks.releaseStatus,
    })
    .from(tracks)
    .where(and(eq(tracks.userId, userId), isNull(tracks.deletedAt), isNull(tracks.archivedAt), isNull(tracks.hiddenAt)));

  // Published / Master Track / playlist members are NO LONGER excluded here.
  // They used to be dropped before grouping so a group could never form around
  // a track that could not itself be archived. Archiving is now a soft,
  // informed choice rather than a blocked one, so those tracks participate
  // normally and the UI warns per track at confirmation time instead.
  const forSimilarity: TrackForSimilarity[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    lyrics: row.lyrics,
    prompt: row.prompt,
    audioDna: parseAudioDnaJson(row.audioDna),
    language: row.language,
  }));

  return groupBySimilarity(forSimilarity, options?.minScore);
}
