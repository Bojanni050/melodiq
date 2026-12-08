"use client";

import { useState, useEffect } from "react";
import Sidebar from "@/components/Sidebar";
import AiRoutingSection from "@/components/settings/AiRoutingSection";
import ApiLoggingCard from "@/components/settings/ApiLoggingCard";
import LlmLoggingCard from "@/components/settings/LlmLoggingCard";
import CoverArtSection from "@/components/settings/CoverArtSection";
import MinimaxSection from "@/components/settings/MinimaxSection";
import ClonedVoicesSection from "@/components/settings/ClonedVoicesSection";
import DnaModelsSection from "@/components/settings/DnaModelsSection";
import ModelDetailModal from "@/components/settings/ModelDetailModal";
import MusicGptRecoverySection from "@/components/settings/MusicGptRecoverySection";
import WavRecoverySection from "@/components/settings/WavRecoverySection";
import ProviderSection from "@/components/settings/ProviderSection";
import PushNotificationsSection from "@/components/settings/PushNotificationsSection";
import { SettingsSidebar, ProvidersTabBar, SettingsSectionId, ProvidersTabId } from "@/components/settings/SettingsNav";
import UnsavedChangesBar from "@/components/settings/UnsavedChangesBar";
import VisualizerSection from "@/components/settings/VisualizerSection";
import S3Section from "@/components/settings/S3Section";
import TclEngineSection from "@/components/settings/TclEngineSection";
import WebhooksSection from "@/components/settings/WebhooksSection";
import { PROVIDERS, WEBHOOK_DEFAULTS } from "@/lib/settings-constants";
import { normalizeTclEditorBehavior, type TclEditorBehavior } from "@/lib/tcl/editor-behavior";
import { usePlayerStore, useSidebarStore, useUserStore } from "@/lib/store";
import { applyWebhookDefaults, buildWebhookUrl, createModelPlaceholder, LLMModel } from "@/lib/settings-utils";

