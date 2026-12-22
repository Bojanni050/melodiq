import { beforeEach, describe, expect, it, vi } from "vitest";

// transcribeLyricsFromAudio() reads the track, resolves its audio, calls the
// Track DNA audio model, and writes the result back. Each dependency is mocked
// so the test pins the prompt/output contract and the overwrite behaviour.

const {
  selectMock,
  updateMock,
  resolveAudioMock,
  callLLMWithAudioMock,
  trackState,
} = vi.hoisted(() => {
  const state: { track: Record<string, unknown> | null; updates: Record<string, unknown>[] } = {
    track: null,
    updates: [],
  };
  const select = vi.fn(() => ({
    from: () => ({
      where: () => ({
        limit: () => Promise.resolve(state.track ? [state.track] : []),
      }),
    }),
  }));
  const update = vi.fn(() => ({
    set: (values: Record<string, unknown>) => ({
      where: () => {
        state.updates.push(values);
        return Promise.resolve();
      },
    }),
  }));
  return {
    selectMock: select,
    updateMock: update,
    resolveAudioMock: vi.fn(),
    callLLMWithAudioMock: vi.fn(),
    trackState: state,
  };
});

vi.mock("@/db", () => ({ db: { select: selectMock, update: updateMock } }));
vi.mock("@/lib/dna-audio-source", () => ({
  resolveDnaAudioSource: resolveAudioMock,
  LLM_AUDIO_MAX_BYTES: 5 * 1024 * 1024,
}));
vi.mock("@/lib/providers/llm", () => ({ callLLMWithAudio: callLLMWithAudioMock }));
vi.mock("@/lib/file-logger", () => ({ logToFile: () => {} }));

import { parseTranscriptionResponse, transcribeLyricsFromAudio } from "../lyrics-transcription";

describe("parseTranscriptionResponse", () => {
  it("reads the lyrics field from strict JSON", () => {
    expect(parseTranscriptionResponse('{"lyrics": "[Verse]\\nHello there"}')).toBe("[Verse]\nHello there");
  });

  it("unwraps a fenced JSON block", () => {
    expect(parseTranscriptionResponse('```json\n{"lyrics": "Line one"}\n```')).toBe("Line one");
  });

  it("accepts plain-text lyrics when the model ignores the JSON instruction", () => {
    expect(parseTranscriptionResponse("  Line one\nLine two  ")).toBe("Line one\nLine two");
  });

  it("returns an empty string for an empty lyrics value", () => {
    expect(parseTranscriptionResponse('{"lyrics": "   "}')).toBe("");
  });
});

describe("transcribeLyricsFromAudio", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    trackState.updates = [];
    trackState.track = {
      id: "track-1",
      status: "done",
      instrumental: false,
      title: "Test Song",
      lyrics: "old lyrics",
      s3Key: "tracks/track-1/audio.mp3",
    };
    resolveAudioMock.mockResolvedValue({
      audioBuffer: Buffer.from("audio"),
      format: "mp3",
      s3Key: "tracks/track-1/audio.mp3",
    });
    callLLMWithAudioMock.mockResolvedValue('{"lyrics": "New transcribed lyrics"}');
  });

  it("uses the Track DNA purpose and saves the transcript, clearing old timings", async () => {
    const lyrics = await transcribeLyricsFromAudio("track-1");

    expect(lyrics).toBe("New transcribed lyrics");
    expect(resolveAudioMock).toHaveBeenCalledTimes(1);
    expect(callLLMWithAudioMock).toHaveBeenCalledTimes(1);
    expect(callLLMWithAudioMock.mock.calls[0][0]).toBe("trackdna");
    expect(trackState.updates).toEqual([{ lyrics: "New transcribed lyrics", lyricsTimestamps: null }]);
  });

  it("refuses tracks that are not finished", async () => {
    trackState.track = { ...trackState.track!, status: "generating" };
    await expect(transcribeLyricsFromAudio("track-1")).rejects.toThrow("Track isn't ready yet");
    expect(callLLMWithAudioMock).not.toHaveBeenCalled();
  });

  it("refuses instrumental tracks", async () => {
    trackState.track = { ...trackState.track!, instrumental: true };
    await expect(transcribeLyricsFromAudio("track-1")).rejects.toThrow("instrumental");
    expect(callLLMWithAudioMock).not.toHaveBeenCalled();
  });

  it("throws when the model finds no vocals, without overwriting the lyrics", async () => {
    callLLMWithAudioMock.mockResolvedValue('{"lyrics": ""}');
    await expect(transcribeLyricsFromAudio("track-1")).rejects.toThrow("No vocals");
    expect(trackState.updates).toEqual([]);
  });

  it("surfaces provider audio errors", async () => {
    callLLMWithAudioMock.mockRejectedValue(
      new Error("deepinfra (google/gemini-3.5-flash) rejected the audio input")
    );
    await expect(transcribeLyricsFromAudio("track-1")).rejects.toThrow("rejected the audio input");
    expect(trackState.updates).toEqual([]);
  });
});
