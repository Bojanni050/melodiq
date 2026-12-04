"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { HelixTraitInput } from "@/lib/dna/helix";
import { helix3dStageHeight } from "@/lib/dna/helix3d";
import DnaHelix from "./DnaHelix";

type Props = {
  traits: HelixTraitInput[];
  categoryLabels: Record<string, string>;
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
};

const DnaHelix3D = dynamic(() => import("./DnaHelix3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center border border-white/5 bg-[#060c0b]">
      <span className="animate-pulse text-[11px] uppercase tracking-[0.18em] text-white/30">
        …
      </span>
    </div>
  ),
});

let webglSupport: boolean | null = null;

function supportsWebGL(): boolean {
  if (webglSupport !== null) return webglSupport;
  try {
    const canvas = document.createElement("canvas");
    webglSupport = Boolean(
      canvas.getContext("webgl2") ?? canvas.getContext("webgl")
    );
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}

/**
 * Chooses the renderer for the helix.
 *
 * The WebGL scene is the desktop experience; a phone gets the SVG helix, which
 * is the same shape without the cost of a second rendering context. The same
 * fallback covers reduced motion (a scene that spins and folds out is exactly
 * what that setting asks us not to do) and anything without WebGL.
 *
 * The first render is always the SVG so server and client agree; the effect
 * upgrades to 3D once the viewport and the device are known.
 */
export default function DnaHelixStage({
  traits,
  categoryLabels,
  onSelect,
  selectedKey = null,
}: Props) {
  const [use3d, setUse3d] = useState(false);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 900px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setUse3d(wide.matches && !reduced.matches && supportsWebGL());
    update();
    wide.addEventListener("change", update);
    reduced.addEventListener("change", update);
    return () => {
      wide.removeEventListener("change", update);
      reduced.removeEventListener("change", update);
    };
  }, []);

  if (use3d) {
    // Reserve the exact height the scene will take, so the lazy chunk cannot
    // collapse the section and push the cards below it down a moment later.
    const categoryCount = new Set(traits.map((trait) => trait.category)).size;
    const stageHeight = helix3dStageHeight(traits.length, Math.max(0, categoryCount - 1));
    return (
      <div style={{ height: stageHeight }}>
        <DnaHelix3D
          traits={traits}
          categoryLabels={categoryLabels}
          onSelect={onSelect}
          selectedKey={selectedKey}
        />
      </div>
    );
  }

  return (
    <DnaHelix
      traits={traits}
      categoryLabels={categoryLabels}
      onSelect={onSelect}
      selectedKey={selectedKey}
    />
  );
}
