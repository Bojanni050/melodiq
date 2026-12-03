import { describe, expect, it } from "vitest";
import {
  VOICE_CLIP_MAX_SECONDS,
  firstSungLineStart,
  voiceClipWindow,
} from "@/lib/voice-clip";

function tcl(lines: Array<{ start: number; text: string }>): string {
  return JSON.stringify({
    version: 1,
    lines: lines.map((line) => ({
      start: line.start,
      end: line.start + 2,
      text: line.text,
      words: [],
    })),
  });
}

describe("firstSungLineStart", () => {
  it("returns the first timed line with a small lead-in", () => {
    const document = tcl([
      { start: 12, text: "eerste regel" },
      { start: 18, text: "tweede regel" },
    ]);
    expect(firstSungLineStart(document)).toBe(11.75);
  });

  it("skips empty lines so an instrumental marker does not become the start", () => {
    const document = tcl([
      { start: 4, text: "   " },
      { start: 8, text: "[Instrumental]" },
      { start: 20, text: "echte regel" },
    ]);
    expect(firstSungLineStart(document)).toBe(19.75);
  });

  it("never goes below zero", () => {
    const document = tcl([{ start: 0.1, text: "gelijk in" }]);
    expect(firstSungLineStart(document)).toBe(0);
  });

  it("returns null without usable TCL", () => {
    expect(firstSungLineStart(null)).toBeNull();
    expect(firstSungLineStart("")).toBeNull();
    expect(firstSungLineStart("not json")).toBeNull();
    expect(firstSungLineStart(JSON.stringify({ version: 1, lines: [] }))).toBeNull();
  });
});

describe("voiceClipWindow", () => {
  it("keeps a short track intact from the vocal start", () => {
    const window = voiceClipWindow(null, 60);
    expect(window).toEqual({ start: 0, end: 60, length: 60 });
  });

  it("cuts a long track to the maximum length", () => {
    const window = voiceClipWindow(null, 245);
    expect(window.length).toBe(VOICE_CLIP_MAX_SECONDS);
    expect(window.start).toBe(0);
    expect(window.end).toBe(VOICE_CLIP_MAX_SECONDS);
  });

  it("starts at the vocals when they start late in the track", () => {
    const window = voiceClipWindow(30, 300);
    expect(window.start).toBe(30);
    expect(window.end).toBe(150);
  });

  it("slides back so a full clip still fits inside the track", () => {
    const window = voiceClipWindow(250, 300);
    expect(window.start).toBe(180);
    expect(window.end).toBe(300);
    expect(window.length).toBe(120);
  });

  it("takes the whole track when the duration is unknown", () => {
    const window = voiceClipWindow(30, null);
    expect(window.start).toBe(30);
    expect(window.end).toBe(150);
  });
});
