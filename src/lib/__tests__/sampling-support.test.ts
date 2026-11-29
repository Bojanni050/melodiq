import { describe, expect, it } from "vitest";

import { samplingSupport } from "../settings-utils";

describe("samplingSupport", () => {
  it("reports both parameters when the catalog lists them", () => {
    expect(samplingSupport(["max_tokens", "temperature", "top_p", "tools"])).toEqual({
      temperature: true,
      topP: true,
    });
  });

  it("reports a reasoning model that accepts neither", () => {
    expect(samplingSupport(["max_tokens", "include_reasoning", "tools"])).toEqual({
      temperature: false,
      topP: false,
    });
  });

  it("keeps the two fields independent for partial support", () => {
    expect(samplingSupport(["temperature"])).toEqual({ temperature: true, topP: false });
    expect(samplingSupport(["top_p"])).toEqual({ temperature: false, topP: true });
  });

  it("returns undefined when the provider doesn't report the list", () => {
    expect(samplingSupport(undefined)).toBeUndefined();
    expect(samplingSupport(null)).toBeUndefined();
    expect(samplingSupport("temperature,top_p")).toBeUndefined();
  });
});
