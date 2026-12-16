"use client";

import { useT } from "@/hooks/useT";

const PROVIDERS = {
  lyria: { name: "Lyria", fullName: "Google Lyria 3", models: ["lyria-3-pro-preview", "lyria-3-clip-preview"], icon: "G" },
  poyo: { name: "PoYo", fullName: "PoYo (Suno)", models: ["v6", "v6-wild", "v6-mini", "v5.5", "v5", "v4.5", "v4", "minimax-music-2.6"], icon: "P" },
  tempolor: { name: "Tempolor", fullName: "Tempolor", models: ["tempolor-latest", "TemPolor i4", "TemPolor i3", "Eleven Music V2", "Lyria 3 Pro", "Mureka V9.5", "Mureka V9", "MiniMax 3.0"], icon: "T" },
  musicgpt: { name: "MusicGPT", fullName: "MusicGPT v6", models: ["v6"], icon: "M" },
  // MiniMax's own API is not offered here on purpose: its balance endpoint is
  // gone, this deployment generates MiniMax through PoYo (MINIMAX_USE_POYO),
  // and PoYo's MiniMax model is listed under PoYo instead.
  mureka: { name: "Mureka", fullName: "Mureka V9 (WaveSpeed)", models: ["mureka-v9"], icon: "W" },
  heartmula: { name: "HeartMuLa", fullName: "HeartMuLa (WaveSpeed)", models: ["heartmula"], icon: "H" },
  apiframe: { name: "APIFrame", fullName: "APIFrame AI", models: ["Suno (suno)", "Udio (udio)", "Mureka (mureka)", "Google Lyria 3 Pro (lyria-3-pro)", "ElevenLabs Music (elevenlabs-music)"], icon: "A" },
  apimart: { name: "APIMart", fullName: "APIMart (Suno)", models: ["v6.1", "v6.1-wild", "v6", "v6-wild", "v6-mini", "v5.5", "v5", "v4.5-all", "v4.5+", "v4.5", "v4", "v3.5"], icon: "AM" },
} as const;

export type ProviderKey = keyof typeof PROVIDERS;
export { PROVIDERS };

export interface ProviderCredits {
  lyria: string | number;
  poyo: number | null;
  tempolor: number | null;
  apiframe: number | null;
  apimart: number | null;
}

export default function ProviderModelSection({
  credits,
  selectedProviders,
  rememberProviderChoice,
  setProvider,
  setProviderModel,
  setRememberProviderChoice,
}: {
  credits: ProviderCredits;
  selectedProviders: Record<string, string>;
  rememberProviderChoice: boolean;
  setProvider: (key: string, model: string) => void;
  setProviderModel: (key: string, model: string) => void;
  setRememberProviderChoice: (v: boolean) => void;
}) {
  const t = useT();
  const activeProviderKey = Object.keys(selectedProviders)[0];

  return (
    <section className="section-card lg:sticky lg:top-0 lg:z-20 lg:bg-canvas/98 lg:backdrop-blur-sm lg:shadow-[0_8px_32px_rgba(0,0,0,0.4)]">
      <h3 className="text-sm font-semibold text-ink-muted mb-3">{t("studio.providerAndModel")}</h3>
      <div className="flex gap-2">
        <select
          value={activeProviderKey || ""}
          onChange={(e) => {
            const key = e.target.value;
            if (key) {
              setProvider(key, PROVIDERS[key as ProviderKey].models[0]);
            }
          }}
          aria-label={t("studio.selectProvider")}
          className="select-field text-sm flex-1"
        >
          <option value="" className="bg-gray-900">{t("studio.selectProviderPlaceholder")}</option>
          {Object.entries(PROVIDERS)
            .sort(([, a], [, b]) => a.fullName.localeCompare(b.fullName))
            .map(([key, val]) => (
              <option key={key} value={key} className="bg-gray-900">
                {val.fullName}
              </option>
            ))}
        </select>
        {activeProviderKey && (
          <select
            value={selectedProviders[activeProviderKey]}
            onChange={(e) => setProviderModel(activeProviderKey, e.target.value)}
            aria-label={t("studio.selectModel")}
            className="select-field text-sm flex-1"
          >
            {PROVIDERS[activeProviderKey as ProviderKey]?.models.map((model) => (
              <option key={model} value={model} className="bg-gray-900">
                {model}
              </option>
            ))}
          </select>
        )}
      </div>
      <label className="mt-2 flex items-center gap-1.5 text-xs text-ink-dim cursor-pointer select-none w-fit">
        <input
          type="checkbox"
          checked={rememberProviderChoice}
          onChange={(e) => setRememberProviderChoice(e.target.checked)}
          className="h-3.5 w-3.5 rounded border-line/20 bg-transparent accent-accent"
        />
        {t("studio.rememberChoice")}
      </label>
      {activeProviderKey && (
        <div className="mt-2 text-xs text-ink-dim">
          {(() => {
            const currentCredits = credits[activeProviderKey as keyof ProviderCredits];
            if (activeProviderKey === "lyria") return t("studio.payPerUse");
            if (activeProviderKey === "apiframe") {
              return currentCredits !== null && currentCredits !== undefined
                ? t("studio.activeConcurrentJobs", { count: currentCredits })
                : t("studio.notConfigured");
            }
            return currentCredits !== null && currentCredits !== undefined ? t("studio.creditsCount", { count: currentCredits }) : t("studio.notConfigured");
          })()}
        </div>
      )}
    </section>
  );
}
