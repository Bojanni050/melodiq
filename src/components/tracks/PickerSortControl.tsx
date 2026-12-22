"use client";

import { PICKER_SORT_OPTIONS, type PickerSortOrder } from "@/lib/picker-sort";

export default function PickerSortControl({
  value,
  onChange,
  className = "",
}: {
  value: PickerSortOrder;
  onChange: (value: PickerSortOrder) => void;
  className?: string;
}) {
  return (
    <label className={`flex items-center gap-2 text-xs text-ink-dim ${className}`}>
      <span>Sort</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as PickerSortOrder)}
        className="h-8 rounded-full border border-line bg-surface px-3 text-xs text-ink-muted outline-none focus:border-line/25"
      >
        {PICKER_SORT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
