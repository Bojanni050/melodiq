"use client";

import { formatPrice, pickRecommendedModels, truncateDescription, LLMModel, SamplingSupport } from "@/lib/settings-utils";

const MODALITY_LABELS: Record<string, string> = {
  image: "Vision",
  video: "Video",
  audio: "Audio",
  file: "Files",
};

// Only worth calling out modalities beyond plain text (every LLM handles
// text), and only for providers whose catalog reports this (see LLMModel.capabilities).
function modalityBadges(model: LLMModel): string[] {
  const modalities = new Set([
    ...(model.capabilities?.inputModalities || []),
    ...(model.capabilities?.outputModalities || []),
  ]);
  modalities.delete("text");
  return [...modalities].map((m) => MODALITY_LABELS[m] || m);
}

// Sampling support: the Creativity (temperature) and Context (top_p) sliders in
// Lyric Studio only do something on a model that accepts them. Reasoning models
// ignore both without saying so, so the choice is labelled where it's made.
// Undefined = the provider's catalog doesn't report it; no badge then.
export function samplingBadge(model: LLMModel): { label: string; title: string; warn: boolean } | null {
  const sampling = model.capabilities?.sampling;
  if (!sampling) return null;
  const measured = model.capabilities?.samplingSource === "measured";
  const base = samplingLabel(sampling);
  if (!base) return null;
  if (!measured) return base;
  return {
    label: `${base.label} (measured)`,
    title: `Measured from a rejected request — ${base.title}`,
    warn: base.warn,
  };
}

function samplingLabel(sampling: SamplingSupport): { label: string; title: string; warn: boolean } {
  const { temperature, topP } = sampling;
  if (temperature && topP) {
    return {
      label: "Temp + Top-P",
      title: "Accepts temperature and top_p — the Creativity and Context sliders apply.",
      warn: false,
    };
  }
  if (!temperature && !topP) {
    return {
      label: "Fixed sampling",
      title:
        "Ignores temperature and top_p, as reasoning models do — the Creativity and Context sliders have no effect on this model.",
      warn: true,
    };
  }
  return temperature
    ? {
        label: "Temp only",
        title: "Accepts temperature but not top_p — the Creativity slider works, the Context slider doesn't.",
        warn: true,
      }
    : {
        label: "Top-P only",
        title: "Accepts top_p but not temperature — the Context slider works, the Creativity slider doesn't.",
        warn: true,
      };
}

function ModelRow({
  model,
  isSelected,
  onSelect,
  onReadMore,
}: {
  model: LLMModel;
  isSelected: boolean;
  onSelect: (model: LLMModel) => void;
  onReadMore?: (model: LLMModel) => void;
}) {
  const description = truncateDescription(model.description, 2);
  const badges = modalityBadges(model);
  const sampling = samplingBadge(model);
  return (
    <div className={`px-3 py-2 border-b border-line last:border-b-0 ${isSelected ? "bg-accent/10" : "hover:bg-white/5"}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-sm text-ink truncate">{model.name}</p>
            {badges.map((badge) => (
              <span
                key={badge}
                className="shrink-0 rounded-full border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent"
              >
                {badge}
              </span>
            ))}
            {sampling && (
              <span
                title={sampling.title}
                className={`shrink-0 cursor-help rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                  sampling.warn
                    ? "border-amber-400/40 bg-amber-400/10 text-amber-300"
                    : "border-line bg-white/5 text-ink-dim"
                }`}
              >
                {sampling.warn ? "⚠ " : ""}
                {sampling.label}
              </span>
            )}
          </div>
          <p className="text-[11px] text-ink-dim font-mono truncate">{model.id}</p>
          <p className="text-[11px] text-ink-dim mt-0.5">
            In: {formatPrice(model.pricing.prompt)} · Out: {formatPrice(model.pricing.completion)}
          </p>
          {description.text && (
            <p className="text-[11px] text-ink-dim mt-0.5 leading-snug">{description.text}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onReadMore && (
            <button
              type="button"
              onClick={() => onReadMore(model)}
              className="text-sm text-accent hover:text-accent"
            >
              Read more
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelect(model)}
            className={`text-sm px-2 py-1 rounded ${isSelected ? "bg-accent text-ink" : "bg-white/10 text-ink-muted hover:bg-white/20"}`}
          >
            {isSelected ? "Selected" : "Select"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ModelSelector({
  label,
  selected,
  options,
  searchQuery,
  onSearchQueryChange,
  onSelect,
  onReadMore,
  showRecommended = true,
}: {
  label: string;
  selected: LLMModel | null;
  options: LLMModel[];
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSelect: (model: LLMModel) => void;
  onReadMore?: (model: LLMModel) => void;
  // Off for pickers that are already a narrowed/curated subset (e.g. Advanced
  // DNA's audio-only list) — a "recommended" split doesn't add anything there.
  showRecommended?: boolean;
}) {
  // Recommending only makes sense on the full unfiltered browse view — once
  // the user is searching, just show matches, not a "top 5" mixed in.
  const recommended = showRecommended && !searchQuery ? pickRecommendedModels(options) : [];
  const recommendedIds = new Set(recommended.map((m) => m.id));

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-ink-dim mb-1">{label}</label>
      <input
        type="text"
        placeholder="Search models..."
        value={searchQuery}
        className="w-full px-3 py-2 bg-white/5 border border-line rounded text-sm placeholder-white/30 focus:outline-none focus:border-accent"
        onChange={(event) => onSearchQueryChange(event.target.value)}
      />
      <div className="max-h-64 overflow-y-auto border border-line  bg-surface">
        {options.length === 0 ? (
          <p className="px-3 py-2 text-sm text-ink-dim">No models found</p>
        ) : (
          <>
            {recommended.length > 0 && (
              <>
                <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-dim bg-white/[0.03]">
                  Recommended
                </p>
                {recommended.map((model) => (
                  <ModelRow key={model.id} model={model} isSelected={selected?.id === model.id} onSelect={onSelect} onReadMore={onReadMore} />
                ))}
                <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-dim bg-white/[0.03] border-y border-line">
                  All models (A–Z)
                </p>
              </>
            )}
            {options
              .filter((model) => !recommendedIds.has(model.id) || recommended.length === 0)
              .map((model) => (
                <ModelRow key={model.id} model={model} isSelected={selected?.id === model.id} onSelect={onSelect} onReadMore={onReadMore} />
              ))}
          </>
        )}
      </div>
    </div>
  );
}
