"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import ArtistLink from "@/components/artist/ArtistLink";
import { useReleaseStore, useSidebarStore } from "@/lib/store";
import { stripVariantSuffix } from "@/lib/track-title";
import { useT } from "@/hooks/useT";

type SortBy = "recent" | "title";

export default function AlbumsPage() {
  const router = useRouter();
  const t = useT();
  const sidebarCollapsed = useSidebarStore((s) => s.collapsed);
  const isQHD = useSidebarStore((s) => s.isQHD);
  const isDesktop = useSidebarStore((s) => s.isDesktop);
  const { releases, loadReleases } = useReleaseStore();

  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("recent");

  const SORT_OPTIONS: { value: SortBy; label: string }[] = [
    { value: "recent", label: t("albums.sortRecent") },
    { value: "title", label: t("albums.sortTitle") },
  ];

  useEffect(() => {
    let cancelled = false;
    loadReleases().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [loadReleases]);

  // Albums are just releases of type "album" — the release detail page already
  // has every editing tool (details, order, covers), so this page only filters.
  const albums = useMemo(() => releases.filter((r) => r.type === "album"), [releases]);

  const visibleAlbums = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? albums.filter(
          (release) =>
            release.title.toLowerCase().includes(needle) ||
            (release.artistName ?? "").toLowerCase().includes(needle)
        )
      : albums;

    return [...filtered].sort((a, b) => {
      if (sortBy === "title") return a.title.localeCompare(b.title);
      const aTime = new Date(a.updatedAt ?? a.createdAt).getTime();
      const bTime = new Date(b.updatedAt ?? b.createdAt).getTime();
      return bTime - aTime;
    });
  }, [albums, query, sortBy]);

  function openAlbum(releaseId: string) {
    router.push(`/releases/${releaseId}`);
  }

  return (
    <div className="h-screen bg-canvas overflow-hidden text-ink">
      <Sidebar credits={null} />

      <div
        className="h-[calc(100vh-var(--player-height))] flex"
        style={{ marginLeft: !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-collapsed)" : isQHD ? "var(--sidebar-width-qhd)" : "var(--sidebar-width)" }}
      >
        <main className="relative z-10 min-w-0 flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 pt-18.25 lg:pt-5">
          <div className="max-w-400 mx-auto space-y-6">
            <section className="px-1 py-2 sm:px-2">
              <div className="flex flex-col gap-2">
                <p className="text-xs uppercase tracking-[0.28em] text-ink-dim">{t("albums.tagline")}</p>
                <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">{t("albums.title")}</h1>
                <p className="max-w-2xl text-sm sm:text-base text-ink-muted">
                  {t("albums.description")}
                </p>
              </div>
            </section>

            <section className="space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="rounded-full border border-line bg-white/5 px-3 py-1 text-xs text-ink-muted">
                  {t("albums.countLabel", { count: albums.length })}
                </div>

                <div className="relative">
                  <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <circle cx="11" cy="11" r="7" strokeWidth={1.8} />
                    <path strokeLinecap="round" strokeWidth={1.8} d="M20 20l-3.5-3.5" />
                  </svg>
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
                    placeholder={t("albums.searchPlaceholder")}
                    className="h-9 w-56 rounded-full border border-line bg-white/5 pl-9 pr-8 text-sm text-ink placeholder:text-ink-dim outline-none transition-colors focus:border-line/40 hover:bg-white/10"
                    aria-label={t("albums.searchPlaceholder")}
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-dim transition-colors hover:bg-white/10 hover:text-ink"
                      aria-label={t("common.cancel")}
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </button>
                  )}
                </div>

                <div className="relative">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortBy)}
                    className="appearance-none rounded-full border border-line bg-white/5 py-1.5 pl-3.5 pr-8 text-sm font-medium text-ink-muted outline-none transition-colors hover:bg-white/10"
                    aria-label={t("albums.sortAlbums")}
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value} className="bg-surface">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <svg className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </div>

              {loading ? (
                <div className="border border-line bg-white/5 p-8 text-sm text-ink-muted">{t("albums.loading")}</div>
              ) : albums.length === 0 ? (
                <div className="border border-dashed border-line bg-white/3 p-8 text-sm text-ink/55">
                  {t("albums.empty")}
                </div>
              ) : visibleAlbums.length === 0 ? (
                <div className="border border-dashed border-line bg-white/3 p-8 text-sm text-ink/55">
                  {t("albums.noMatches")}
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {visibleAlbums.map((release) => (
                    <article
                      key={release.id}
                      className="group overflow-hidden rounded-[26px] border border-line bg-surface shadow-[0_18px_60px_rgba(0,0,0,0.25)]"
                    >
                      <button type="button" onClick={() => openAlbum(release.id)} className="block w-full text-left">
                        <div className="relative aspect-4/3 overflow-hidden bg-linear-135 from-[#1d2333] to-[#0f121a]">
                          {release.coverUrl ? (
                            <img
                              src={release.coverUrl}
                              alt={release.title}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <svg className="h-14 w-14 text-ink-dim" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <circle cx="12" cy="12" r="9" strokeWidth={1.2} />
                                <circle cx="12" cy="12" r="3" strokeWidth={1.2} />
                              </svg>
                            </div>
                          )}
                          <div className="absolute inset-0 bg-linear-to-t from-black/65 via-transparent to-black/10" />
                          <span className="absolute left-4 top-4 rounded-full bg-black/60 px-2.5 py-1 text-[11px] uppercase tracking-wide text-ink-muted backdrop-blur-sm">
                            Album
                          </span>
                          {!release.isPublic && (
                            <span className="absolute right-4 top-4 rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-ink-muted backdrop-blur-sm">
                              {t("albums.unpublished")}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1.5 px-4 pb-3 pt-4">
                          <div className="flex items-center gap-1.5">
                            {release.isPublic && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#db2777]" />}
                            <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
                              {stripVariantSuffix(release.title)}
                            </h2>
                          </div>
                          <ArtistLink name={release.artistName} className="font-medium hover:underline" />
                          <p className="text-sm text-ink/75">
                            {release.tracks.length} {t("releases.tracks")}
                            {release.kind ? ` · ${release.kind}` : ""}
                          </p>
                        </div>
                      </button>

                      <div className="px-4 py-3">
                        <button type="button" onClick={() => openAlbum(release.id)} className="text-sm text-ink-muted transition-colors hover:text-ink">
                          {t("albums.openAlbum")}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
