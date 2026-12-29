import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { callLLMMock, requireAuthMock } = vi.hoisted(() => ({
  callLLMMock: vi.fn(),
  requireAuthMock: vi.fn(),
}));

vi.mock("@/lib/providers/llm", () => ({ callLLM: callLLMMock }));
vi.mock("@/lib/require-auth", () => ({ requireAuth: requireAuthMock }));

import {
  LYRICS_CORE_CRAFT_RULES,
  buildLyricsGenerationCraftInstruction,
} from "../lyrics-craft-prompt";
import { buildAvoidWordsInstruction } from "../lyrics-avoid-words";
import { buildBlockPrompts, type BlockPromptParams } from "../lyrics-block-prompt";
import { POST as llmRoutePost } from "@/app/api/llm/route";
import { POST as lyricIqRoutePost } from "@/app/api/lyric-studio/lyric-iq/route";

function jsonRequest(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const blockBase: BlockPromptParams = {
  blockType: "verse",
  blockLabel: "Verse 1",
  topic: "night shift at the harbour",
  mood: "restless",
  language: "Dutch",
  style: "indie rock",
  existingBlocks: [],
  vocalistTag: "auto",
  performerDirections: "",
  literalnessLevel: 5,
  creativityLevel: 5,
  lineCount: 4,
};

describe("lyrics craft prompt", () => {
  it("combines core craft, generation rules and avoid-words without external detector data", () => {
    const instruction = buildLyricsGenerationCraftInstruction();

    expect(instruction).toContain(LYRICS_CORE_CRAFT_RULES);
    expect(instruction).toContain(buildAvoidWordsInstruction());
    expect(instruction).toContain("Move the thought forward instead of circling it");
    expect(instruction).toContain("rather than a tidy moral, life lesson or summary");
    expect(instruction).toContain("never invert syntax or pad a line with filler words");

    // Core lines appear exactly once (no duplicate paragraphs from merging).
    for (const line of LYRICS_CORE_CRAFT_RULES.split("\n")) {
      expect(instruction.split(line).length - 1).toBe(1);
    }

    // Guardrail: nothing from the Tasteless dataset/checker may be embedded.
    for (const forbidden of ["tasteless", "slop score", "slop card", "the room goes still"]) {
      expect(instruction.toLowerCase()).not.toContain(forbidden);
    }
  });

  it("keeps the Lyrics Studio block system prompt static and craft-complete", () => {
    const low = buildBlockPrompts({ ...blockBase, literalnessLevel: 1, creativityLevel: 1 });
    const high = buildBlockPrompts({ ...blockBase, literalnessLevel: 10, creativityLevel: 10, blockType: "bridge", blockLabel: "Bridge" });

    expect(low.systemPrompt).toBe(high.systemPrompt);
    expect(low.systemPrompt).toContain(buildLyricsGenerationCraftInstruction());
    expect(low.systemPrompt).toContain("Chorus lines should be punchy and memorable");
    expect(low.systemPrompt).toContain("Bridge should contrast emotionally with the verses");
    expect(low.systemPrompt).not.toContain(blockBase.topic);
  });
});

describe("lyric generation routes share the craft contract", () => {
  beforeEach(() => {
    callLLMMock.mockReset();
    callLLMMock.mockResolvedValue("[Verse]\nTestregel");
    requireAuthMock.mockReset();
    requireAuthMock.mockResolvedValue({ userId: "user-1" });
  });

  it("/api/llm type=lyrics uses the shared craft rules and drops the 'poetic freedom / avoid literal' bias", async () => {
    const response = await llmRoutePost(
      jsonRequest("http://localhost/api/llm", {
        type: "lyrics",
        idea: "een nachtbus door de stad",
        language: "Dutch",
        structure: "[Verse]\n[Chorus]",
      })
    );

    expect(response.status).toBe(200);
    expect(callLLMMock).toHaveBeenCalledTimes(1);
    const [, systemPrompt] = callLLMMock.mock.calls[0];
    expect(systemPrompt).toContain(buildLyricsGenerationCraftInstruction());
    expect(systemPrompt).not.toContain("Avoid literal or generic phrasing");
    expect(systemPrompt).not.toContain("poetic freedom");
    // Structure and section-tag contract stays intact.
    expect(systemPrompt).toContain("Follow the song structure exactly as provided.");
    expect(systemPrompt).toContain("Keep section tags in English.");
  });

  it("/api/llm returns empty lyrics for instrumentals without calling the model", async () => {
    const response = await llmRoutePost(
      jsonRequest("http://localhost/api/llm", { type: "lyrics", idea: "ambient", instrumental: true })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ lyrics: "" });
    expect(callLLMMock).not.toHaveBeenCalled();
  });

  it("LyricIQ keeps core craft and avoid-words but NOT the aggressive generation rewrite checks", async () => {
    const response = await lyricIqRoutePost(
      jsonRequest("http://localhost/api/lyric-studio/lyric-iq", {
        blockType: "verse",
        blockLabel: "Verse 1",
        lyrics: "Een sterke bestaande regel\nEn nog een regel",
        language: "Dutch",
      })
    );

    expect(response.status).toBe(200);
    expect(callLLMMock).toHaveBeenCalledTimes(1);
    const [, systemPrompt] = callLLMMock.mock.calls[0];
    expect(systemPrompt).toContain(LYRICS_CORE_CRAFT_RULES);
    expect(systemPrompt).toContain(buildAvoidWordsInstruction());
    expect(systemPrompt).toContain("If a line is already strong: keep it.");
    expect(systemPrompt).not.toContain("Before returning, silently revise any line that could sit unchanged");
  });
});
