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

  it("refuses other providers even when they have audio", () => {
    for (const provider of ["poyo", "mureka", "upload", "musicgpt"]) {
      expect(canCoverTrack({ status: "done", provider, jobId: "task_abc123" })).toBe(false);
    }
  });

  it("refuses an APIMart track whose task id is missing or foreign", () => {
    expect(canCoverTrack({ status: "done", provider: "apimart", jobId: null })).toBe(false);
    expect(canCoverTrack({ status: "done", provider: "apimart" })).toBe(false);
    expect(canCoverTrack({ status: "done", provider: "apimart", jobId: "req_123" })).toBe(false);
  });

  it("refuses instrumental sources", () => {
    expect(
      canCoverTrack({ status: "done", provider: "apimart", jobId: "task_abc123", instrumental: true })
    ).toBe(false);
  });

  it("refuses tracks that are not finished yet", () => {
    for (const status of ["pending", "generating", "failed"]) {
      expect(canCoverTrack({ status, provider: "apimart", jobId: "task_abc123" })).toBe(false);
    }
  });
});
