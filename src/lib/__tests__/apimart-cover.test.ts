import { describe, expect, it } from "vitest";
import { buildApimartCoverBody, buildApimartUploadCoverBody, isApimartCoverVersion } from "@/lib/providers/apimart-cover";

describe("buildApimartCoverBody", () => {
  it("always references the source task and defaults to the documented version", () => {
    const body = buildApimartCoverBody({ taskId: "task_source", tags: "jazz, slow" });
    expect(body).toMatchObject({
      model: "suno",
      task_id: "task_source",
      audio_index: 1,
      version: "v6.1",
      tags: "jazz, slow",
    });
  });

  it("never sends custom — the backend infers it from tags", () => {
    const body = buildApimartCoverBody({ taskId: "task_source", tags: "jazz" });
    expect(body).not.toHaveProperty("custom");
    expect(body).not.toHaveProperty("gpt_description");
  });

  it("keeps the source words as prompt and drops blank ones", () => {
    expect(
      buildApimartCoverBody({ taskId: "task_source", tags: "jazz", lyrics: "  hello world  " })
    ).toHaveProperty("prompt", "hello world");
    expect(
      buildApimartCoverBody({ taskId: "task_source", tags: "jazz", lyrics: "   " })
    ).not.toHaveProperty("prompt");
  });

  it("omits empty optional strings instead of sending blanks", () => {
    const body = buildApimartCoverBody({
      taskId: "task_source",
      tags: "jazz",
      title: "  ",
      negativeTags: "",
      personaId: "   ",
    });
    expect(body).not.toHaveProperty("title");
    expect(body).not.toHaveProperty("negative_tags");
    expect(body).not.toHaveProperty("persona_id");
  });

  it("carries the second take's index and the chosen voice", () => {
    const body = buildApimartCoverBody({
      taskId: "task_source",
      audioIndex: 2,
      version: "v6-wild",
      tags: "metal",
      personaId: "persona_1",
      vocalGender: "Female",
    });
    expect(body).toMatchObject({
      audio_index: 2,
      version: "v6-wild",
      persona_id: "persona_1",
      vocal_gender: "Female",
    });
  });

  it("clamps the weights into the documented 0.00–1.00 range", () => {
    const body = buildApimartCoverBody({
      taskId: "task_source",
      tags: "jazz",
      styleWeight: 1.7,
      weirdness: -0.2,
      audioWeight: 0.456,
    });
    expect(body).toMatchObject({ style_weight: 1, weirdness: 0, audio_weight: 0.46 });
  });

  it("sends a DNA model instead of the version", () => {
    const body = buildApimartCoverBody({
      taskId: "task_source",
      tags: "jazz",
      customModelId: " model_42 ",
    });
    expect(body).toHaveProperty("custom_model_id", "model_42");
    // APIMart rejects custom_model_id next to version and persona_id.
    expect(body).not.toHaveProperty("version");
    expect(body).not.toHaveProperty("persona_id");
  });

  it("drops the version and persona even when the caller sends them with a model", () => {
    const body = buildApimartCoverBody({
      taskId: "task_source",
      tags: "jazz",
      version: "v6-wild",
      personaId: "persona_1",
      customModelId: "model_42",
    });
    expect(body).toHaveProperty("custom_model_id", "model_42");
    expect(body).not.toHaveProperty("version");
    expect(body).not.toHaveProperty("persona_id");
  });

  it("ignores a blank model id", () => {
    const body = buildApimartCoverBody({ taskId: "task_source", tags: "jazz", customModelId: "  " });
    expect(body).not.toHaveProperty("custom_model_id");

    expect(body).toHaveProperty("version", "v6.1");
  });
});

describe("isApimartCoverVersion", () => {
  it("accepts the public v6 family versions only", () => {
    expect(isApimartCoverVersion("v6.1")).toBe(true);
    expect(isApimartCoverVersion("v6.1-wild")).toBe(true);
    expect(isApimartCoverVersion("v6")).toBe(true);
    expect(isApimartCoverVersion("v6-wild")).toBe(true);
    expect(isApimartCoverVersion("v6-mini")).toBe(true);
    expect(isApimartCoverVersion("v4")).toBe(false);
    expect(isApimartCoverVersion(undefined)).toBe(false);
  });
});

describe("buildApimartUploadCoverBody", () => {
  it("names the source by audio_url and defaults to the documented version", () => {
    const body = buildApimartUploadCoverBody({
      audioUrl: "https://s3.example.com/cover/source.mp3?sig=1",
      tags: "jazz, slow",
    });
    expect(body).toMatchObject({
      model: "suno",
      audio_url: "https://s3.example.com/cover/source.mp3?sig=1",
      version: "v6.1",
      tags: "jazz, slow",
    });
    // The task-id endpoints are a different route.
    expect(body).not.toHaveProperty("task_id");
    expect(body).not.toHaveProperty("audio_index");
  });

  it("goes instrumental when there are no lyrics", () => {
    const body = buildApimartUploadCoverBody({
      audioUrl: "https://s3.example.com/cover/source.mp3",
      tags: "jazz",
    });
    expect(body).toHaveProperty("instrumental", true);
    expect(body).not.toHaveProperty("prompt");
  });

  it("stays vocal when lyrics are given, even for an instrumental source", () => {
    const body = buildApimartUploadCoverBody({
      audioUrl: "https://s3.example.com/cover/source.mp3",
      tags: "jazz",
      instrumental: true,
      lyrics: " new words over an old recording ",
    });
    expect(body).toHaveProperty("prompt", "new words over an old recording");
    expect(body).not.toHaveProperty("instrumental");
  });

  it("carries title, voice and weights like the task-id builder", () => {
    const body = buildApimartUploadCoverBody({
      audioUrl: "https://s3.example.com/cover/source.mp3",
      tags: "jazz",
      title: " Old Recording (cover) ",
      personaId: "persona_1",
      vocalGender: "Female",
      styleWeight: 1.7,
      audioWeight: 0.456,
    });
    expect(body).toMatchObject({
      title: "Old Recording (cover)",
      persona_id: "persona_1",
      vocal_gender: "Female",
      style_weight: 1,
      audio_weight: 0.46,
    });
  });

  it("sends a DNA model instead of the version, like the task-id builder", () => {
    const body = buildApimartUploadCoverBody({
      audioUrl: "https://s3.example.com/cover/source.mp3",
      tags: "jazz",
      version: "v6-wild",
      personaId: "persona_1",
      customModelId: "model_42",
    });
    expect(body).toHaveProperty("custom_model_id", "model_42");
    expect(body).not.toHaveProperty("version");
    expect(body).not.toHaveProperty("persona_id");
  });

  it("forwards negative tags and drops blank ones", () => {
    const body = buildApimartUploadCoverBody({
      audioUrl: "https://s3.example.com/cover/source.mp3",
      tags: "jazz",
      negativeTags: "  heavy drums  ",
    });
    expect(body).toHaveProperty("negative_tags", "heavy drums");
    expect(
      buildApimartUploadCoverBody({ audioUrl: "https://x.mp3", tags: "jazz", negativeTags: "   " })
    ).not.toHaveProperty("negative_tags");
  });
});
