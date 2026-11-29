import { describe, expect, it } from "vitest";
import type { LLMModel } from "../settings-utils";
import {
  mergeMeasuredSampling,
  measuredSamplingKey,
  parseMeasuredSampling,
  serializeMeasuredSampling,
  withRejectedFields,
} from "../sampling-capabilities";

function model(id: string, sampling?: { temperature: boolean; topP: boolean }): LLMModel {
  return {
    id,
    name: id,
    description: "",
    pricing: { prompt: 0, completion: 0 },
    context_length: 1024,
    architecture: { modality: "text->text", tokenizer: "", instruct_type: "" },
    capabilities: {
      inputModalities: ["text"],
      outputModalities: ["text"],
      ...(sampling ? { sampling } : {}),
    },
  };
}

describe("parseMeasuredSampling", () => {
  it("returns an empty map for missing or malformed input", () => {
    expect(parseMeasuredSampling("")).toEqual({});
    expect(parseMeasuredSampling("not json")).toEqual({});
    expect(parseMeasuredSampling("[1,2]")).toEqual({});
    expect(parseMeasuredSampling('{"hopscotch:openai/o3":"no"}')).toEqual({});
  });

  it("keeps only the boolean field verdicts it understands", () => {
    const raw = '{"hopscotch:openai/o3":{"temperature":false,"topP":"maybe","other":true}}';
    expect(parseMeasuredSampling(raw)).toEqual({
      "hopscotch:openai/o3": { temperature: false },
    });
  });
});

describe("serializeMeasuredSampling", () => {
  it("writes stable JSON so repeated drops don't churn the setting", () => {
    const map = {
      "zedinfra:b": { topP: false },
      "hopscotch:a": { temperature: false },
    };
    expect(serializeMeasuredSampling(map)).toBe(
      '{"hopscotch:a":{"temperature":false},"zedinfra:b":{"topP":false}}'
    );
  });
});

describe("withRejectedFields", () => {
  it("adds a rejection without forgetting an earlier one", () => {
    expect(withRejectedFields({ temperature: false }, ["topP"])).toEqual({
      temperature: false,
      topP: false,
    });
  });
});

describe("mergeMeasuredSampling", () => {
  it("leaves models without a measurement untouched", () => {
    const models = [model("openai/o3")];
    expect(mergeMeasuredSampling(models, "hopscotch", {})).toEqual(models);
  });

  it("marks a measured rejection and keeps the untouched field supported", () => {
    const [merged] = mergeMeasuredSampling([model("openai/o3")], "hopscotch", {
      [measuredSamplingKey("hopscotch", "openai/o3")]: { temperature: false },
    });
    expect(merged.capabilities?.sampling).toEqual({ temperature: false, topP: true });
    expect(merged.capabilities?.samplingSource).toBe("measured");
  });

  it("lets a measured rejection win over a catalog that claimed support", () => {
    const [merged] = mergeMeasuredSampling([model("openai/o3", { temperature: true, topP: true })], "openrouter", {
      [measuredSamplingKey("openrouter", "openai/o3")]: { topP: false },
    });
    expect(merged.capabilities?.sampling).toEqual({ temperature: true, topP: false });
  });

  it("keeps catalog verdicts for the field that wasn't measured", () => {
    const [merged] = mergeMeasuredSampling([model("m", { temperature: false, topP: true })], "deepinfra", {
      [measuredSamplingKey("deepinfra", "m")]: { temperature: false },
    });
    expect(merged.capabilities?.sampling).toEqual({ temperature: false, topP: true });
    expect(merged.capabilities?.samplingSource).toBe("measured");
  });

  it("does not apply a measurement recorded for a different provider", () => {
    const models = [model("openai/o3")];
    const merged = mergeMeasuredSampling(models, "hopscotch", {
      [measuredSamplingKey("openrouter", "openai/o3")]: { temperature: false },
    });
    expect(merged[0].capabilities?.sampling).toBeUndefined();
  });
});
