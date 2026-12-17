"use client";

import ProviderAccordion from "@/components/settings/ProviderAccordion";
import type { ProviderStatus } from "@/components/settings/StatusBadge";

export default function CoverArtSection({
  values,
  onFieldChange,
  providerValue,
  onProviderChange,
}: {
  values: Record<string, string>;
  onFieldChange: (key: string, value: string) => void;
  providerValue: string;
  onProviderChange: (value: string) => void;
}) {
  const provider = providerValue || "cloudflare";
  const accountId = values.CLOUDFLARE_ACCOUNT_ID ?? "";
  const apiToken = values.CLOUDFLARE_API_TOKEN ?? "";
  const apimartKey = values.APIMART_API_KEY ?? "";
  const status: ProviderStatus =
    provider === "apimart"
      ? apimartKey
        ? "configured"
        : "not-configured"
      : accountId && apiToken
        ? "configured"
        : "not-configured";

  return (
    <ProviderAccordion title="Cover Art" description="AI-generated cover art for tracks and releases" status={status}>
      <div>
        <label className="text-sm text-ink-dim mb-1 block">Image generation provider</label>
        <select
          value={provider}
          onChange={(e) => onProviderChange(e.target.value)}
          className="select-field font-mono text-sm"
        >
          <option value="cloudflare">Cloudflare Workers AI (FLUX.2 Klein 9B)</option>
          <option value="apimart">APIMart (Z-Image Turbo)</option>
        </select>
        <p className="text-xs text-ink-dim mt-1">Generates the actual cover image from the prompt an LLM writes.</p>
      </div>
      {provider === "apimart" ? (
        <p className="text-xs text-ink-dim">
          Uses the APIMart API key from the Music providers tab · model: z-image-turbo, square 2K.
        </p>
      ) : (
        <>
          <div>
            <label className="text-sm text-ink-dim mb-1 block">Cloudflare Account ID</label>
            <input
              type="text"
              value={accountId}
              onChange={(e) => onFieldChange("CLOUDFLARE_ACCOUNT_ID", e.target.value)}
              placeholder="Your Cloudflare account ID"
              className="input-field"
            />
          </div>
          <div>
            <label className="text-sm text-ink-dim mb-1 block">Cloudflare API Token</label>
            <input
              type="password"
              value={apiToken}
              onChange={(e) => onFieldChange("CLOUDFLARE_API_TOKEN", e.target.value)}
              placeholder="Token with Workers AI access"
              className="input-field"
            />
            <p className="text-xs text-ink-dim mt-1">Create a token with Workers AI access in the Cloudflare dashboard · model: @cf/black-forest-labs/flux-2-klein-9b</p>
          </div>
        </>
      )}
    </ProviderAccordion>
  );
}
