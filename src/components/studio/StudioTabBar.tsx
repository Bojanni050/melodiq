"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import { useT } from "@/hooks/useT";

const SEGMENTED_BUTTON_BASE = " px-3 py-1.5 text-sm font-medium transition";
const SEGMENTED_BUTTON_ACTIVE = "bg-accent text-ink";
const SEGMENTED_BUTTON_INACTIVE = "text-ink/65 hover:bg-white/10 hover:text-ink";

interface StudioTabBarProps {
  activeTab: "workspaces" | "recent";
  onTabChange: (tab: "workspaces" | "recent") => void;
  /** Right-aligned slot next to the tabs (e.g. the file-cover entry point). */
  action?: ReactNode;
}

export default function StudioTabBar({ activeTab, onTabChange, action }: StudioTabBarProps) {
  const t = useT();
  return (
    <div className="flex items-center gap-1 mb-3">
      <div className="flex items-center gap-1 border border-line bg-white/5 p-1 w-fit">
        <button
          type="button"
          onClick={() => onTabChange("recent")}
          className={clsx(
            SEGMENTED_BUTTON_BASE,
            activeTab === "recent" ? SEGMENTED_BUTTON_ACTIVE : SEGMENTED_BUTTON_INACTIVE
          )}
        >
          {t("studio.recentTracks")}
        </button>
        <button
          type="button"
          onClick={() => onTabChange("workspaces")}
          className={clsx(
            SEGMENTED_BUTTON_BASE,
            activeTab === "workspaces" ? SEGMENTED_BUTTON_ACTIVE : SEGMENTED_BUTTON_INACTIVE
          )}
        >
          {t("nav.workspaces")}
        </button>
      </div>
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}
