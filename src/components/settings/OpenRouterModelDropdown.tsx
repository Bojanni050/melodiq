"use client";

import ModelSelector, { samplingBadge } from "@/components/settings/ModelSelector";
import type { LLMModel } from "@/lib/settings-utils";

// Persistent note under the trigger: once a model is picked, the dropdown is
// closed and the badge that explains the sliders is out of sight.
function SamplingHint({ model }: { model: LLMModel | null }) {
  const sampling = model ? samplingBadge(model) : null;
  if (!sampling || sampling.label === "Temp + Top-P") return null;
  return (
    <p className={`mt-1 text-[11px] leading-snug ${sampling.warn ? "text-amber-300/80" : "text-ink-dim"}`}>
      {sampling.warn ? "⚠ " : ""}
      {sampling.title}
    </p>
  );
}

export default function OpenRouterModelDropdown({
  label,
  selected,
  open,
  options,
  allModelsLoaded,
  searchQuery,
  onToggle,
  onSelect,
  onSearchQueryChange,
  onReadMore,
  showRecommended,
}: {
  label: string;
  selected: LLMModel | null;
  open: boolean;
  options: LLMModel[];
  allModelsLoaded: boolean;
  searchQuery: string;
  onToggle: () => void;
  onSelect: (model: LLMModel) => void;
  onSearchQueryChange: (value: string) => void;
  onReadMore: (model: LLMModel) => void;
  showRecommended?: boolean;
}) {
  return (
    <div className="relative">
      <label className="block text-sm font-medium text-ink-dim mb-1">{label}</label>
      {allModelsLoaded ? (
        <button
          type="button"
          onClick={onToggle}
          className="w-full input-field font-mono text-sm text-left flex items-center justify-between"
        >
          <span className="truncate">{selected ? selected.name : "Select a model..."}</span>
          <svg
            className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      ) : (
        <div className="input-field font-mono text-sm text-ink-muted">
          {selected ? selected.name : "Retrieve models to select"}
        </div>
      )}

      {open && options.length > 0 && (
        <div className="absolute z-50 mt-1 w-full  border border-line bg-surface p-2 shadow-xl">
          <ModelSelector
            label={`${label} options`}
            selected={selected}
            options={options}
            searchQuery={searchQuery}
            onSearchQueryChange={onSearchQueryChange}
            onSelect={onSelect}
            onReadMore={onReadMore}
            showRecommended={showRecommended}
          />
        </div>
      )}
      <SamplingHint model={selected} />
    </div>
  );
}
