import { describe, expect, it } from "vitest";
import { canCoverTrack } from "@/lib/cover-capability";

describe("canCoverTrack", () => {
  it("allows a finished APIMart track with its generation task", () => {
    expect(
      canCoverTrack({ status: "done", provider: "apimart", jobId: "task_abc123" })
    ).toBe(true);
  });

  it("allows the second take, whose jobId carries the :1 suffix", () => {
    expect(
      canCoverTrack({ status: "done", provider: "apimart", jobId: "task_abc123:1" })
    ).toBe(true);
  });

  it("allows other providers when the audio lives in our S3", () => {
    for (const provider of ["poyo", "mureka", "upload", "musicgpt"]) {
      expect(
        canCoverTrack({ status: "done", provider, jobId: "task_abc123", s3Key: "tracks/x/audio.mp3" })
      ).toBe(true);
    }
  });

  it("allows any of the four audio keys to satisfy the storage requirement", () => {
    for (const key of ["s3Key", "s3KeyHd", "s3KeyMp3", "s3KeyOgg"] as const) {
      expect(canCoverTrack({ status: "done", provider: "upload", [key]: "tracks/x/audio.mp3" })).toBe(true);
    }
  });

  it("refuses any provider without audio in our S3", () => {
    expect(
      canCoverTrack({ status: "done", provider: "upload", s3Key: null })
    ).toBe(false);
  });

  it("refuses an APIMart track with no task id and no audio in storage", () => {
    expect(canCoverTrack({ status: "done", provider: "apimart", jobId: null })).toBe(false);
    expect(canCoverTrack({ status: "done", provider: "apimart" })).toBe(false);
    expect(canCoverTrack({ status: "done", provider: "apimart", jobId: "req_123" })).toBe(false);
  });

  it("only offers instrumental APIMart tracks when the audio is in our S3", () => {
    expect(
      canCoverTrack({ status: "done", provider: "apimart", jobId: "task_abc123", instrumental: true })
    ).toBe(false);
    expect(
      canCoverTrack({
        status: "done",
        provider: "apimart",
        jobId: "task_abc123",
        instrumental: true,
        s3Key: "tracks/x/audio.mp3",
      })
    ).toBe(true);
  });

  it("refuses tracks that are not finished yet", () => {
    for (const status of ["pending", "generating", "failed"]) {
      expect(canCoverTrack({ status, provider: "apimart", jobId: "task_abc123" })).toBe(false);
    }
  });
});