const TRACKED_SETTINGS_KEYS = [
  ...PROVIDERS.flatMap((p) => p.fields.map((f) => f.key)),
  "OPENROUTER_PROMPT_MODEL",
  "OPENROUTER_LYRICS_MODEL",
  "OPENROUTER_IMAGE_MODEL",
  "OPENROUTER_TRACKDNA_MODEL",
  "PROMPT_LLM_PROVIDER",
  "IMAGE_LLM_PROVIDER",
  "LYRICS_LLM_PROVIDER",
  "TRACKDNA_LLM_PROVIDER",
  "ADVANCED_LLM_PROVIDER",
  "LYRICIQ_LLM_PROVIDER",
  "PIXAZO_API_KEY",
  "IMAGE_GEN_PROVIDER",
  "TCL_ENGINE",
  "APP_URL",
  "POYO_WEBHOOK_URL",
  "POYO_WAV_WEBHOOK_URL",
  "TEMPOLOR_WEBHOOK_URL",
  "MUSICGPT_WEBHOOK_URL",
  "MINIMAX_WEBHOOK_URL",
  "APIFRAME_WEBHOOK_URL",
  "S3_ENDPOINT",
  "AWS_REGION",
  "S3_ACCESS_KEY",
  "S3_SECRET_KEY",
  "S3_BUCKET",
  "CDN_URL",
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";

  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  const precision = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(precision)} ${units[index]}`;
}

// Which routing purposes exist per LLM provider — surfaced as an "Active"
// chip on the LLM providers tab so it's visible at a glance which provider
// is actually in use (the routing selects themselves live in AI Routing).
// Timecoded deliberately isn't listed: it has no provider setting of its
// own and follows the Lyrics provider (see selectTimecodedModel).
const LLM_ROUTING_PURPOSES: Array<{ key: string; label: string }> = [
  { key: "PROMPT_LLM_PROVIDER", label: "Prompt" },
  { key: "IMAGE_LLM_PROVIDER", label: "Image prompt" },
  { key: "LYRICS_LLM_PROVIDER", label: "Lyrics" },
  { key: "TRACKDNA_LLM_PROVIDER", label: "Track DNA" },
  { key: "ADVANCED_LLM_PROVIDER", label: "Advanced DNA" },
  { key: "LYRICIQ_LLM_PROVIDER", label: "LyricIQ" },
];

// Eden AI's model catalog is public (no API key needed), so it can be
// fetched both eagerly on page load and on demand via "Retrieve Models".
async function fetchEdenAiModels(): Promise<LLMModel[]> {
  const res = await fetch("/api/settings/edenai-models");
  if (!res.ok) return [];
  const data = await res.json();
  return data.models || [];
}

// DeepInfra's model catalog is public too (no API key needed), so it gets the
// same eager-load + "Retrieve Models" retry treatment as Eden AI.
async function fetchDeepInfraModels(): Promise<LLMModel[]> {
  const res = await fetch("/api/settings/deepinfra-models");
  if (!res.ok) return [];
  const data = await res.json();
  return data.models || [];
}

const PROVIDER_KEY_PREFIX: Record<string, string> = {
  openrouter: "OPENROUTER",
  openai: "OPENAI",
  edenai: "EDENAI",
  deepinfra: "DEEPINFRA",
  hopscotch: "HOPSCOTCH",
};

// Setting key that holds the selected model for one purpose on one provider,
// e.g. ("edenai", "PROMPT_MODEL") -> "EDENAI_PROMPT_MODEL". Keeps the seven
// select handlers provider-aware now that there are four LLM providers.
function providerModelKey(provider: string | undefined, suffix: string): string {
  const prefix = PROVIDER_KEY_PREFIX[provider || "openrouter"] || "OPENROUTER";
  return `${prefix}_${suffix}`;
}

/**
 * The model id that is really in effect for a purpose: the key of the provider
 * the purpose is routed to, falling back to that provider's default model.
 * Reading the provider's own key (instead of whatever key was set last) is what
 * keeps the pickers showing the model that is actually stored.
 */
function routedModelId(settings: Record<string, string>, providerKey: string, suffix: string): string {
  const provider = settings[providerKey] || "openrouter";
  const prefix = PROVIDER_KEY_PREFIX[provider] || "OPENROUTER";
  return settings[`${prefix}_${suffix}`] || settings[`${prefix}_MODEL`] || "";
}

// Everything the AI Routing tab can change. Its in-card Save button saves only
// these keys, so a half-filled key on another tab is never pushed with it.
const AI_ROUTING_KEY_SET = new Set<string>([
  ...PROVIDERS.filter((p) => ["openrouter", "openai", "edenai", "deepinfra", "hopscotch"].includes(p.id)).flatMap(
    (p) => p.fields.map((f) => f.key)
  ),
  "OPENROUTER_IMAGE_MODEL", // not a field in PROVIDERS, but settable from AI Routing
  "PROMPT_LLM_PROVIDER",
  "IMAGE_LLM_PROVIDER",
  "LYRICS_LLM_PROVIDER",
  "TRACKDNA_LLM_PROVIDER",
  "ADVANCED_LLM_PROVIDER",
  "LYRICIQ_LLM_PROVIDER",
]);

export default function SettingsPage() {
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const isQHD = useSidebarStore((s) => s.isQHD);
  const isDesktop = useSidebarStore((s) => s.isDesktop);
  const [values, setValues] = useState<Record<string, string>>({});
  const [savedValues, setSavedValues] = useState<Record<string, string>>({});
  const [savingAll, setSavingAll] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<SettingsSectionId>("providers");
  const user = useUserStore((s) => s.user);
  const loadUser = useUserStore((s) => s.loadUser);
  const isListener = user?.role === "listener";
  useEffect(() => { if (!user) void loadUser(); }, [user, loadUser]);
  useEffect(() => { if (isListener) setActiveSection("playback"); }, [isListener]);
  const [activeProvidersTab, setActiveProvidersTab] = useState<ProvidersTabId>("music");
  const [allModels, setAllModels] = useState<LLMModel[]>([]);
  const [edenAiModels, setEdenAiModels] = useState<LLMModel[]>([]);
  const [retrievingEdenAiModels, setRetrievingEdenAiModels] = useState(false);
  const [deepInfraModels, setDeepInfraModels] = useState<LLMModel[]>([]);
  const [retrievingDeepInfraModels, setRetrievingDeepInfraModels] = useState(false);
  const [hopscotchModels, setHopscotchModels] = useState<LLMModel[]>([]);
  const [retrievingHopscotchModels, setRetrievingHopscotchModels] = useState(false);
  const [modelSearchQuery, setModelSearchQuery] = useState("");
  const [showPromptModelDropdown, setShowPromptModelDropdown] = useState(false);
  const [showLyricsModelDropdown, setShowLyricsModelDropdown] = useState(false);
  const [showImageModelDropdown, setShowImageModelDropdown] = useState(false);
  const [showTrackDnaModelDropdown, setShowTrackDnaModelDropdown] = useState(false);
  const [selectedPromptModel, setSelectedPromptModel] = useState<LLMModel | null>(null);
  const [selectedLyricsModel, setSelectedLyricsModel] = useState<LLMModel | null>(null);
  const [selectedImageModel, setSelectedImageModel] = useState<LLMModel | null>(null);
  const [selectedTrackDnaModel, setSelectedTrackDnaModel] = useState<LLMModel | null>(null);
  const [selectedAdvancedDnaModel, setSelectedAdvancedDnaModel] = useState<LLMModel | null>(null);
  const [showAdvancedDnaModelDropdown, setShowAdvancedDnaModelDropdown] = useState(false);
  const [selectedLyricIqModel, setSelectedLyricIqModel] = useState<LLMModel | null>(null);
  const [showLyricIqModelDropdown, setShowLyricIqModelDropdown] = useState(false);
  const [selectedTimecodedModel, setSelectedTimecodedModel] = useState<LLMModel | null>(null);
  const [showTimecodedModelDropdown, setShowTimecodedModelDropdown] = useState(false);
  const [modelDetail, setModelDetail] = useState<LLMModel | null>(null);
  const [testingModels, setTestingModels] = useState(false);
  const [importSourceUrl, setImportSourceUrl] = useState("");
  const [importSourceEmail, setImportSourceEmail] = useState("");
  const [importSqlFile, setImportSqlFile] = useState<File | null>(null);
  const [importingData, setImportingData] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const { playHighestQuality, setPlayHighestQuality, pauseBetweenTracks, setPauseBetweenTracks, normalizeVolume, setNormalizeVolume } = usePlayerStore();

  useEffect(() => {
    async function loadSettings() {
      // ?stats=1 opts into the disk-cache size walk; every other consumer of
      // this endpoint skips it.
      const res = await fetch("/api/settings?stats=1");
      if (res.ok) {
        const data = await res.json();
        const settings = {
          ...data,
          PROMPT_LLM_PROVIDER: data.PROMPT_LLM_PROVIDER || "openrouter",
          IMAGE_LLM_PROVIDER: data.IMAGE_LLM_PROVIDER || "openrouter",
          IMAGE_GEN_PROVIDER: data.IMAGE_GEN_PROVIDER || "pixazo",
          LYRICS_LLM_PROVIDER: data.LYRICS_LLM_PROVIDER || "openrouter",
          TRACKDNA_LLM_PROVIDER: data.TRACKDNA_LLM_PROVIDER || "openrouter",
          ADVANCED_LLM_PROVIDER: data.ADVANCED_LLM_PROVIDER || "openrouter",
          LYRICIQ_LLM_PROVIDER: data.LYRICIQ_LLM_PROVIDER || "openrouter",
          OPENROUTER_PROMPT_MODEL: data.OPENROUTER_PROMPT_MODEL || data.OPENROUTER_MODEL || "",
          OPENROUTER_LYRICS_MODEL: data.OPENROUTER_LYRICS_MODEL || data.OPENROUTER_MODEL || "",
          OPENROUTER_TRACKDNA_MODEL: data.OPENROUTER_TRACKDNA_MODEL || data.OPENROUTER_MODEL || "",
          OPENROUTER_ADVANCED_DNA_MODEL: data.OPENROUTER_ADVANCED_DNA_MODEL || data.OPENROUTER_MODEL || "",
          OPENROUTER_LYRICIQ_MODEL: data.OPENROUTER_LYRICIQ_MODEL || data.OPENROUTER_MODEL || "",
          OPENROUTER_TIMECODED_MODEL: data.OPENROUTER_TIMECODED_MODEL || data.OPENROUTER_MODEL || "",
          OPENAI_PROMPT_MODEL: data.OPENAI_PROMPT_MODEL || data.OPENAI_MODEL || "gpt-4o",
          OPENAI_LYRICS_MODEL: data.OPENAI_LYRICS_MODEL || data.OPENAI_MODEL || "gpt-4o",
          OPENAI_TRACKDNA_MODEL: data.OPENAI_TRACKDNA_MODEL || data.OPENAI_MODEL || "gpt-4o",
          DEEPINFRA_PROMPT_MODEL: data.DEEPINFRA_PROMPT_MODEL || data.DEEPINFRA_MODEL || "",
          DEEPINFRA_LYRICS_MODEL: data.DEEPINFRA_LYRICS_MODEL || data.DEEPINFRA_MODEL || "",
          DEEPINFRA_TRACKDNA_MODEL: data.DEEPINFRA_TRACKDNA_MODEL || data.DEEPINFRA_MODEL || "",
          HOPSCOTCH_PROMPT_MODEL: data.HOPSCOTCH_PROMPT_MODEL || data.HOPSCOTCH_MODEL || "",
          HOPSCOTCH_LYRICS_MODEL: data.HOPSCOTCH_LYRICS_MODEL || data.HOPSCOTCH_MODEL || "",
          HOPSCOTCH_TRACKDNA_MODEL: data.HOPSCOTCH_TRACKDNA_MODEL || data.HOPSCOTCH_MODEL || "",
        };
        const withWebhookDefaults = applyWebhookDefaults(settings);
        setValues(withWebhookDefaults);
        setSavedValues(withWebhookDefaults);
        // Each picker shows the model stored on the provider that purpose is
        // routed to. The old version applied every provider in turn, so the
        // last provider with any saved value decided what you saw — a model
        // you never picked for that route.
        syncSelectedModels(withWebhookDefaults);
      }
    }
    loadSettings();
  }, []);

  // Resolves all seven model pickers from the routed provider's own setting, so
  // a picker never shows a model that belongs to a provider you aren't using.
  function syncSelectedModels(source: Record<string, string>) {
    const set = (id: string, setter: (model: LLMModel | null) => void) => {
      setter(id ? createModelPlaceholder(id) : null);
    };
    set(routedModelId(source, "PROMPT_LLM_PROVIDER", "PROMPT_MODEL"), setSelectedPromptModel);
    set(routedModelId(source, "LYRICS_LLM_PROVIDER", "LYRICS_MODEL"), setSelectedLyricsModel);
    set(routedModelId(source, "IMAGE_LLM_PROVIDER", "IMAGE_MODEL"), setSelectedImageModel);
    set(routedModelId(source, "TRACKDNA_LLM_PROVIDER", "TRACKDNA_MODEL"), setSelectedTrackDnaModel);
    set(routedModelId(source, "ADVANCED_LLM_PROVIDER", "ADVANCED_DNA_MODEL"), setSelectedAdvancedDnaModel);
    set(routedModelId(source, "LYRICIQ_LLM_PROVIDER", "LYRICIQ_MODEL"), setSelectedLyricIqModel);
    // Timecoded has no provider setting of its own; it follows the Lyrics route.
    set(routedModelId(source, "LYRICS_LLM_PROVIDER", "TIMECODED_MODEL"), setSelectedTimecodedModel);
  }

  // Switching a purpose to another provider must switch its picker to that
  // provider's stored model. Without this the field kept showing the previous
  // provider's model while writing a new setting key.
  useEffect(() => {
    if (Object.keys(values).length === 0) return;
    syncSelectedModels(values);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    values.PROMPT_LLM_PROVIDER,
    values.LYRICS_LLM_PROVIDER,
    values.IMAGE_LLM_PROVIDER,
    values.TRACKDNA_LLM_PROVIDER,
    values.ADVANCED_LLM_PROVIDER,
    values.LYRICIQ_LLM_PROVIDER,
  ]);

  // Eden AI's model catalog is public — fetch it eagerly (unlike OpenRouter's,
  // which requires an API key and a manual "Retrieve Models" click) so its
  // dropdowns work immediately, no key needed. A manual "Retrieve Models"
  // button exists as well (getEdenAiModels) in case this initial fetch fails.
  useEffect(() => {
    fetchEdenAiModels().then(setEdenAiModels);
    fetchDeepInfraModels().then(setDeepInfraModels);
  }, []);

  async function getEdenAiModels() {
    setRetrievingEdenAiModels(true);
    try {
      setEdenAiModels(await fetchEdenAiModels());
    } finally {
      setRetrievingEdenAiModels(false);
    }
  }

  async function getDeepInfraModels() {
    setRetrievingDeepInfraModels(true);
    try {
      setDeepInfraModels(await fetchDeepInfraModels());
    } finally {
      setRetrievingDeepInfraModels(false);
    }
  }

  // Hopscotch's /v1/models requires the key, so (like OpenRouter) this posts
  // the key currently in the form to the test route, which returns the catalog.
  async function getHopscotchModels() {
    const apiKey = values.HOPSCOTCH_API_KEY || "";
    if (!apiKey) return;
    setRetrievingHopscotchModels(true);
    try {
      const res = await fetch("/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "hopscotch", apiKey }),
      });
      const data = await res.json();
      if (data.success) {
        const fetched: LLMModel[] = data.models || [];
        setHopscotchModels(fetched);
        setModelSearchQuery("");
        const match = (key: string, fallbackKey?: string) =>
          fetched.find((m) => m.id === (values[key] || (fallbackKey ? values[fallbackKey] : "")));
        const matchPrompt = match("HOPSCOTCH_PROMPT_MODEL", "HOPSCOTCH_MODEL");
        const matchLyrics = match("HOPSCOTCH_LYRICS_MODEL", "HOPSCOTCH_MODEL");
        const matchImage = match("HOPSCOTCH_IMAGE_MODEL");
        const matchTrackDna = match("HOPSCOTCH_TRACKDNA_MODEL", "HOPSCOTCH_MODEL");
        const matchAdvancedDna = match("HOPSCOTCH_ADVANCED_DNA_MODEL", "HOPSCOTCH_MODEL");
        const matchLyricIq = match("HOPSCOTCH_LYRICIQ_MODEL", "HOPSCOTCH_MODEL");
        const matchTimecoded = match("HOPSCOTCH_TIMECODED_MODEL", "HOPSCOTCH_MODEL");
        if (matchPrompt) setSelectedPromptModel(matchPrompt);
        if (matchLyrics) setSelectedLyricsModel(matchLyrics);
        if (matchImage) setSelectedImageModel(matchImage);
        if (matchTrackDna) setSelectedTrackDnaModel(matchTrackDna);
        if (matchAdvancedDna) setSelectedAdvancedDnaModel(matchAdvancedDna);
        if (matchLyricIq) setSelectedLyricIqModel(matchLyricIq);
        if (matchTimecoded) setSelectedTimecodedModel(matchTimecoded);
      }
    } finally {
      setRetrievingHopscotchModels(false);
    }
  }

  // Upgrade the id-only placeholders set above into full model objects
  // (name, pricing, description) once the Eden AI catalog has loaded.
  useEffect(() => {
    if (edenAiModels.length === 0) return;
    const upgrade = (key: string, setter: (m: LLMModel) => void) => {
      const id = values[key];
      if (!id) return;
      const match = edenAiModels.find((m) => m.id === id);
      if (match) setter(match);
    };
    upgrade("EDENAI_PROMPT_MODEL", setSelectedPromptModel);
    upgrade("EDENAI_LYRICS_MODEL", setSelectedLyricsModel);
    upgrade("EDENAI_IMAGE_MODEL", setSelectedImageModel);
    upgrade("EDENAI_TRACKDNA_MODEL", setSelectedTrackDnaModel);
    upgrade("EDENAI_ADVANCED_DNA_MODEL", setSelectedAdvancedDnaModel);
    upgrade("EDENAI_LYRICIQ_MODEL", setSelectedLyricIqModel);
    upgrade("EDENAI_TIMECODED_MODEL", setSelectedTimecodedModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    edenAiModels,
    values.EDENAI_PROMPT_MODEL,
    values.EDENAI_LYRICS_MODEL,
    values.EDENAI_IMAGE_MODEL,
    values.EDENAI_TRACKDNA_MODEL,
    values.EDENAI_ADVANCED_DNA_MODEL,
    values.EDENAI_LYRICIQ_MODEL,
    values.EDENAI_TIMECODED_MODEL,
  ]);

  // Same placeholder -> full model upgrade for DeepInfra, from its own catalog.
  useEffect(() => {
    if (deepInfraModels.length === 0) return;
    const upgrade = (key: string, setter: (m: LLMModel) => void) => {
      const id = values[key];
      if (!id) return;
      const match = deepInfraModels.find((m) => m.id === id);
      if (match) setter(match);
    };
    upgrade("DEEPINFRA_PROMPT_MODEL", setSelectedPromptModel);
    upgrade("DEEPINFRA_LYRICS_MODEL", setSelectedLyricsModel);
    upgrade("DEEPINFRA_IMAGE_MODEL", setSelectedImageModel);
    upgrade("DEEPINFRA_TRACKDNA_MODEL", setSelectedTrackDnaModel);
    upgrade("DEEPINFRA_ADVANCED_DNA_MODEL", setSelectedAdvancedDnaModel);
    upgrade("DEEPINFRA_LYRICIQ_MODEL", setSelectedLyricIqModel);
    upgrade("DEEPINFRA_TIMECODED_MODEL", setSelectedTimecodedModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    deepInfraModels,
    values.DEEPINFRA_PROMPT_MODEL,
    values.DEEPINFRA_LYRICS_MODEL,
    values.DEEPINFRA_IMAGE_MODEL,
    values.DEEPINFRA_TRACKDNA_MODEL,
    values.DEEPINFRA_ADVANCED_DNA_MODEL,
    values.DEEPINFRA_LYRICIQ_MODEL,
    values.DEEPINFRA_TIMECODED_MODEL,
  ]);

  // Same placeholder -> full model upgrade for Hopscotch, from the catalog the
  // Retrieve button fetched with the key.
  useEffect(() => {
    if (hopscotchModels.length === 0) return;
    const upgrade = (key: string, setter: (m: LLMModel) => void) => {
      const id = values[key];
      if (!id) return;
      const match = hopscotchModels.find((m) => m.id === id);
      if (match) setter(match);
    };
    upgrade("HOPSCOTCH_PROMPT_MODEL", setSelectedPromptModel);
    upgrade("HOPSCOTCH_LYRICS_MODEL", setSelectedLyricsModel);
    upgrade("HOPSCOTCH_IMAGE_MODEL", setSelectedImageModel);
    upgrade("HOPSCOTCH_TRACKDNA_MODEL", setSelectedTrackDnaModel);
    upgrade("HOPSCOTCH_ADVANCED_DNA_MODEL", setSelectedAdvancedDnaModel);
    upgrade("HOPSCOTCH_LYRICIQ_MODEL", setSelectedLyricIqModel);
    upgrade("HOPSCOTCH_TIMECODED_MODEL", setSelectedTimecodedModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hopscotchModels,
    values.HOPSCOTCH_PROMPT_MODEL,
    values.HOPSCOTCH_LYRICS_MODEL,
    values.HOPSCOTCH_IMAGE_MODEL,
    values.HOPSCOTCH_TRACKDNA_MODEL,
    values.HOPSCOTCH_ADVANCED_DNA_MODEL,
    values.HOPSCOTCH_LYRICIQ_MODEL,
    values.HOPSCOTCH_TIMECODED_MODEL,
  ]);

  function updateField(key: string, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function getOpenRouterModels() {
    const apiKey = values.OPENROUTER_API_KEY || "";
    if (!apiKey) return;
    setTestingModels(true);
    try {
      const res = await fetch("/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "openrouter", apiKey }),
      });
      const data = await res.json();
      if (data.success) {
        const fetched: LLMModel[] = data.models || [];
        setAllModels(fetched);
        setModelSearchQuery("");
        const matchPrompt = fetched.find((m) => m.id === (values.OPENROUTER_PROMPT_MODEL || values.OPENROUTER_MODEL));
        const matchLyrics = fetched.find((m) => m.id === (values.OPENROUTER_LYRICS_MODEL || values.OPENROUTER_MODEL));
        const matchImage = fetched.find((m) => m.id === values.OPENROUTER_IMAGE_MODEL);
        const matchTrackDna = fetched.find((m) => m.id === (values.OPENROUTER_TRACKDNA_MODEL || values.OPENROUTER_MODEL));
        const matchAdvancedDna = fetched.find((m) => m.id === (values.OPENROUTER_ADVANCED_DNA_MODEL || values.OPENROUTER_MODEL));
        const matchLyricIq = fetched.find((m) => m.id === (values.OPENROUTER_LYRICIQ_MODEL || values.OPENROUTER_MODEL));
        const matchTimecoded = fetched.find((m) => m.id === (values.OPENROUTER_TIMECODED_MODEL || values.OPENROUTER_MODEL));
        if (matchPrompt) setSelectedPromptModel(matchPrompt);
        if (matchLyrics) setSelectedLyricsModel(matchLyrics);
        if (matchImage) setSelectedImageModel(matchImage);
        if (matchTrackDna) setSelectedTrackDnaModel(matchTrackDna);
        if (matchAdvancedDna) setSelectedAdvancedDnaModel(matchAdvancedDna);
        if (matchLyricIq) setSelectedLyricIqModel(matchLyricIq);
        if (matchTimecoded) setSelectedTimecodedModel(matchTimecoded);
      }
    } finally {
      setTestingModels(false);
    }
  }

  function selectPromptModel(model: LLMModel) {
    setSelectedPromptModel(model);
    updateField(providerModelKey(values.PROMPT_LLM_PROVIDER, "PROMPT_MODEL"), model.id);
    setShowPromptModelDropdown(false);
  }

  function selectLyricsModel(model: LLMModel) {
    setSelectedLyricsModel(model);
    updateField(providerModelKey(values.LYRICS_LLM_PROVIDER, "LYRICS_MODEL"), model.id);
    setShowLyricsModelDropdown(false);
  }

  function selectImageModel(model: LLMModel) {
    setSelectedImageModel(model);
    updateField(providerModelKey(values.IMAGE_LLM_PROVIDER, "IMAGE_MODEL"), model.id);
    setShowImageModelDropdown(false);
  }

  function selectTrackDnaModel(model: LLMModel) {
    setSelectedTrackDnaModel(model);
    updateField(providerModelKey(values.TRACKDNA_LLM_PROVIDER, "TRACKDNA_MODEL"), model.id);
    setShowTrackDnaModelDropdown(false);
  }

  function selectAdvancedDnaModel(model: LLMModel) {
    setSelectedAdvancedDnaModel(model);
    updateField(providerModelKey(values.ADVANCED_LLM_PROVIDER, "ADVANCED_DNA_MODEL"), model.id);
    setShowAdvancedDnaModelDropdown(false);
  }

  function selectLyricIqModel(model: LLMModel) {
    setSelectedLyricIqModel(model);
    updateField(providerModelKey(values.LYRICIQ_LLM_PROVIDER, "LYRICIQ_MODEL"), model.id);
    setShowLyricIqModelDropdown(false);
  }

  function selectTimecodedModel(model: LLMModel) {
    setSelectedTimecodedModel(model);
    // Timecoded has no dedicated provider setting — it follows LYRICS_LLM_PROVIDER.
    updateField(providerModelKey(values.LYRICS_LLM_PROVIDER, "TIMECODED_MODEL"), model.id);
    setShowTimecodedModelDropdown(false);
  }

  async function toggleApiLogging() {
    const next = values.ENABLE_API_LOGGING === "true" ? "false" : "true";
    setValues((prev) => ({ ...prev, ENABLE_API_LOGGING: next }));
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "ENABLE_API_LOGGING", value: next }),
    });
  }

  async function toggleLlmLogging() {
    const next = values.ENABLE_LLM_LOGGING === "true" ? "false" : "true";
    setValues((prev) => ({ ...prev, ENABLE_LLM_LOGGING: next }));
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "ENABLE_LLM_LOGGING", value: next }),
    });
  }

  async function setTclEditorBehavior(behavior: TclEditorBehavior) {
    setValues((prev) => ({ ...prev, TCL_AUTO_JUMP_EDITOR: behavior }));
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "TCL_AUTO_JUMP_EDITOR", value: behavior }),
    });
  }

  async function toggleTclAutoGenerate() {
    const next = values.TCL_AUTO_GENERATE === "false" ? "true" : "false";
    setValues((prev) => ({ ...prev, TCL_AUTO_GENERATE: next }));
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "TCL_AUTO_GENERATE", value: next }),
    });
  }

  const dirtyKeys = TRACKED_SETTINGS_KEYS.filter((key) => (values[key] ?? "") !== (savedValues[key] ?? ""));
  const dirtyAiRoutingKeys = dirtyKeys.filter((key) => AI_ROUTING_KEY_SET.has(key));

  async function saveChanges(keys: string[]) {
    if (keys.length === 0) return;
    setSavingAll(true);
    setSaveError(null);
    setSavedFlash(false);
    const appUrl = values.APP_URL?.trim();
    const succeeded: Record<string, string> = {};
    try {
      for (const key of keys) {
        let value = values[key] ?? "";
        if (!value && appUrl && key.endsWith("_WEBHOOK_URL")) {
          const def = WEBHOOK_DEFAULTS.find((d) => d.key === key);
          if (def) value = buildWebhookUrl(appUrl, def.path);
        }
        const res = await fetch("/api/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key, value }),
        });
        if (!res.ok) {
          setSaveError(
            res.status === 401
              ? "Your session has expired. Log in again and retry saving."
              : "Failed to save changes. Please retry."
          );
          break;
        }
        succeeded[key] = value;
      }
    } catch {
      setSaveError("Network error — could not reach the server.");
    } finally {
      if (Object.keys(succeeded).length > 0) {
        setSavedValues((prev) => ({ ...prev, ...succeeded }));
        setSavedFlash(true);
        window.setTimeout(() => setSavedFlash(false), 2500);
      }
      setSavingAll(false);
    }
  }

  function saveAllChanges() {
    void saveChanges(dirtyKeys);
  }

  function discardChanges() {
    setValues(savedValues);
    setSaveError(null);
  }

  async function runImport() {
    if (importingData) return;
    const sourceDatabaseUrl = importSourceUrl.trim();
    if (!sourceDatabaseUrl) {
      setImportNotice("Source DATABASE_URL is required.");
      return;
    }

    const confirmed = window.confirm(
      "Import data from another database for your account?\n\nThis will copy tracks and workspaces. Audio files are not copied (S3 keys are reused)."
    );
    if (!confirmed) return;

    setImportingData(true);
    setImportNotice(null);
    try {
      const res = await fetch("/api/settings/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceDatabaseUrl,
          sourceEmail: importSourceEmail.trim() || undefined,
        }),
      });
      const data = await res.json().catch((error) => {
        console.error("Import: failed to parse response JSON:", error);
        return {};
      });
      if (!res.ok) {
        setImportNotice(data?.error || "Import failed.");
        return;
      }
      const importedTracks = typeof data?.importedTracks === "number" ? data.importedTracks : 0;
      const importedWorkspaces = typeof data?.importedWorkspaces === "number" ? data.importedWorkspaces : 0;
      setImportNotice(`Imported ${importedTracks} track(s) and ${importedWorkspaces} workspace(s). Refresh Library to see them.`);
    } catch (error) {
      console.error("Import: request failed:", error);
      setImportNotice("Import failed.");
    } finally {
      setImportingData(false);
    }
  }

  async function runImportSql() {
    if (importingData) return;
    if (!importSqlFile) {
      setImportNotice("SQL file is required.");
      return;
    }

    const confirmed = window.confirm(
      "Import data from a SQL file for your account?\n\nThis expects a pg_dump plain SQL file with COPY blocks. This will copy tracks and workspaces. Audio files are not copied (S3 keys are reused)."
    );
    if (!confirmed) return;

    setImportingData(true);
    setImportNotice(null);
    try {
      const form = new FormData();
      form.set("sqlFile", importSqlFile);
      if (importSourceEmail.trim()) form.set("sourceEmail", importSourceEmail.trim());

      const res = await fetch("/api/settings/import", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch((error) => {
        console.error("Import (SQL): failed to parse response JSON:", error);
        return {};
      });
      if (!res.ok) {
        setImportNotice(data?.error || "Import failed.");
        return;
      }
      const importedTracks = typeof data?.importedTracks === "number" ? data.importedTracks : 0;
      const importedWorkspaces = typeof data?.importedWorkspaces === "number" ? data.importedWorkspaces : 0;
      setImportNotice(`Imported ${importedTracks} track(s) and ${importedWorkspaces} workspace(s). Refresh Library to see them.`);
    } catch (error) {
      console.error("Import (SQL): request failed:", error);
      setImportNotice("Import failed.");
    } finally {
      setImportingData(false);
    }
  }

  function sortByName(models: LLMModel[]): LLMModel[] {
    return [...models].sort((a, b) => a.name.localeCompare(b.name));
  }

  function searchModels(models: LLMModel[]): LLMModel[] {
    if (!modelSearchQuery) return models;
    const q = modelSearchQuery.toLowerCase();
    return models.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
  }

  const filteredModels = sortByName(searchModels(allModels));
  const filteredEdenAiModels = sortByName(searchModels(edenAiModels));
  const filteredDeepInfraModels = sortByName(searchModels(deepInfraModels));
  const filteredHopscotchModels = sortByName(searchModels(hopscotchModels));

  // Advanced DNA's composition critique is the one DNA purpose that benefits
  // from actually listening to the track rather than judging from text alone
  // — so its picker only offers models that can take audio input.
  const audioCapableModels = (models: LLMModel[]) =>
    models.filter((m) => m.capabilities?.inputModalities?.includes("audio"));
  const filteredModelsForAdvancedDna = audioCapableModels(filteredModels);
  const filteredEdenAiModelsForAdvancedDna = audioCapableModels(filteredEdenAiModels);
  // DeepInfra's native catalog tags audio-capable chat models (input-audio),
  // so Advanced DNA can be routed there too.
  const filteredDeepInfraModelsForAdvancedDna = audioCapableModels(filteredDeepInfraModels);
  // Hopscotch's catalog records an explicit audio capability per model, so the
  // same filter applies there — but the platform only forwards audio to Gemini
  // 3.1 Flash Lite (its prices are the only ones covering audio), so offering
  // the rest would reproduce the exact 400 this filter exists to prevent.
  const hopscotchAdvancedDnaModels = audioCapableModels(filteredHopscotchModels);
  const hopscotchAudioModels = hopscotchAdvancedDnaModels.filter((m) =>
    m.id.includes("gemini-3.1-flash-lite")
  );
  const filteredHopscotchModelsForAdvancedDna =
    hopscotchAudioModels.length > 0 ? hopscotchAudioModels : hopscotchAdvancedDnaModels;

  const musicProviders = PROVIDERS.filter((p) => ["lyria", "poyo", "tempolor", "musicgpt", "mureka", "apiframe", "apimart", "quicklrc", "elevenlabs"].includes(p.id));
  const llmProviders = PROVIDERS.filter((p) => ["openrouter", "openai", "edenai", "deepinfra", "hopscotch"].includes(p.id));
  const openrouterProvider = llmProviders.find((p) => p.id === "openrouter")!;
  const openaiProvider = llmProviders.find((p) => p.id === "openai")!;
  const edenaiProvider = llmProviders.find((p) => p.id === "edenai")!;
  const deepinfraProvider = llmProviders.find((p) => p.id === "deepinfra")!;
  const hopscotchProvider = llmProviders.find((p) => p.id === "hopscotch")!;
  // Routing purposes currently served by a given LLM provider (empty = not used).
  const purposesFor = (providerId: string) =>
    LLM_ROUTING_PURPOSES.filter((p) => (values[p.key] || "openrouter") === providerId).map((p) => p.label);
  const diskCacheSizeBytes = Number(values.DISK_CACHE_SIZE_BYTES || "0");

  return (
    <div className="h-screen bg-canvas overflow-hidden">
      <Sidebar credits={null} />
      <div className="h-[calc(100vh-var(--player-height)-var(--non-admin-header-height,0px))] overflow-y-auto" style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}>
        <main className="px-4 pt-[68px] pb-10 sm:px-6 lg:pt-10 mx-auto max-w-7xl">
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-ink">Settings</h1>
          <div className="mt-8 flex flex-col lg:flex-row gap-6 max-w-5xl">
            <SettingsSidebar active={activeSection} onChange={setActiveSection} isListener={isListener} />

            <div className="flex-1 min-w-0 max-w-3xl">
              {activeSection === "providers" && (
                <>
                  <ProvidersTabBar active={activeProvidersTab} onChange={setActiveProvidersTab} />

                  {activeProvidersTab === "music" && (
                    <div className="space-y-3">
                      {musicProviders.map((provider) => (
                        <ProviderSection key={provider.id} provider={provider} values={values} onFieldChange={updateField} />
                      ))}
                      <MinimaxSection values={values} onFieldChange={updateField} />
                      <WebhooksSection values={values} onFieldChange={updateField} />
                      <ClonedVoicesSection />
                      <DnaModelsSection />
                    </div>
                  )}

                  {activeProvidersTab === "llm" && (
                    <div className="space-y-3">
                      <ProviderSection
                        provider={openrouterProvider}
                        values={values}
                        onFieldChange={updateField}
                        onGetModels={getOpenRouterModels}
                        testingModels={testingModels}
                        activePurposes={purposesFor("openrouter")}
                      />
                      <ProviderSection
                        provider={openaiProvider}
                        values={values}
                        onFieldChange={updateField}
                        activePurposes={purposesFor("openai")}
                      />
                      <ProviderSection
                        provider={edenaiProvider}
                        values={values}
                        onFieldChange={updateField}
                        onGetModels={getEdenAiModels}
                        testingModels={retrievingEdenAiModels}
                        activePurposes={purposesFor("edenai")}
                      />
                      <ProviderSection
                        provider={deepinfraProvider}
                        values={values}
                        onFieldChange={updateField}
                        onGetModels={getDeepInfraModels}
                        testingModels={retrievingDeepInfraModels}
                        activePurposes={purposesFor("deepinfra")}
                      />
                      <ProviderSection
                        provider={hopscotchProvider}
                        values={values}
                        onFieldChange={updateField}
                        onGetModels={getHopscotchModels}
                        testingModels={retrievingHopscotchModels}
                        activePurposes={purposesFor("hopscotch")}
                      />
                    </div>
                  )}

                  {activeProvidersTab === "images" && (
                    <div className="space-y-3">
                      <CoverArtSection
                        value={values.PIXAZO_API_KEY ?? ""}
                        onChange={(v) => updateField("PIXAZO_API_KEY", v)}
                        providerValue={values.IMAGE_GEN_PROVIDER ?? "pixazo"}
                        onProviderChange={(v) => updateField("IMAGE_GEN_PROVIDER", v)}
                      />
                    </div>
                  )}

                  {activeProvidersTab === "tcl" && (
                    <div className="space-y-3">
                      <TclEngineSection
                        value={values.TCL_ENGINE ?? "elevenlabs"}
                        onChange={(v) => updateField("TCL_ENGINE", v)}
                        autoEnabled={values.TCL_AUTO_GENERATE !== "false"}
                        onAutoToggle={toggleTclAutoGenerate}
                      />
                    </div>
                  )}
                </>
              )}

              {activeSection === "ai-routing" && (
                <AiRoutingSection
                  values={values}
                  onFieldChange={updateField}
                  allModels={allModels}
                  filteredModels={filteredModels}
                  edenAiModels={edenAiModels}
                  filteredEdenAiModels={filteredEdenAiModels}
                  deepInfraModels={deepInfraModels}
                  filteredDeepInfraModels={filteredDeepInfraModels}
                  hopscotchModels={hopscotchModels}
                  filteredHopscotchModels={filteredHopscotchModels}
                  filteredModelsForAdvancedDna={filteredModelsForAdvancedDna}
                  filteredEdenAiModelsForAdvancedDna={filteredEdenAiModelsForAdvancedDna}
                  filteredDeepInfraModelsForAdvancedDna={filteredDeepInfraModelsForAdvancedDna}
                  filteredHopscotchModelsForAdvancedDna={filteredHopscotchModelsForAdvancedDna}
                  modelSearchQuery={modelSearchQuery}
                  selectedPromptModel={selectedPromptModel}
                  selectedLyricsModel={selectedLyricsModel}
                  selectedImageModel={selectedImageModel}
                  selectedTrackDnaModel={selectedTrackDnaModel}
                  selectedAdvancedDnaModel={selectedAdvancedDnaModel}
                  selectedLyricIqModel={selectedLyricIqModel}
                  selectedTimecodedModel={selectedTimecodedModel}
                  showPromptDropdown={showPromptModelDropdown}
                  showLyricsDropdown={showLyricsModelDropdown}
                  showImageDropdown={showImageModelDropdown}
                  showTrackDnaDropdown={showTrackDnaModelDropdown}
                  showAdvancedDnaDropdown={showAdvancedDnaModelDropdown}
                  showLyricIqDropdown={showLyricIqModelDropdown}
                  showTimecodedDropdown={showTimecodedModelDropdown}
                  onSearchQueryChange={setModelSearchQuery}
                  onPromptModelSelect={selectPromptModel}
                  onLyricsModelSelect={selectLyricsModel}
                  onImageModelSelect={selectImageModel}
                  onTrackDnaModelSelect={selectTrackDnaModel}
                  onAdvancedDnaModelSelect={selectAdvancedDnaModel}
                  onLyricIqModelSelect={selectLyricIqModel}
                  onTimecodedModelSelect={selectTimecodedModel}
                  onTogglePromptDropdown={() => { setShowPromptModelDropdown((v) => !v); setShowLyricsModelDropdown(false); setShowImageModelDropdown(false); setShowTrackDnaModelDropdown(false); setShowAdvancedDnaModelDropdown(false); setShowLyricIqModelDropdown(false); setShowTimecodedModelDropdown(false); }}
                  onToggleLyricsDropdown={() => { setShowLyricsModelDropdown((v) => !v); setShowPromptModelDropdown(false); setShowImageModelDropdown(false); setShowTrackDnaModelDropdown(false); setShowAdvancedDnaModelDropdown(false); setShowLyricIqModelDropdown(false); setShowTimecodedModelDropdown(false); }}
                  onToggleImageDropdown={() => { setShowImageModelDropdown((v) => !v); setShowPromptModelDropdown(false); setShowLyricsModelDropdown(false); setShowTrackDnaModelDropdown(false); setShowAdvancedDnaModelDropdown(false); setShowLyricIqModelDropdown(false); setShowTimecodedModelDropdown(false); }}
                  onToggleTrackDnaDropdown={() => { setShowTrackDnaModelDropdown((v) => !v); setShowPromptModelDropdown(false); setShowLyricsModelDropdown(false); setShowImageModelDropdown(false); setShowAdvancedDnaModelDropdown(false); setShowLyricIqModelDropdown(false); setShowTimecodedModelDropdown(false); }}
                  onToggleAdvancedDnaDropdown={() => { setShowAdvancedDnaModelDropdown((v) => !v); setShowPromptModelDropdown(false); setShowLyricsModelDropdown(false); setShowImageModelDropdown(false); setShowTrackDnaModelDropdown(false); setShowLyricIqModelDropdown(false); setShowTimecodedModelDropdown(false); }}
                  onToggleLyricIqDropdown={() => { setShowLyricIqModelDropdown((v) => !v); setShowPromptModelDropdown(false); setShowLyricsModelDropdown(false); setShowImageModelDropdown(false); setShowTrackDnaModelDropdown(false); setShowAdvancedDnaModelDropdown(false); setShowTimecodedModelDropdown(false); }}
                  onToggleTimecodedDropdown={() => { setShowTimecodedModelDropdown((v) => !v); setShowPromptModelDropdown(false); setShowLyricsModelDropdown(false); setShowImageModelDropdown(false); setShowTrackDnaModelDropdown(false); setShowAdvancedDnaModelDropdown(false); setShowLyricIqModelDropdown(false); }}
                  isAdmin={user?.role === "admin"}
                  onReadMore={setModelDetail}
                  saveCount={dirtyAiRoutingKeys.length}
                  saving={savingAll}
                  saveError={saveError}
                  savedFlash={savedFlash}
                  onSave={() => void saveChanges(dirtyAiRoutingKeys)}
                  tclEditorBehavior={normalizeTclEditorBehavior(values.TCL_AUTO_JUMP_EDITOR)}
                  onTclEditorBehaviorChange={setTclEditorBehavior}
                  onGetModels={getOpenRouterModels}
                  testingModels={testingModels}
                  onGetEdenAiModels={getEdenAiModels}
                  testingEdenAiModels={retrievingEdenAiModels}
                  onGetDeepInfraModels={getDeepInfraModels}
                  testingDeepInfraModels={retrievingDeepInfraModels}
                  onGetHopscotchModels={getHopscotchModels}
                  testingHopscotchModels={retrievingHopscotchModels}
                />
              )}

              {activeSection === "storage" && (
                <div className="space-y-3">
                  <section className="section-card">
                    <h2 className="text-sm font-semibold mb-1">Disk Cache</h2>
                    <p className="text-sm text-ink-dim mb-2">Current size of the local Next.js disk cache folder.</p>
                    <p className="text-base font-semibold text-ink">{formatBytes(diskCacheSizeBytes)}</p>
                  </section>

                  <div className="bg-white/5  p-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-ink">ffmpeg</p>
                      <p className="text-xs text-ink-dim mt-0.5">
                        {values.FFMPEG_AVAILABLE === "true"
                          ? "WAV uploads are automatically converted to FLAC."
                          : "WAV uploads are stored as-is. Install ffmpeg to enable FLAC conversion."}
                      </p>
                    </div>
                    <span className={`shrink-0 inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${
                      values.FFMPEG_AVAILABLE === "true"
                        ? "bg-green-500/15 text-green-400"
                        : "bg-red-500/15 text-red-400"
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${values.FFMPEG_AVAILABLE === "true" ? "bg-green-400" : "bg-red-400"}`} />
                      {values.FFMPEG_AVAILABLE === "true" ? "Installed" : "Not found"}
                    </span>
                  </div>
                </div>
              )}

              {activeSection === "playback" && (
                <div className="space-y-3">
                  <section className="section-card">
                    <h2 className="text-sm font-semibold mb-1">Playback Quality</h2>
                    <p className="text-sm text-ink-dim mb-3">
                      When enabled, the lossless version is streamed when one exists (FLAC first, then WAV); tracks that only have a compressed source fall back to OGG/MP3. Off always uses the compressed version when available.
                    </p>
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-sm text-ink-muted">Play highest quality</span>
                      <button
                        type="button"
                        aria-label="Toggle highest quality playback"
                        onClick={() => setPlayHighestQuality(!playHighestQuality)}
                        className={`relative w-12 h-6 rounded-full transition-colors ${
                          playHighestQuality ? "bg-emerald-500/20" : "bg-white/10"
                        }`}
                      >
                        <span className="sr-only">Play highest quality</span>
                        <span
                          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                            playHighestQuality ? "translate-x-6" : ""
                          }`}
                        />
                      </button>
                    </label>
                  </section>

                  <section className="section-card">
                    <h2 className="text-sm font-semibold mb-1">Volume Normalization</h2>
                    <p className="text-sm text-ink-dim mb-3">
                      Evens out perceived loudness between tracks by applying a constant gain per track — dynamics (quiet and loud passages within a song) are left untouched, unlike compression.
                    </p>
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-sm text-ink-muted">Normalize volume</span>
                      <button
                        type="button"
                        aria-label="Toggle volume normalization"
                        onClick={() => setNormalizeVolume(!normalizeVolume)}
                        className={`relative w-12 h-6 rounded-full transition-colors ${
                          normalizeVolume ? "bg-emerald-500/20" : "bg-white/10"
                        }`}
                      >
                        <span className="sr-only">Normalize volume</span>
                        <span
                          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                            normalizeVolume ? "translate-x-6" : ""
                          }`}
                        />
                      </button>
                    </label>
                  </section>

                  <section className="section-card">
                    <h2 className="text-sm font-semibold mb-1">Track Transitions</h2>
                    <p className="text-sm text-ink-dim mb-3">
                      Adds a brief 1-second pause before the next track starts when a song finishes on its own. Turn off for gapless, back-to-back playback.
                    </p>
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-sm text-ink-muted">Pause between tracks</span>
                      <button
                        type="button"
                        aria-label="Toggle pause between tracks"
                        onClick={() => setPauseBetweenTracks(!pauseBetweenTracks)}
                        className={`relative w-12 h-6 rounded-full transition-colors ${
                          pauseBetweenTracks ? "bg-emerald-500/20" : "bg-white/10"
                        }`}
                      >
                        <span className="sr-only">Pause between tracks</span>
                        <span
                          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                            pauseBetweenTracks ? "translate-x-6" : ""
                          }`}
                        />
                      </button>
                    </label>
                  </section>

                  <VisualizerSection />

                  <PushNotificationsSection />
                </div>
              )}

              {activeSection === "data" && (
                <div className="space-y-4">
                  <section className="section-card">
                    <h2 className="text-sm font-semibold mb-3">Export</h2>
                    <p className="text-sm text-ink-dim mb-3">
                      Download your track listing or a full database backup.
                    </p>
                    <div className="space-y-2">
                      <div>
                        <p className="text-sm text-ink-muted font-medium mb-1.5">Track listing</p>
                        <div className="flex items-center gap-2">
                          <a
                            href="/api/export/tracks?format=csv"
                            download
                            className=" border border-line bg-white/5 px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink"
                          >
                            Export CSV
                          </a>
                          <a
                            href="/api/export/tracks?format=json"
                            download
                            className=" border border-line bg-white/5 px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink"
                          >
                            Export JSON
                          </a>
                        </div>
                      </div>
                      <div className="h-px bg-white/10" />
                      <div>
                        <p className="text-sm text-ink-muted font-medium mb-1.5">Database backup</p>
                        <p className="text-xs text-ink-dim mb-2">
                          Volledig JSON backup — tracks, workspaces, playlists en volgorde.
                        </p>
                        <a
                          href="/api/export/db"
                          download
                          className="inline-block  border border-line bg-white/5 px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink"
                        >
                          Download backup
                        </a>
                      </div>
                    </div>
                  </section>

                  <section className="section-card">
                    <h2 className="text-sm font-semibold mb-2">Import Data</h2>
                    <p className="text-sm text-ink-dim mb-3">
                      Import tracks and workspaces from another MelodIQ/MelodIQ PostgreSQL database.
                    </p>
                    <div className="space-y-2">
                      <input
                        type="password"
                        value={importSourceUrl}
                        onChange={(e) => setImportSourceUrl(e.target.value)}
                        placeholder="Source DATABASE_URL (postgres://...)"
                        className="input-field text-sm"
                      />
                      <input
                        type="text"
                        value={importSourceEmail}
                        onChange={(e) => setImportSourceEmail(e.target.value)}
                        placeholder="Source email (optional, defaults to your account email)"
                        className="input-field text-sm"
                      />
                      <div className="h-px bg-white/10" />
                      <input
                        type="file"
                        accept=".sql,.txt"
                        onChange={(e) => setImportSqlFile(e.target.files?.[0] ?? null)}
                        className="block w-full text-sm text-ink-muted file:mr-3 file: file:border file:border-line file:bg-white/5 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink-muted hover:file:bg-white/10"
                      />
                      {importSqlFile ? <p className="text-xs text-ink-dim">Selected: {importSqlFile.name}</p> : null}
                      {importNotice ? <p className="text-sm text-ink-dim">{importNotice}</p> : null}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={runImport}
                          disabled={importingData}
                          className="btn-primary text-sm px-3 py-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {importingData ? "Importing..." : "Import"}
                        </button>
                        <button
                          type="button"
                          onClick={runImportSql}
                          disabled={importingData}
                          className=" border border-line bg-white/5 px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {importingData ? "Importing..." : "Import SQL"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setImportSourceUrl("");
                            setImportSourceEmail("");
                            setImportSqlFile(null);
                            setImportNotice(null);
                          }}
                          className=" border border-line bg-white/5 px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-white/10 hover:text-ink"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  </section>

                  <ApiLoggingCard enabled={values.ENABLE_API_LOGGING === "true"} onToggle={toggleApiLogging} />
                  <LlmLoggingCard enabled={values.ENABLE_LLM_LOGGING === "true"} onToggle={toggleLlmLogging} />
                </div>
              )}

              {activeSection === "advanced" && (
                <div className="space-y-3">
                  <S3Section values={values} onFieldChange={updateField} />
                  <MusicGptRecoverySection />
                  <WavRecoverySection />
                </div>
              )}
            </div>
          </div>

          <UnsavedChangesBar
            count={dirtyKeys.length}
            saving={savingAll}
            error={saveError}
            onSave={saveAllChanges}
            onDiscard={discardChanges}
          />
        </main>
      </div>

      <ModelDetailModal modelDetail={modelDetail} onClose={() => setModelDetail(null)} />
    </div>
  );
}
