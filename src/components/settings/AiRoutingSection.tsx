"use client";

import type { ReactNode } from "react";
import OpenRouterModelDropdown from "@/components/settings/OpenRouterModelDropdown";
import type { LLMModel } from "@/lib/settings-utils";
import type { TclEditorBehavior } from "@/lib/tcl/editor-behavior";

const TCL_EDITOR_BEHAVIOR_OPTIONS: Array<{ value: TclEditorBehavior; label: string }> = [
  { value: "always", label: "Always open" },
  { value: "ask", label: "Always ask" },
  { value: "never", label: "Never" },
];

// The OpenRouterModelDropdown fetches its option list from OpenRouter's own
// /models endpoint, so it only ever makes sense — and only ever writes the
// right setting key — when that purpose's provider is actually "openrouter".
// Eden AI, DeepInfra and Hopscotch get the same picker backed by their own
// catalogs (EDENAI_*_MODEL / DEEPINFRA_*_MODEL / HOPSCOTCH_*_MODEL keys);
// OpenAI has no picker in this app and falls back to a plain text field bound
// to its OPENAI_*_MODEL setting — rather than silently showing/editing
// OpenRouter models for a purpose that isn't routed to OpenRouter.
function ModelField({
  label,
  provider,
  openAiKey,
  values,
  onFieldChange,
  openRouterDropdown,
  edenAiDropdown,
  deepInfraDropdown,
  hopscotchDropdown,
}: {
  label: string;
  provider: string;
  openAiKey: string;
  values: Record<string, string>;
  onFieldChange: (key: string, value: string) => void;
  openRouterDropdown: ReactNode;
  edenAiDropdown: ReactNode;
  deepInfraDropdown: ReactNode;
  hopscotchDropdown: ReactNode;
}) {
  if (provider === "openai") {
    return (
      <div>
        <label className="block text-sm font-medium text-ink-dim mb-1">{label} (OpenAI)</label>
        <input
          type="text"
          value={values[openAiKey] || ""}
          onChange={(e) => onFieldChange(openAiKey, e.target.value)}
          placeholder="gpt-4o"
          className="input-field font-mono text-sm"
        />
      </div>
    );
  }

  if (provider === "edenai") {
    return <>{edenAiDropdown}</>;
  }

  if (provider === "deepinfra") {
    return <>{deepInfraDropdown}</>;
  }

  if (provider === "hopscotch") {
    return <>{hopscotchDropdown}</>;
  }

  return <>{openRouterDropdown}</>;
}

