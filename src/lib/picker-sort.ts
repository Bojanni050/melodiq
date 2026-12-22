export type PickerSortOrder = "az" | "za" | "oldest" | "newest";

export const PICKER_SORT_OPTIONS: { value: PickerSortOrder; label: string }[] = [
  { value: "az", label: "A–Z" },
  { value: "za", label: "Z–A" },
  { value: "oldest", label: "Oldest first" },
  { value: "newest", label: "Newest first" },
];

const nameCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/**
 * Sorts playlist/release picker rows. Name orders use a case-insensitive,
 * numeric-aware collator; date orders use `createdAt` (missing dates sink to
 * the bottom in newest-first and the top in oldest-first, i.e. treated as 0).
 */
export function sortPickerItems<T>(
  items: T[],
  order: PickerSortOrder,
  get: {
    name: (item: T) => string;
    createdAt: (item: T) => string | null | undefined;
  }
): T[] {
  const sorted = [...items];
  sorted.sort((a, b) => {
    if (order === "az" || order === "za") {
      const diff = nameCollator.compare(get.name(a) ?? "", get.name(b) ?? "");
      return order === "za" ? -diff : diff;
    }
    const ta = Date.parse(get.createdAt(a) ?? "") || 0;
    const tb = Date.parse(get.createdAt(b) ?? "") || 0;
    return order === "oldest" ? ta - tb : tb - ta;
  });
  return sorted;
}
