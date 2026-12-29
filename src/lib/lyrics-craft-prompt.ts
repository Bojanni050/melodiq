import { buildAvoidWordsInstruction } from "@/lib/lyrics-avoid-words";

/**
 * Shared songwriting craft rules, owned by MelodIQ.
 *
 * These rules are written from general songwriting craft only. External
 * anti-AI word/phrase lists, sentence-mould tables and detector scores (such as
 * Tasteless) are deliberately NOT used here: the Tasteless Public Awareness
 * License v1.0 (sections 3a–3c) forbids using that work to improve a generative
 * AI system or to make generated lyrics harder to recognise as AI.
 */

/** Core lines already shared by Lyrics Studio generation and LyricIQ polishing. */
export const LYRICS_CORE_CRAFT_RULES = `Write with the sensibility of an experienced songwriter. Aim for lyrics that feel naturally written, specific to the story and emotionally believable rather than polished for the sake of sounding poetic.
Favor fresh observations, concrete situations, human behavior, subtle tension and details that feel naturally discovered within the story. Let emotion emerge through what people do, say, notice, avoid and leave unsaid.
Use simple language when simple language is right. Allow imperfections, ambiguity, conversational phrasing and unexpected turns. Don't make every line profound. Don't force imagery, metaphors, rhyme or symmetry.
Avoid predictable songwriting patterns by making the lyric feel specific to its characters, situation and point of view. Choose the less obvious expression when a familiar phrase comes naturally to mind.
Keep the writing understated and confident. Trust the listener to understand what is happening without explaining every emotion or meaning.
Prioritize authenticity, specificity, narrative coherence and memorable phrasing over lyrical decoration. The result should feel lived-in, distinctive and effortless rather than "written."`;

const LYRICS_PROSODY_RULE =
  "Keep syllable flow natural and singable — let meaningful words (nouns, verbs, adjectives) fall on the strong beats, the way they would if spoken aloud, and keep small connector words (a, the, of, and, to) light.";

const LYRICS_STOCK_PROPS_RULE =
  'Avoid AI songwriting clichés: stock breakup/nostalgia props like "your coat still on my chair", "half-empty cups gone cold", cold coffee, unmade beds, ticking clocks, or fading photographs. If the topic calls for that kind of imagery, find a detail specific to this song\'s actual topic and mood instead of reaching for the generic default';

/**
 * Additional rules for paths that write NEW lyrics (not LyricIQ, which edits
 * conservatively and must not rewrite strong lines unprompted).
 */
const LYRICS_GENERATION_RULES = [
  "Anchor each section in details that belong to this song's specific topic, characters and setting — a concrete object, place, time, sound, gesture or small action that could not be dropped unchanged into an unrelated song.",
  "Move the thought forward instead of circling it: each line or couplet adds a new observation, action, consequence or shift in perspective, rather than rephrasing the previous line's emotion in a fresh metaphor.",
  "End verses and bridges on a concrete image, action or unresolved detail rather than a tidy moral, life lesson or summary of what the song means.",
  "Prefer one precise verb or specific noun over stacked adjectives and abstract emotion labels. Keep natural spoken word order: never invert syntax or pad a line with filler words just to force a rhyme.",
  "Before returning, silently revise any line that could sit unchanged in an unrelated song, merely restates an earlier line without advancing the thought, or explains a feeling the previous image already conveyed.",
].join("\n");

/** System-prompt block for prompts that write new lyrics from scratch. */
export function buildLyricsGenerationCraftInstruction(): string {
  return [
    LYRICS_CORE_CRAFT_RULES,
    LYRICS_PROSODY_RULE,
    LYRICS_STOCK_PROPS_RULE,
    LYRICS_GENERATION_RULES,
    buildAvoidWordsInstruction(),
  ].join("\n");
}