export default function AiRoutingSection({
  values,
  onFieldChange,
  allModels,
  filteredModels,
  edenAiModels,
  filteredEdenAiModels,
  deepInfraModels,
  filteredDeepInfraModels,
  hopscotchModels,
  filteredHopscotchModels,
  filteredModelsForAdvancedDna,
  filteredEdenAiModelsForAdvancedDna,
  filteredDeepInfraModelsForAdvancedDna,
  filteredHopscotchModelsForAdvancedDna,
  modelSearchQuery,
  selectedPromptModel,
  selectedLyricsModel,
  selectedImageModel,
  selectedTrackDnaModel,
  showPromptDropdown,
  showLyricsDropdown,
  showImageDropdown,
  showTrackDnaDropdown,
  onSearchQueryChange,
  onPromptModelSelect,
  onLyricsModelSelect,
  onImageModelSelect,
  onTrackDnaModelSelect,
  onTogglePromptDropdown,
  onToggleLyricsDropdown,
  onToggleImageDropdown,
  onToggleTrackDnaDropdown,
  selectedAdvancedDnaModel,
  showAdvancedDnaDropdown,
  onAdvancedDnaModelSelect,
  onToggleAdvancedDnaDropdown,
  selectedLyricIqModel,
  showLyricIqDropdown,
  onLyricIqModelSelect,
  onToggleLyricIqDropdown,
  selectedTimecodedModel,
  showTimecodedDropdown,
  onTimecodedModelSelect,
  onToggleTimecodedDropdown,
  isAdmin,
  onReadMore,
  saveCount = 0,
  saving = false,
  saveError = null,
  savedFlash = false,
  onSave,
  tclEditorBehavior,
  onTclEditorBehaviorChange,
  onGetModels,
  testingModels,
  onGetEdenAiModels,
  testingEdenAiModels,
  onGetDeepInfraModels,
  testingDeepInfraModels,
  onGetHopscotchModels,
  testingHopscotchModels,
}: {
  values: Record<string, string>;
  onFieldChange: (key: string, value: string) => void;
  allModels: LLMModel[];
  filteredModels: LLMModel[];
  edenAiModels: LLMModel[];
  filteredEdenAiModels: LLMModel[];
  deepInfraModels: LLMModel[];
  filteredDeepInfraModels: LLMModel[];
  hopscotchModels: LLMModel[];
  filteredHopscotchModels: LLMModel[];
  filteredModelsForAdvancedDna: LLMModel[];
  filteredEdenAiModelsForAdvancedDna: LLMModel[];
  filteredDeepInfraModelsForAdvancedDna: LLMModel[];
  filteredHopscotchModelsForAdvancedDna: LLMModel[];
  modelSearchQuery: string;
  selectedPromptModel: LLMModel | null;
  selectedLyricsModel: LLMModel | null;
  selectedImageModel: LLMModel | null;
  selectedTrackDnaModel: LLMModel | null;
  showPromptDropdown: boolean;
  showLyricsDropdown: boolean;
  showImageDropdown: boolean;
  showTrackDnaDropdown: boolean;
  selectedAdvancedDnaModel: LLMModel | null;
  showAdvancedDnaDropdown: boolean;
  selectedLyricIqModel: LLMModel | null;
  showLyricIqDropdown: boolean;
  selectedTimecodedModel?: LLMModel | null;
  showTimecodedDropdown?: boolean;
  onSearchQueryChange: (query: string) => void;
  onPromptModelSelect: (model: LLMModel) => void;
  onLyricsModelSelect: (model: LLMModel) => void;
  onImageModelSelect: (model: LLMModel) => void;
  onTrackDnaModelSelect: (model: LLMModel) => void;
  onTogglePromptDropdown: () => void;
  onToggleLyricsDropdown: () => void;
  onToggleImageDropdown: () => void;
  onToggleTrackDnaDropdown: () => void;
  onAdvancedDnaModelSelect: (model: LLMModel) => void;
  onToggleAdvancedDnaDropdown: () => void;
  onLyricIqModelSelect: (model: LLMModel) => void;
  onToggleLyricIqDropdown: () => void;
  onTimecodedModelSelect?: (model: LLMModel) => void;
  onToggleTimecodedDropdown?: () => void;
  isAdmin?: boolean;
  onReadMore: (model: LLMModel) => void;
  /** Unsaved AI-routing changes (providers, models, API keys). */
  saveCount?: number;
  saving?: boolean;
  saveError?: string | null;
  savedFlash?: boolean;
  onSave?: () => void;
  tclEditorBehavior: TclEditorBehavior;
  onTclEditorBehaviorChange: (value: TclEditorBehavior) => void;
  onGetModels?: () => void;
  testingModels?: boolean;
  onGetEdenAiModels?: () => void;
  testingEdenAiModels?: boolean;
  onGetDeepInfraModels?: () => void;
  testingDeepInfraModels?: boolean;
  onGetHopscotchModels?: () => void;
  testingHopscotchModels?: boolean;
}) {
  // Which providers are actually routed to by the purposes above — the
  // header shows a Retrieve Models button only for those (Eden AI's catalog
  // is auto-loaded on page load; its button is the retry/manual path).
  const ROUTING_KEYS = [
    "PROMPT_LLM_PROVIDER",
    "IMAGE_LLM_PROVIDER",
    "LYRICS_LLM_PROVIDER",
    "TRACKDNA_LLM_PROVIDER",
    "ADVANCED_LLM_PROVIDER",
    "LYRICIQ_LLM_PROVIDER",
  ];
  const routedProviders = new Set(ROUTING_KEYS.map((k) => values[k] || "openrouter"));
  return (
    <div className="space-y-4">
      <section className="section-card">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Routing</h2>
            <p className="text-sm text-ink-dim">Choose which provider handles prompt generation and lyric generation.</p>
          </div>
          {onSave && (
            <div className="flex items-center gap-2">
              {saveError ? (
                <span className="text-xs text-red-400">{saveError}</span>
              ) : saveCount === 0 && savedFlash ? (
                <span className="text-xs text-emerald-400">Saved</span>
              ) : null}
              <button
                type="button"
                onClick={onSave}
                disabled={saving || saveCount === 0}
                className="btn-primary text-sm px-3 py-1.5 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save changes"}
              </button>
            </div>
          )}
        </div>
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-ink-dim mb-1">Prompt provider</label>
            <select
              value={values.PROMPT_LLM_PROVIDER || "openrouter"}
              onChange={(e) => onFieldChange("PROMPT_LLM_PROVIDER", e.target.value)}
              className="select-field font-mono text-sm"
            >
              <option value="openrouter">OpenRouter</option>
              <option value="openai">OpenAI</option>
              <option value="edenai">Eden AI</option>
              <option value="deepinfra">DeepInfra</option>
              <option value="hopscotch">Hopscotch</option>
            </select>
            <p className="text-xs text-ink-dim mt-1">Used by Generate Style / prompt optimization.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-dim mb-1">Image prompt provider</label>
            <select
              value={values.IMAGE_LLM_PROVIDER || "openrouter"}
              onChange={(e) => onFieldChange("IMAGE_LLM_PROVIDER", e.target.value)}
              className="select-field font-mono text-sm"
            >
              <option value="openrouter">OpenRouter</option>
              <option value="openai">OpenAI</option>
              <option value="edenai">Eden AI</option>
              <option value="deepinfra">DeepInfra</option>
              <option value="hopscotch">Hopscotch</option>
            </select>
            <p className="text-xs text-ink-dim mt-1">Used to write the visual scene description for auto-generated cover art.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-dim mb-1">Lyrics provider</label>
            <select
              value={values.LYRICS_LLM_PROVIDER || "openrouter"}
              onChange={(e) => onFieldChange("LYRICS_LLM_PROVIDER", e.target.value)}
              className="select-field font-mono text-sm"
            >
              <option value="openrouter">OpenRouter</option>
              <option value="openai">OpenAI</option>
              <option value="edenai">Eden AI</option>
              <option value="deepinfra">DeepInfra</option>
              <option value="hopscotch">Hopscotch</option>
            </select>
            <p className="text-xs text-ink-dim mt-1">Used by Generate Lyrics and Lyric Studio block generation.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-dim mb-1">Track DNA provider</label>
            <select
              value={values.TRACKDNA_LLM_PROVIDER || "openrouter"}
              onChange={(e) => onFieldChange("TRACKDNA_LLM_PROVIDER", e.target.value)}
              className="select-field font-mono text-sm"
            >
              <option value="openrouter">OpenRouter</option>
              <option value="openai">OpenAI</option>
              <option value="edenai">Eden AI</option>
              <option value="deepinfra">DeepInfra</option>
              <option value="hopscotch">Hopscotch</option>
            </select>
            <p className="text-xs text-ink-dim mt-1">
              Used by the automatic Track DNA analysis (atmosphere tags and lyrics quality score) that runs once
              per finished track, and by Transcribe Lyrics from Audio — that call sends the track audio to this
              provider/model, so it needs an audio-input-capable model. Kept separate from Lyrics since it needs
              reliable JSON output rather than creative writing.
            </p>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-dim mb-1">Advanced DNA provider</label>
            <select
              value={values.ADVANCED_LLM_PROVIDER || "openrouter"}
              onChange={(e) => onFieldChange("ADVANCED_LLM_PROVIDER", e.target.value)}
              className="select-field font-mono text-sm"
            >
              <option value="openrouter">OpenRouter</option>
              <option value="openai">OpenAI</option>
              <option value="edenai">Eden AI</option>
              <option value="deepinfra">DeepInfra</option>
              <option value="hopscotch">Hopscotch (audio: 3.1 Flash Lite)</option>
            </select>
            <p className="text-xs text-ink-dim mt-1">
              Used by Advanced Track DNA, which listens to the actual audio (alongside the lyrics and style
              prompt) to produce a lyrics analysis, a composition/mix critique, and tips — needs an
              audio-input-capable model.
            </p>
            {values.ADVANCED_LLM_PROVIDER === "hopscotch" && (
              <p className="mt-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-xs leading-relaxed text-amber-300">
                Hopscotch only forwards audio to <span className="font-mono">vertex-ai/gemini-3.1-flash-lite</span>{" "}
                (a Gemini model whose published prices cover audio). Every other model is refused with HTTP 400 —
                including ones whose catalog entry says audio-capable, because the platform can&apos;t bill audio
                for them yet. DeepInfra&apos;s <span className="font-mono">google/gemini-3.5-flash</span> is the
                stronger alternative.
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-dim mb-1">LyricIQ provider</label>
            <select
              value={values.LYRICIQ_LLM_PROVIDER || "openrouter"}
              onChange={(e) => onFieldChange("LYRICIQ_LLM_PROVIDER", e.target.value)}
              className="select-field font-mono text-sm"
            >
              <option value="openrouter">OpenRouter</option>
              <option value="openai">OpenAI</option>
              <option value="edenai">Eden AI</option>
              <option value="deepinfra">DeepInfra</option>
              <option value="hopscotch">Hopscotch</option>
            </select>
            <p className="text-xs text-ink-dim mt-1">
              Used by the LyricIQ™ songwriting assistant that polishes an existing block in the Lyric Studio.
            </p>
          </div>
          <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <label className="block text-sm font-medium text-ink-dim">After generating Time-Coded Lyrics</label>
              <p className="text-xs text-ink-dim mt-1 max-w-md">
                &ldquo;Generate Time-Coded Lyrics&rdquo; from a track&apos;s menu always generates in place first
                (a progress indicator shows on the track while it runs). Always open: you&apos;re taken
                straight into the Timecoded Lyrics Editor when it&apos;s done. Always ask: a popup asks
                whether you want to open the editor. Never: it just shows up on the track card.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="After generating Time-Coded Lyrics"
              className="flex shrink-0 rounded-full border border-line bg-white/5 p-1"
            >
              {TCL_EDITOR_BEHAVIOR_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={tclEditorBehavior === opt.value}
                  onClick={() => onTclEditorBehaviorChange(opt.value)}
                  className={`h-8 rounded-full px-3 text-xs font-medium transition-colors ${
                    tclEditorBehavior === opt.value
                      ? "bg-accent text-ink"
                      : "text-ink/55 hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="section-card">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Models</h2>
            <p className="text-sm text-ink-dim">
              Model used per purpose. Shows the model picker for the provider that purpose is routed to above
              (OpenRouter / Eden AI / DeepInfra / Hopscotch), or a plain model field for OpenAI. Use Retrieve Models to
              (re)load the picker options.
            </p>
          </div>
          {(onGetModels && routedProviders.has("openrouter")) || (onGetEdenAiModels && routedProviders.has("edenai")) || (onGetDeepInfraModels && routedProviders.has("deepinfra")) || (onGetHopscotchModels && routedProviders.has("hopscotch")) ? (
            <div className="shrink-0 flex items-center gap-2">
              {onGetModels && routedProviders.has("openrouter") && (
                <button
                  type="button"
                  onClick={onGetModels}
                  disabled={testingModels}
                  className="inline-flex items-center gap-1.5  border border-line bg-white/5 px-3 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {testingModels ? (
                    <>
                      <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                      </svg>
                      Retrieving…
                    </>
                  ) : (
                    <>
                      <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="23 4 23 10 17 10" />
                        <polyline points="1 20 1 14 7 14" />
                        <path d="M3.51 9a9 9 0 0114.13-3.36L23 10M1 14l5.36 5.36A9 9 0 0020.49 15" />
                      </svg>
                      Retrieve OpenRouter Models
                    </>
                  )}
                </button>
              )}
              {onGetEdenAiModels && routedProviders.has("edenai") && (
                <button
                  type="button"
                  onClick={onGetEdenAiModels}
                  disabled={testingEdenAiModels}
                  className="inline-flex items-center gap-1.5  border border-line bg-white/5 px-3 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {testingEdenAiModels ? (
                    <>
                      <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                      </svg>
                      Retrieving…
                    </>
                  ) : (
                    <>
                      <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="23 4 23 10 17 10" />
                        <polyline points="1 20 1 14 7 14" />
                        <path d="M3.51 9a9 9 0 0114.13-3.36L23 10M1 14l5.36 5.36A9 9 0 0020.49 15" />
                      </svg>
                      Retrieve Eden AI Models
                    </>
                  )}
                </button>
              )}
              {onGetDeepInfraModels && routedProviders.has("deepinfra") && (
                <button
                  type="button"
                  onClick={onGetDeepInfraModels}
                  disabled={testingDeepInfraModels}
                  className="inline-flex items-center gap-1.5  border border-line bg-white/5 px-3 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {testingDeepInfraModels ? (
                    <>
                      <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                      </svg>
                      Retrieving…
                    </>
                  ) : (
                    <>
                      <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="23 4 23 10 17 10" />
                        <polyline points="1 20 1 14 7 14" />
                        <path d="M3.51 9a9 9 0 0114.13-3.36L23 10M1 14l5.36 5.36A9 9 0 0020.49 15" />
                      </svg>
                      Retrieve DeepInfra Models
                    </>
                  )}
                </button>
              )}
              {onGetHopscotchModels && routedProviders.has("hopscotch") && (
                <button
                  type="button"
                  onClick={onGetHopscotchModels}
                  disabled={testingHopscotchModels}
                  className="inline-flex items-center gap-1.5  border border-line bg-white/5 px-3 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {testingHopscotchModels ? (
                    <>
                      <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                      </svg>
                      Retrieving…
                    </>
                  ) : (
                    <>
                      <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="23 4 23 10 17 10" />
                        <polyline points="1 20 1 14 7 14" />
                        <path d="M3.51 9a9 9 0 0114.13-3.36L23 10M1 14l5.36 5.36A9 9 0 0020.49 15" />
                      </svg>
                      Retrieve Hopscotch Models
                    </>
                  )}
                </button>
              )}
            </div>
          ) : null}
        </div>
        <div className="space-y-3">
          <ModelField
            label="Prompt Model"
            provider={values.PROMPT_LLM_PROVIDER || "openrouter"}
            openAiKey="OPENAI_PROMPT_MODEL"
            values={values}
            onFieldChange={onFieldChange}
            openRouterDropdown={
              <OpenRouterModelDropdown
                label="Prompt Model"
                selected={selectedPromptModel}
                open={showPromptDropdown}
                options={filteredModels}
                allModelsLoaded={allModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onTogglePromptDropdown}
                onSelect={onPromptModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            edenAiDropdown={
              <OpenRouterModelDropdown
                label="Prompt Model (Eden AI)"
                selected={selectedPromptModel}
                open={showPromptDropdown}
                options={filteredEdenAiModels}
                allModelsLoaded={edenAiModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onTogglePromptDropdown}
                onSelect={onPromptModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            deepInfraDropdown={
              <OpenRouterModelDropdown
                label="Prompt Model (DeepInfra)"
                selected={selectedPromptModel}
                open={showPromptDropdown}
                options={filteredDeepInfraModels}
                allModelsLoaded={deepInfraModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onTogglePromptDropdown}
                onSelect={onPromptModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            hopscotchDropdown={
              <OpenRouterModelDropdown
                label="Prompt Model (Hopscotch)"
                selected={selectedPromptModel}
                open={showPromptDropdown}
                options={filteredHopscotchModels}
                allModelsLoaded={hopscotchModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onTogglePromptDropdown}
                onSelect={onPromptModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
          />
          <ModelField
            label="Lyrics Model"
            provider={values.LYRICS_LLM_PROVIDER || "openrouter"}
            openAiKey="OPENAI_LYRICS_MODEL"
            values={values}
            onFieldChange={onFieldChange}
            openRouterDropdown={
              <OpenRouterModelDropdown
                label="Lyrics Model"
                selected={selectedLyricsModel}
                open={showLyricsDropdown}
                options={filteredModels}
                allModelsLoaded={allModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleLyricsDropdown}
                onSelect={onLyricsModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            edenAiDropdown={
              <OpenRouterModelDropdown
                label="Lyrics Model (Eden AI)"
                selected={selectedLyricsModel}
                open={showLyricsDropdown}
                options={filteredEdenAiModels}
                allModelsLoaded={edenAiModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleLyricsDropdown}
                onSelect={onLyricsModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            deepInfraDropdown={
              <OpenRouterModelDropdown
                label="Lyrics Model (DeepInfra)"
                selected={selectedLyricsModel}
                open={showLyricsDropdown}
                options={filteredDeepInfraModels}
                allModelsLoaded={deepInfraModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleLyricsDropdown}
                onSelect={onLyricsModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            hopscotchDropdown={
              <OpenRouterModelDropdown
                label="Lyrics Model (Hopscotch)"
                selected={selectedLyricsModel}
                open={showLyricsDropdown}
                options={filteredHopscotchModels}
                allModelsLoaded={hopscotchModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleLyricsDropdown}
                onSelect={onLyricsModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
          />
          <ModelField
            label="Image Prompt Model"
            provider={values.IMAGE_LLM_PROVIDER || "openrouter"}
            openAiKey="OPENAI_IMAGE_MODEL"
            values={values}
            onFieldChange={onFieldChange}
            openRouterDropdown={
              <OpenRouterModelDropdown
                label="Image Prompt Model"
                selected={selectedImageModel}
                open={showImageDropdown}
                options={filteredModels}
                allModelsLoaded={allModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleImageDropdown}
                onSelect={onImageModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            edenAiDropdown={
              <OpenRouterModelDropdown
                label="Image Prompt Model (Eden AI)"
                selected={selectedImageModel}
                open={showImageDropdown}
                options={filteredEdenAiModels}
                allModelsLoaded={edenAiModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleImageDropdown}
                onSelect={onImageModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            deepInfraDropdown={
              <OpenRouterModelDropdown
                label="Image Prompt Model (DeepInfra)"
                selected={selectedImageModel}
                open={showImageDropdown}
                options={filteredDeepInfraModels}
                allModelsLoaded={deepInfraModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleImageDropdown}
                onSelect={onImageModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            hopscotchDropdown={
              <OpenRouterModelDropdown
                label="Image Prompt Model (Hopscotch)"
                selected={selectedImageModel}
                open={showImageDropdown}
                options={filteredHopscotchModels}
                allModelsLoaded={hopscotchModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleImageDropdown}
                onSelect={onImageModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
          />
          <ModelField
            label="Track DNA Model"
            provider={values.TRACKDNA_LLM_PROVIDER || "openrouter"}
            openAiKey="OPENAI_TRACKDNA_MODEL"
            values={values}
            onFieldChange={onFieldChange}
            openRouterDropdown={
              <OpenRouterModelDropdown
                label="Track DNA Model"
                selected={selectedTrackDnaModel}
                open={showTrackDnaDropdown}
                options={filteredModels}
                allModelsLoaded={allModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleTrackDnaDropdown}
                onSelect={onTrackDnaModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            edenAiDropdown={
              <OpenRouterModelDropdown
                label="Track DNA Model (Eden AI)"
                selected={selectedTrackDnaModel}
                open={showTrackDnaDropdown}
                options={filteredEdenAiModels}
                allModelsLoaded={edenAiModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleTrackDnaDropdown}
                onSelect={onTrackDnaModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            deepInfraDropdown={
              <OpenRouterModelDropdown
                label="Track DNA Model (DeepInfra)"
                selected={selectedTrackDnaModel}
                open={showTrackDnaDropdown}
                options={filteredDeepInfraModels}
                allModelsLoaded={deepInfraModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleTrackDnaDropdown}
                onSelect={onTrackDnaModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            hopscotchDropdown={
              <OpenRouterModelDropdown
                label="Track DNA Model (Hopscotch)"
                selected={selectedTrackDnaModel}
                open={showTrackDnaDropdown}
                options={filteredHopscotchModels}
                allModelsLoaded={hopscotchModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleTrackDnaDropdown}
                onSelect={onTrackDnaModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
          />
          <div>
            <ModelField
              label="Advanced DNA Model"
              provider={values.ADVANCED_LLM_PROVIDER || "openrouter"}
              openAiKey="OPENAI_ADVANCED_DNA_MODEL"
              values={values}
              onFieldChange={onFieldChange}
              openRouterDropdown={
                <OpenRouterModelDropdown
                  label="Advanced DNA Model"
                  selected={selectedAdvancedDnaModel}
                  open={showAdvancedDnaDropdown}
                  options={filteredModelsForAdvancedDna}
                  allModelsLoaded={allModels.length > 0}
                  searchQuery={modelSearchQuery}
                  onToggle={onToggleAdvancedDnaDropdown}
                  onSelect={onAdvancedDnaModelSelect}
                  onSearchQueryChange={onSearchQueryChange}
                  onReadMore={onReadMore}
                  showRecommended={false}
                />
              }
              edenAiDropdown={
                <OpenRouterModelDropdown
                  label="Advanced DNA Model (Eden AI)"
                  selected={selectedAdvancedDnaModel}
                  open={showAdvancedDnaDropdown}
                  options={filteredEdenAiModelsForAdvancedDna}
                  allModelsLoaded={edenAiModels.length > 0}
                  searchQuery={modelSearchQuery}
                  onToggle={onToggleAdvancedDnaDropdown}
                  onSelect={onAdvancedDnaModelSelect}
                  onSearchQueryChange={onSearchQueryChange}
                  onReadMore={onReadMore}
                  showRecommended={false}
                />
              }
              deepInfraDropdown={
                <OpenRouterModelDropdown
                  label="Advanced DNA Model (DeepInfra)"
                  selected={selectedAdvancedDnaModel}
                  open={showAdvancedDnaDropdown}
                  options={filteredDeepInfraModelsForAdvancedDna}
                  allModelsLoaded={deepInfraModels.length > 0}
                  searchQuery={modelSearchQuery}
                  onToggle={onToggleAdvancedDnaDropdown}
                  onSelect={onAdvancedDnaModelSelect}
                  onSearchQueryChange={onSearchQueryChange}
                  onReadMore={onReadMore}
                  showRecommended={false}
                />
              }
              hopscotchDropdown={
                <OpenRouterModelDropdown
                  label="Advanced DNA Model (Hopscotch)"
                  selected={selectedAdvancedDnaModel}
                  open={showAdvancedDnaDropdown}
                  options={filteredHopscotchModelsForAdvancedDna}
                  allModelsLoaded={hopscotchModels.length > 0}
                  searchQuery={modelSearchQuery}
                  onToggle={onToggleAdvancedDnaDropdown}
                  onSelect={onAdvancedDnaModelSelect}
                  onSearchQueryChange={onSearchQueryChange}
                  onReadMore={onReadMore}
                  showRecommended={false}
                />
              }
            />
            <p className="text-xs text-ink-dim mt-1">Only models that can process audio input are listed, for future composition analysis from the actual track.</p>
          </div>
          <ModelField
            label="LyricIQ Model"
            provider={values.LYRICIQ_LLM_PROVIDER || "openrouter"}
            openAiKey="OPENAI_LYRICIQ_MODEL"
            values={values}
            onFieldChange={onFieldChange}
            openRouterDropdown={
              <OpenRouterModelDropdown
                label="LyricIQ Model"
                selected={selectedLyricIqModel}
                open={showLyricIqDropdown}
                options={filteredModels}
                allModelsLoaded={allModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleLyricIqDropdown}
                onSelect={onLyricIqModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            edenAiDropdown={
              <OpenRouterModelDropdown
                label="LyricIQ Model (Eden AI)"
                selected={selectedLyricIqModel}
                open={showLyricIqDropdown}
                options={filteredEdenAiModels}
                allModelsLoaded={edenAiModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleLyricIqDropdown}
                onSelect={onLyricIqModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            deepInfraDropdown={
              <OpenRouterModelDropdown
                label="LyricIQ Model (DeepInfra)"
                selected={selectedLyricIqModel}
                open={showLyricIqDropdown}
                options={filteredDeepInfraModels}
                allModelsLoaded={deepInfraModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleLyricIqDropdown}
                onSelect={onLyricIqModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
            hopscotchDropdown={
              <OpenRouterModelDropdown
                label="LyricIQ Model (Hopscotch)"
                selected={selectedLyricIqModel}
                open={showLyricIqDropdown}
                options={filteredHopscotchModels}
                allModelsLoaded={hopscotchModels.length > 0}
                searchQuery={modelSearchQuery}
                onToggle={onToggleLyricIqDropdown}
                onSelect={onLyricIqModelSelect}
                onSearchQueryChange={onSearchQueryChange}
                onReadMore={onReadMore}
              />
            }
          />
          {isAdmin && onTimecodedModelSelect && onToggleTimecodedDropdown && (
            <div>
              <ModelField
                label="Timecoded Editor Model"
                provider={values.LYRICS_LLM_PROVIDER || "openrouter"}
                openAiKey="OPENAI_TIMECODED_MODEL"
                values={values}
                onFieldChange={onFieldChange}
                openRouterDropdown={
                  <OpenRouterModelDropdown
                    label="Timecoded Editor Model"
                    selected={selectedTimecodedModel ?? null}
                    open={!!showTimecodedDropdown}
                    options={filteredModels}
                    allModelsLoaded={allModels.length > 0}
                    searchQuery={modelSearchQuery}
                    onToggle={onToggleTimecodedDropdown}
                    onSelect={onTimecodedModelSelect}
                    onSearchQueryChange={onSearchQueryChange}
                    onReadMore={onReadMore}
                  />
                }
                edenAiDropdown={
                  <OpenRouterModelDropdown
                    label="Timecoded Editor Model (Eden AI)"
                    selected={selectedTimecodedModel ?? null}
                    open={!!showTimecodedDropdown}
                    options={filteredEdenAiModels}
                    allModelsLoaded={edenAiModels.length > 0}
                    searchQuery={modelSearchQuery}
                    onToggle={onToggleTimecodedDropdown}
                    onSelect={onTimecodedModelSelect}
                    onSearchQueryChange={onSearchQueryChange}
                    onReadMore={onReadMore}
                  />
                }
                deepInfraDropdown={
                  <OpenRouterModelDropdown
                    label="Timecoded Editor Model (DeepInfra)"
                    selected={selectedTimecodedModel ?? null}
                    open={!!showTimecodedDropdown}
                    options={filteredDeepInfraModels}
                    allModelsLoaded={deepInfraModels.length > 0}
                    searchQuery={modelSearchQuery}
                    onToggle={onToggleTimecodedDropdown}
                    onSelect={onTimecodedModelSelect}
                    onSearchQueryChange={onSearchQueryChange}
                    onReadMore={onReadMore}
                  />
                }
                hopscotchDropdown={
                  <OpenRouterModelDropdown
                    label="Timecoded Editor Model (Hopscotch)"
                    selected={selectedTimecodedModel ?? null}
                    open={!!showTimecodedDropdown}
                    options={filteredHopscotchModels}
                    allModelsLoaded={hopscotchModels.length > 0}
                    searchQuery={modelSearchQuery}
                    onToggle={onToggleTimecodedDropdown}
                    onSelect={onTimecodedModelSelect}
                    onSearchQueryChange={onSearchQueryChange}
                    onReadMore={onReadMore}
                  />
                }
              />
              <p className="text-xs text-ink-dim mt-1">Follows the Lyrics provider above (no separate Timecoded provider) — that's what the AI editor actually uses.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
