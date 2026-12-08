import { describe, expect, it } from "vitest";
import { parseUploadItemOverrides } from "@/app/api/tracks/upload-helpers";

describe("parseUploadItemOverrides — Melody Genie", () => {
  it("keeps the Melody Genie fields of an upload item", () => {
    const [item] = parseUploadItemOverrides(JSON.stringify([
      {
        sourceProvider: "melodygenie",
        melodyGenieArtistInfluence: "Billie Eilish",
        melodyGenieAdditions: "spanish guitar, orchestral strings",
        melodyGenieStyleInfluence: 100,
        melodyGenieDnaInfluence: true,
      },
    ]));

    expect(item.sourceProvider).toBe("melodygenie");
    expect(item.melodyGenieArtistInfluence).toBe("Billie Eilish");
    expect(item.melodyGenieAdditions).toBe("spanish guitar, orchestral strings");
    expect(item.melodyGenieStyleInfluence).toBe(100);
    expect(item.melodyGenieDnaInfluence).toBe(true);
  });

  it("clamps the style influence to 1..100 and rounds it", () => {
    const [low, high, rounded] = parseUploadItemOverrides(JSON.stringify([
      { melodyGenieStyleInfluence: 0 },
      { melodyGenieStyleInfluence: 250 },
      { melodyGenieStyleInfluence: 42.6 },
    ]));

    expect(low.melodyGenieStyleInfluence).toBe(1);
    expect(high.melodyGenieStyleInfluence).toBe(100);
    expect(rounded.melodyGenieStyleInfluence).toBe(43);
  });

  it("blanks empty text and rejects wrong types instead of guessing", () => {
    const [item] = parseUploadItemOverrides(JSON.stringify([
      {
        melodyGenieArtistInfluence: "   ",
        melodyGenieAdditions: null,
        melodyGenieStyleInfluence: "80",
        melodyGenieDnaInfluence: "yes",
      },
    ]));

    expect(item.melodyGenieArtistInfluence).toBeNull();
    expect(item.melodyGenieAdditions).toBeNull();
    expect(item.melodyGenieStyleInfluence).toBeNull();
    expect(item.melodyGenieDnaInfluence).toBeNull();
  });

  it("returns nulls for items from a client that predates the fields", () => {
    const [item] = parseUploadItemOverrides(JSON.stringify([
      { sourceProvider: "suno", sourceModel: "v5", sunoStyleInfluence: 60 },
    ]));

    expect(item.melodyGenieArtistInfluence).toBeNull();
    expect(item.melodyGenieAdditions).toBeNull();
    expect(item.melodyGenieStyleInfluence).toBeNull();
    expect(item.melodyGenieDnaInfluence).toBeNull();
  });
});

describe("parseUploadItemOverrides — Mozart AI", () => {
  it("keeps the Mozart provenance of an upload item", () => {
    const [item] = parseUploadItemOverrides(JSON.stringify([
      {
        sourceProvider: "mozart",
        sourceModel: "hans-2",
        mozartPromptStrength: 75,
        mozartLyricsStrength: 100,
        mozartCreativeVariation: 25,
        mozartVocalGender: "female",
      },
    ]));

    expect(item.sourceProvider).toBe("mozart");
    expect(item.sourceModel).toBe("hans-2");
    expect(item.mozartPromptStrength).toBe(75);
    expect(item.mozartLyricsStrength).toBe(100);
    expect(item.mozartCreativeVariation).toBe(25);
    expect(item.mozartVocalGender).toBe("female");
  });

  it("clamps the strengths to 0..100 and rounds them", () => {
    const [low, high, rounded] = parseUploadItemOverrides(JSON.stringify([
      { mozartPromptStrength: -20 },
      { mozartLyricsStrength: 480 },
      { mozartCreativeVariation: 62.4 },
    ]));

    expect(low.mozartPromptStrength).toBe(0);
    expect(high.mozartLyricsStrength).toBe(100);
    expect(rounded.mozartCreativeVariation).toBe(62);
  });

  it("rejects an unknown vocal gender and wrong types instead of guessing", () => {
    const [item] = parseUploadItemOverrides(JSON.stringify([
      {
        mozartVocalGender: "robot",
        mozartPromptStrength: "80",
        mozartLyricsStrength: null,
      },
    ]));

    expect(item.mozartVocalGender).toBeNull();
    expect(item.mozartPromptStrength).toBeNull();
    expect(item.mozartLyricsStrength).toBeNull();
  });

  it("accepts the auto option and is case-insensitive for gender", () => {
    const [auto, upper] = parseUploadItemOverrides(JSON.stringify([
      { mozartVocalGender: "auto" },
      { mozartVocalGender: "Male" },
    ]));

    expect(auto.mozartVocalGender).toBe("auto");
    expect(upper.mozartVocalGender).toBe("male");
  });

  it("returns nulls for Mozart fields on items that predate them", () => {
    const [item] = parseUploadItemOverrides(JSON.stringify([
      { sourceProvider: "suno", sourceModel: "v5" },
    ]));

    expect(item.mozartPromptStrength).toBeNull();
    expect(item.mozartLyricsStrength).toBeNull();
    expect(item.mozartCreativeVariation).toBeNull();
    expect(item.mozartVocalGender).toBeNull();
  });
});
