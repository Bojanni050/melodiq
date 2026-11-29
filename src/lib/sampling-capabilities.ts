import type { LLMModel, SamplingSupport } from "@/lib/settings-utils";

/**
 * Some providers (Hopscotch, Eden AI, DeepInfra) don't publish whether a model
 * accepts `temperature`/`top_p`. The only trustworthy source is the API itself:
 * when a request is rejected for a sampling field, `postChatCompletion` drops it
 * and we remember the verdict here, keyed per provider + model. The pickers then
 * show it as measured instead of leaving the user to find out the hard way.
 */
export const MEASURED_SAMPLING_SETTING_KEY = "MEASURED_SAMPLING_SUPPORT";

export type SamplingField = keyof SamplingSupport;

/** false = the provider rejected this field for that model. */
export type MeasuredSamplingEntry = Partial<Record<SamplingField, boolean>>;
export type MeasuredSamplingMap = Record<string, MeasuredSamplingEntry>;

export function measuredSamplingKey(provider: string, model: string): string {
  return `${provider}:${model}`;
}

/** Reads the stored map. Anything malformed is ignored rather than trusted. */
export function parseMeasuredSampling(raw: string | null | undefined): MeasuredSamplingMap {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};

  const map: MeasuredSamplingMap = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const source = value as Record<string, unknown>;
    const entry: MeasuredSamplingEntry = {};
    if (typeof source.temperature === "boolean") entry.temperature = source.temperature;
    if (typeof source.topP === "boolean") entry.topP = source.topP;
    if (Object.keys(entry).length > 0) map[key] = entry;
  }
  return map;
}

export function serializeMeasuredSampling(map: MeasuredSamplingMap): string {
  const sorted: MeasuredSamplingMap = {};
  for (const key of Object.keys(map).sort()) sorted[key] = map[key];
  return JSON.stringify(sorted);
}

/** Adds the just-rejected fields to an entry, keeping what was already known. */
export function withRejectedFields(
  entry: MeasuredSamplingEntry | undefined,
  fields: SamplingField[]
): MeasuredSamplingEntry {
  const next: MeasuredSamplingEntry = { ...entry };
  for (const field of fields) next[field] = false;
  return next;
}

/**
 * Overlays measured verdicts on a catalog list. A measured rejection wins over
 * the catalog (the API is the ground truth); the other field keeps whatever the
 * catalog said, and defaults to supported when nothing is known.
 */
export function mergeMeasuredSampling(
  models: LLMModel[],
  provider: string,
  map: MeasuredSamplingMap
): LLMModel[] {
  return models.map((model) => {
    const entry = map[measuredSamplingKey(provider, model.id)];
    if (!entry) return model;
    const reported = model.capabilities?.sampling;
    return {
      ...model,
      capabilities: {
        inputModalities: model.capabilities?.inputModalities ?? [],
        outputModalities: model.capabilities?.outputModalities ?? [],
        sampling: {
          temperature: entry.temperature ?? reported?.temperature ?? true,
          topP: entry.topP ?? reported?.topP ?? true,
        },
        samplingSource: "measured",
      },
    };
  });
}
