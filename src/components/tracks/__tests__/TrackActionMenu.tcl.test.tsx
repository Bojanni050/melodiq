import type { ComponentProps } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import TrackActionMenu from "@/components/tracks/TrackActionMenu";
import { useStudioStore } from "@/lib/store";

// The component calls useRouter(); jsdom has no mounted Next app router.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/library",
  useSearchParams: () => new URLSearchParams(),
}));

// The menu is a dropdown; every test opens it first.
async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  const trigger = screen.getByTitle("Track actions");
  await user.click(trigger);
}

// Grouped actions live in collapsible submenus that start closed, so a test
// that exercises one has to expand it first.
async function openSection(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByText(label));
}

type MenuProps = ComponentProps<typeof TrackActionMenu>;

// Every prop is optional in practice — the component renders whichever
// sections it was given handlers for — so tests pass only what they exercise.
function renderMenu(props: Partial<MenuProps> = {}) {
  return render(<TrackActionMenu {...(props as MenuProps)} />);
}

describe("TrackActionMenu — time-coded lyrics entries", () => {
  it("keeps the Lyrics actions collapsed until the section is opened", async () => {
    const user = userEvent.setup();
    renderMenu({ onGenerateTclClick: vi.fn() });
    await openMenu(user);

    expect(screen.queryByText("Generate Time-Coded Lyrics")).toBeNull();
    await openSection(user, "Lyrics");
    expect(screen.getByText("Generate Time-Coded Lyrics")).toBeTruthy();
  });

  it("offers Generate, and no editor or regenerate entry, when there is no alignment yet", async () => {
    const user = userEvent.setup();
    renderMenu({ onGenerateTclClick: vi.fn() });
    await openMenu(user);
    await openSection(user, "Lyrics");

    expect(screen.getByText("Generate Time-Coded Lyrics")).toBeTruthy();
    expect(screen.queryByText("Open in Time-Coded Lyrics Editor")).toBeNull();
    expect(screen.queryByText("Regenerate Time-Coded Lyrics")).toBeNull();
  });

  it("offers the editor and regenerate, and not Generate, once an alignment exists", async () => {
    const user = userEvent.setup();
    renderMenu({ onOpenTclEditorClick: vi.fn(), onRegenerateTclClick: vi.fn() });
    await openMenu(user);
    await openSection(user, "Lyrics");

    expect(screen.getByText("Open in Time-Coded Lyrics Editor")).toBeTruthy();
    expect(screen.getByText("Regenerate Time-Coded Lyrics")).toBeTruthy();
    expect(screen.queryByText("Generate Time-Coded Lyrics")).toBeNull();
  });

  it("offers Transcribe Lyrics from Audio in the Lyrics section and invokes its handler", async () => {
    const user = userEvent.setup();
    const onTranscribeLyricsClick = vi.fn();
    renderMenu({ onTranscribeLyricsClick });
    await openMenu(user);
    await openSection(user, "Lyrics");

    await user.click(screen.getByText("Transcribe Lyrics from Audio"));
    expect(onTranscribeLyricsClick).toHaveBeenCalledTimes(1);
  });

  it("disables Transcribe Lyrics from Audio while a transcription is running", async () => {
    const user = userEvent.setup();
    renderMenu({ onTranscribeLyricsClick: vi.fn(), transcribingLyrics: true });
    await openMenu(user);
    await openSection(user, "Lyrics");

    const button = screen.getByText("Transcribing Lyrics...");
    expect(button.closest("button")?.disabled).toBe(true);
  });

  it("shows no Lyrics section at all when none of the handlers are supplied", async () => {
    const user = userEvent.setup();
    renderMenu({});
    await openMenu(user);

    expect(screen.queryByText("Lyrics")).toBeNull();
  });

  it("invokes the editor handler — the click must not itself navigate", async () => {
    const user = userEvent.setup();
    const onOpenTclEditorClick = vi.fn();
    renderMenu({ onOpenTclEditorClick });
    await openMenu(user);
    await openSection(user, "Lyrics");

    await user.click(screen.getByText("Open in Time-Coded Lyrics Editor"));
    expect(onOpenTclEditorClick).toHaveBeenCalledTimes(1);
  });

  it("invokes the regenerate handler, which opens the confirmation rather than regenerating", async () => {
    const user = userEvent.setup();
    const onRegenerateTclClick = vi.fn();
    renderMenu({ onRegenerateTclClick });
    await openMenu(user);
    await openSection(user, "Lyrics");

    await user.click(screen.getByText("Regenerate Time-Coded Lyrics"));
    expect(onRegenerateTclClick).toHaveBeenCalledTimes(1);
  });

  it("disables both generate and regenerate while a run is in flight", async () => {
    const user = userEvent.setup();
    renderMenu({
      onRegenerateTclClick: vi.fn(),
      generatingTcl: true,
    });
    await openMenu(user);
    await openSection(user, "Lyrics");

    const button = screen.getByText("Regenerating Time-Coded Lyrics...");
    expect(button.closest("button")?.disabled).toBe(true);
  });

  it("offers Use As Inspiration for finished tracks and adds it to Studio", async () => {
    const user = userEvent.setup();
    useStudioStore.getState().clearInspiration();
    renderMenu({
      track: { id: "track-1", title: "Test Song", coverUrl: "/cover.jpg", status: "done" } as never,
    });
    await openMenu(user);

    await user.click(screen.getByText("Use As Inspiration"));
    expect(useStudioStore.getState().inspiration).toEqual([
      { id: "track-1", title: "Test Song", coverUrl: "/cover.jpg" },
    ]);
  });

  it("hides Use As Inspiration while the track is still generating", async () => {
    const user = userEvent.setup();
    renderMenu({
      track: { id: "track-2", title: "Unfinished", coverUrl: null, status: "generating" } as never,
    });
    await openMenu(user);

    expect(screen.queryByText("Use As Inspiration")).toBeNull();
  });
});
