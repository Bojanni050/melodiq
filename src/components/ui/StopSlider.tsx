"use client";

interface StopSliderProps {
  label: string;
  /** 0–100; each 25 points is one named stop. */
  value: number | null;
  /** Stop names from lowest to highest (five entries). */
  stops: readonly string[];
  onChange: (v: number) => void;
  disabled?: boolean;
}

/**
 * A slider with named stops, for providers whose influence controls are not a
 * free 1–100 range (Mozart AI's Advanced panel: loose → exact). The selected
 * stop is shown next to the label and the ends are labelled underneath, like
 * the provider's own UI.
 */
export default function StopSlider({
  label,
  value,
  stops,
  onChange,
  disabled,
}: StopSliderProps) {
  const current = value ?? 50;
  const index = Math.round(Math.min(100, Math.max(0, current)) / 25);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs text-ink-muted">{label}</label>
        <span className="text-xs font-medium text-ink-muted">{stops[index] ?? ""}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={25}
        value={current}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={stops[index]}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        className="w-full h-1.5 cursor-pointer appearance-none rounded-full bg-white/10 accent-accent disabled:opacity-50"
      />
      <div className="flex justify-between text-[10px] text-ink-dim">
        <span>{stops[0]}</span>
        <span>{stops[stops.length - 1]}</span>
      </div>
    </div>
  );
}
