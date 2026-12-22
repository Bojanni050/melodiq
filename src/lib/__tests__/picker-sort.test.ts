import { describe, expect, it } from "vitest";
import { sortPickerItems } from "@/lib/picker-sort";

const items = [
  { name: "zebra", createdAt: "2026-01-02T00:00:00.000Z" },
  { name: "Alpha", createdAt: "2026-03-01T00:00:00.000Z" },
  { name: "beta", createdAt: "2025-12-15T00:00:00.000Z" },
];

const get = {
  name: (item: (typeof items)[number]) => item.name,
  createdAt: (item: (typeof items)[number]) => item.createdAt,
};

describe("sortPickerItems", () => {
  it("sorts A–Z case-insensitively", () => {
    expect(sortPickerItems(items, "az", get).map((i) => i.name)).toEqual(["Alpha", "beta", "zebra"]);
  });

  it("sorts Z–A", () => {
    expect(sortPickerItems(items, "za", get).map((i) => i.name)).toEqual(["zebra", "beta", "Alpha"]);
  });

  it("sorts oldest first by createdAt", () => {
    expect(sortPickerItems(items, "oldest", get).map((i) => i.name)).toEqual(["beta", "zebra", "Alpha"]);
  });

  it("sorts newest first by createdAt", () => {
    expect(sortPickerItems(items, "newest", get).map((i) => i.name)).toEqual(["Alpha", "zebra", "beta"]);
  });

  it("does not mutate the input array", () => {
    const copy = [...items];
    sortPickerItems(items, "za", get);
    expect(items).toEqual(copy);
  });
});
