import { describe, expect, it } from "vitest";

import { canCloneVoiceFromTrack, type VoiceCloneCandidate } from "@/lib/voice-clone-capability";

describe("canCloneVoiceFromTrack", () => {
  const done: VoiceCloneCandidate = {
    status: "done",
    instrumental: false,
    s3Key: "tracks/1/audio.mp3",
  };

  it("offers cloning for any finished vocal track that has audio on S3", () => {
    // The provider is deliberately not part of the decision: Mureka and uploads
    // are cloned through the same windowed upload as an APIMart track.
    const tracks: Array<VoiceCloneCandidate & { provider: string }> = [
      { ...done, provider: "mureka" },
      { ...done, provider: "upload" },
      { ...done, provider: "musicgpt" },
    ];
    for (const track of tracks) {
      expect(canCloneVoiceFromTrack(track)).toBe(true);
    }
  });

  it("accepts any of the stored audio variants", () => {
    const base = { status: "done", instrumental: false };
    expect(canCloneVoiceFromTrack({ ...base, s3KeyHd: "tracks/1/audio_hd.wav" })).toBe(true);
    expect(canCloneVoiceFromTrack({ ...base, s3KeyMp3: "tracks/1/audio.mp3" })).toBe(true);
    expect(canCloneVoiceFromTrack({ ...base, s3KeyOgg: "tracks/1/audio.ogg" })).toBe(true);
  });

  it("refuses a track that is still generating", () => {
    expect(canCloneVoiceFromTrack({ ...done, status: "generating" })).toBe(false);
    expect(canCloneVoiceFromTrack({ ...done, status: "failed" })).toBe(false);
  });

  it("refuses an instrumental: there is no voice to extract", () => {
    expect(canCloneVoiceFromTrack({ ...done, instrumental: true })).toBe(false);
  });

  it("refuses a track with no audio in our own storage", () => {
    expect(
      canCloneVoiceFromTrack({ status: "done", instrumental: false })
    ).toBe(false);
  });
});
