import { db } from "@/db";
import { settings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import type { LLMModel } from "@/lib/settings-utils";
import {
  MEASURED_SAMPLING_SETTING_KEY,
  mergeMeasuredSampling,
  measuredSamplingKey,
  parseMeasuredSampling,
  serializeMeasuredSampling,
  withRejectedFields,
  type MeasuredSamplingMap,
  type SamplingField,
} from "@/lib/sampling-capabilities";

export async function readMeasuredSampling(): Promise<MeasuredSamplingMap> {
  return parseMeasuredSampling(await getSetting(MEASURED_SAMPLING_SETTING_KEY));
}

/**
 * Applies measured verdicts to a freshly fetched catalog. Failing here must not
 * break the model list, so any error just returns the catalog untouched.
 */
export async function withMeasuredSampling(models: LLMModel[], provider: string): Promise<LLMModel[]> {
  if (models.length === 0) return models;
  try {
    return mergeMeasuredSampling(models, provider, await readMeasuredSampling());
  } catch (error) {
    console.warn("[sampling-capabilities] could not apply measured support:", error);
    return models;
  }
}

/**
 * Remembers that `provider` rejected these fields for `model`. Runs after the
 * retry already succeeded, so it stays off the request's critical path; a write
 * failure only costs us the label.
 */
export async function recordRejectedSampling(
  provider: string,
  model: string,
  fields: SamplingField[]
): Promise<void> {
  if (fields.length === 0) return;
  try {
    const current = await readMeasuredSampling();
    const key = measuredSamplingKey(provider, model);
    const existingEntry = current[key];
    if (fields.every((field) => existingEntry?.[field] === false)) return; // already known

    const next = { ...current, [key]: withRejectedFields(existingEntry, fields) };
    const value = serializeMeasuredSampling(next);

    const existing = await db
      .select({ id: settings.id })
      .from(settings)
      .where(eq(settings.key, MEASURED_SAMPLING_SETTING_KEY))
      .limit(1);

    if (existing.length > 0) {
      await db.update(settings).set({ value }).where(eq(settings.key, MEASURED_SAMPLING_SETTING_KEY));
    } else {
      await db.insert(settings).values({ key: MEASURED_SAMPLING_SETTING_KEY, value });
    }
    invalidateSettingsCache();
  } catch (error) {
    console.warn("[sampling-capabilities] could not record rejected sampling:", error);
  }
}
