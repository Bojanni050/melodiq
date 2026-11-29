import { describe, expect, it } from "vitest";
import { lyricIqErrorMessage } from "@/lib/lyric-iq-error";

describe("lyricIqErrorMessage", () => {
  it("keeps the provider's own explanation", () => {
    expect(
      lyricIqErrorMessage(new Error("DeepInfra request failed (HTTP 401): Invalid API key")),
    ).toBe("LyricIQ: DeepInfra request failed (HTTP 401): Invalid API key");
  });

  it("points at the AI routing settings when no key is configured", () => {
    expect(
      lyricIqErrorMessage(
        new Error("No deepinfra LLM provider configured. Check the selected provider and API key in Settings."),
      ),
    ).toBe(
      "LyricIQ: No deepinfra LLM provider configured. Check the selected provider and API key in Settings." +
        " (Settings → AI Routing → LyricIQ provider)",
    );
  });

  it("does not double the LyricIQ prefix", () => {
    expect(lyricIqErrorMessage(new Error("LyricIQ: timed out"))).toBe("LyricIQ: timed out");
  });

  it("falls back when the error has no message", () => {
    expect(lyricIqErrorMessage(new Error("  "))).toBe("LyricIQ: the AI provider returned no response.");
    expect(lyricIqErrorMessage(undefined)).toBe("LyricIQ: the AI provider returned no response.");
  });
});
