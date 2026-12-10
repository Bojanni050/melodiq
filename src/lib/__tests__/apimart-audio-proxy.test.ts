import { afterEach, describe, expect, it } from "vitest";
import { apimartAudioRequest } from "@/lib/apimart-audio-proxy";

const original = process.env.APIMART_AUDIO_PROXY;

afterEach(() => {
  if (original === undefined) delete process.env.APIMART_AUDIO_PROXY;
  else process.env.APIMART_AUDIO_PROXY = original;
});

describe("apimartAudioRequest", () => {
  it("downloads the CDN url directly when no proxy is configured", () => {
    delete process.env.APIMART_AUDIO_PROXY;
    expect(apimartAudioRequest("https://getapib.org/audio/a.wav")).toEqual({
      url: "https://getapib.org/audio/a.wav",
      headers: {},
    });
  });

  it("sends the original url to the proxy as x-target-url", () => {
    process.env.APIMART_AUDIO_PROXY = "http://100.65.0.15:8099";
    expect(apimartAudioRequest("https://getapib.org/audio/a.wav")).toEqual({
      url: "http://100.65.0.15:8099/",
      headers: { "x-target-url": "https://getapib.org/audio/a.wav" },
    });
  });

  it("trims the env value and never doubles the trailing slash", () => {
    process.env.APIMART_AUDIO_PROXY = "  http://100.65.0.15:8099/  ";
    expect(apimartAudioRequest("https://getapib.org/a.wav").url).toBe("http://100.65.0.15:8099/");
  });
});
