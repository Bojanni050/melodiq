"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { formatDuration } from "@/lib/track-utils";
import { useLocaleStore, usePlayerStore } from "@/lib/store";
import { withCdn } from "@/lib/cdn-client";
import { useJumpToCurrentTrack } from "@/hooks/useJumpToCurrentTrack";
import JumpToCurrentTrackButton from "@/components/tracks/JumpToCurrentTrackButton";
import TrackDetail, { type TrackDetailTrack } from "@/components/TrackDetail";
import ResizablePanel from "@/components/studio/ResizablePanel";
import { useTrackDetailsPanel } from "@/hooks/useTrackDetailsPanel";

export interface PublicArtistTrack {
  id: string;
  title: string;
  coverUrl: string | null;
  duration: number | null;
  plays: number;
  year: number;
}

export interface PublicArtist {
  id: string;
  name: string;
  bio: string | null;
  /** Dutch bio; falls back to `bio` when empty (and vice versa). */
  bioNl?: string | null;
  /** Short hero one-liner under the artist name. When empty the hero falls
   *  back to the first paragraph of the long bio. */
  bioShort?: string | null;
  bioShortNl?: string | null;
  genres: string[];
  stats: { tracks: number; totalPlays: number; sinceYear: number };
  /** Round artist portrait. Null when neither the page nor the account has one. */
  imageUrl: string | null;
  /** Full-bleed background. Falls back to the first track's cover server-side. */
  heroUrl: string | null;
  /** Gallery photo URLs in display order. Absent or empty hides the section. */
  gallery?: string[];
}

interface Props {
  artist: PublicArtist | null;
  tracks: PublicArtistTrack[];
  loading: boolean;
  notFound: boolean;
}

const NAV_LINKS = ["Bio", "Music", "Photos"];

function formatPlays(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
  return String(n);
}

/** Shape of GET /api/discover/[trackId] — the public single-track endpoint
 *  the details panel hydrates from (the artist list payloads deliberately
 *  omit lyrics/prompt; see the /api/artist and /api/discover/artist routes). */
interface DiscoverTrackDetailResponse {
  track?: {
    id: string;
    title: string | null;
    artistName?: string | null;
    writerName?: string | null;
    composerName?: string | null;
    coverUrl?: string | null;
    hasCoverProxy?: boolean;
    duration?: number | null;
    instrumental?: boolean | null;
    publishDate?: string | null;
    lyrics?: string | null;
    lyricsTimestamps?: string | null;
    prompt?: string | null;
    language?: string | null;
  } | null;
}

/**
 * Thin artist-list track -> the shape the shared TrackDetail sidebar expects.
 * Same mapping the discover/track page uses for its public tracks; lyrics and
 * prompt stay empty until fetchTrackDetail hydrates them on first click.
 */
function mapArtistTrackToDetail(track: PublicArtistTrack, artistName: string | null): TrackDetailTrack {
  return {
    id: track.id,
    title: track.title,
    provider: "discover",
    providerModel: "discover",
    prompt: "",
    lyrics: null,
    status: "done",
    audioUrl: null,
    audioUrlHd: null,
    format: null,
    formatHd: null,
    duration: track.duration,
    createdAt: new Date().toISOString(),
    error: null,
    s3KeyHd: null,
    coverUrl: track.coverUrl ?? withCdn(`/api/discover/${track.id}/cover`),
    s3KeyCover: null,
    artistName,
    instrumental: false,
  };
}

/**
 * The public artist page, shared by /discover/artist/[userId] (one page per
 * account, every published track) and /artist/[slug] (one page per artist alias,
 * only the tracks credited to that name). Both routes fetch a PublicArtist and
 * hand it in here, so the two pages can never drift apart visually.
 *
 * Styling is on the shared editorial token layer (bg-canvas / text-ink /
 * border-line / bg-accent / font-display / font-body / font-mono) — see the
 * @theme block in globals.css. The only inline art-direction left is the hero
 * overlay gradient and the fluid clamp() type sizes.
 */
export default function ArtistPublicPage({ artist, tracks, loading, notFound }: Props) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // Images open in the lightbox (the gallery, or just the portrait) and which
  // one is on display. Null when closed.
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  const router = useRouter();

  function handleBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/discover");
    }
  }

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const globalIsPlaying = usePlayerStore((s) => s.isPlaying);
  const setGlobalIsPlaying = usePlayerStore((s) => s.setIsPlaying);
  const playTrackFromGesture = usePlayerStore((s) => s.playTrackFromGesture);
  const locale = useLocaleStore((s) => s.locale);

  const trackIds = useMemo(() => tracks.map((t) => t.id), [tracks]);
  const { showJumpToCurrentTrack, jumpToCurrentTrack } = useJumpToCurrentTrack(trackIds);

  // Right-hand Track Details sidebar, same wiring as every other page
  // (ResizablePanel + useTrackDetailsPanel). The artist list payloads omit
  // lyrics/prompt, so a clicked track hydrates lazily from the public
  // single-track endpoint; the overrides live in the very list fed to the
  // hook so its now-playing sync resolves to the enriched version instead
  // of reverting to the thin mapping above.
  const rightPanelWidth = usePlayerStore((s) => s.rightPanelWidth);
  const setRightPanelWidth = usePlayerStore((s) => s.setRightPanelWidth);
  const [detailOverrides, setDetailOverrides] = useState<Record<string, Partial<TrackDetailTrack>>>({});
  const fetchedDetailIds = useRef<Set<string>>(new Set());

  const detailTracks = useMemo<TrackDetailTrack[]>(
    () =>
      tracks.map((t) => ({
        ...mapArtistTrackToDetail(t, artist?.name ?? null),
        ...detailOverrides[t.id],
      })),
    [tracks, detailOverrides, artist?.name]
  );

  const { selectedTrack, showTrackDetailsPanel, openTrackDetails, closeTrackDetails } =
    useTrackDetailsPanel<TrackDetailTrack>(detailTracks);

  useEffect(() => {
    document.documentElement.style.setProperty("--right-panel-width", `${rightPanelWidth}px`);
  }, [rightPanelWidth]);

  async function fetchTrackDetail(track: PublicArtistTrack) {
    if (fetchedDetailIds.current.has(track.id)) return;
    fetchedDetailIds.current.add(track.id);
    try {
      const res = await fetch(`/api/discover/${track.id}`);
      if (!res.ok) throw new Error(`detail fetch failed: ${res.status}`);
      const data = (await res.json()) as DiscoverTrackDetailResponse;
      const detail = data.track;
      if (!detail) throw new Error("detail fetch returned no track");
      setDetailOverrides((prev) => ({
        ...prev,
        [track.id]: {
          title: detail.title,
          prompt: detail.prompt ?? "",
          lyrics: detail.lyrics ?? null,
          lyricsTimestamps: detail.lyricsTimestamps ?? null,
          language: detail.language ?? null,
          duration: detail.duration ?? track.duration,
          createdAt: detail.publishDate ?? new Date().toISOString(),
          coverUrl:
            detail.coverUrl ||
            (detail.hasCoverProxy ? withCdn(`/api/discover/${track.id}/cover`) : track.coverUrl),
          artistName: detail.artistName ?? artist?.name ?? null,
          composerName: detail.composerName ?? null,
          writerName: detail.writerName ?? null,
          instrumental: detail.instrumental ?? false,
        },
      }));
    } catch {
      // Keep the thin mapping — the panel still shows title/cover/duration,
      // and the next click may retry the hydration.
      fetchedDetailIds.current.delete(track.id);
    }
  }

  // Prefer the visitor's language, fall back to the other one.
  const localizedBio = locale === "nl"
    ? (artist?.bioNl?.trim() || artist?.bio || "")
    : (artist?.bio?.trim() || artist?.bioNl || "");

  const localizedShortBio = locale === "nl"
    ? (artist?.bioShortNl?.trim() || artist?.bioShort?.trim() || "")
    : (artist?.bioShort?.trim() || artist?.bioShortNl?.trim() || "");

  const bioParagraphs = localizedBio
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Queue/auto-advance context for this artist's track list, in display order.
  // Shared by the row click and the details-panel play button so both fill the
  // queue with the remaining artist tracks (matching the discover release page).
  function buildPlayContext() {
    return detailTracks.map((track) => ({
      id: track.id,
      title: track.title ?? "",
      provider: track.provider,
      providerModel: track.providerModel,
      prompt: track.prompt,
      status: track.status,
      audioUrl: track.audioUrl,
      audioUrlHd: track.audioUrlHd,
      format: track.format,
      formatHd: track.formatHd,
      s3Key: null,
      s3KeyHd: track.s3KeyHd,
      duration: track.duration,
      lyrics: track.lyrics,
      lyricsTimestamps: track.lyricsTimestamps,
      createdAt: track.createdAt,
      error: track.error,
      coverUrl: track.coverUrl ?? null,
      s3KeyCover: track.s3KeyCover ?? null,
      rating: track.rating ?? null,
      artistName: track.artistName ?? null,
      publicSource: true,
    }));
  }

  function handleTrackClick(track: PublicArtistTrack) {
    const detail =
      detailTracks.find((t) => t.id === track.id) ?? mapArtistTrackToDetail(track, artist?.name ?? null);
    openTrackDetails(detail);
    void fetchTrackDetail(track);
    if (currentTrack?.id === track.id) {
      setGlobalIsPlaying(!globalIsPlaying);
      return;
    }

    const player = usePlayerStore.getState();
    const playContext = buildPlayContext();
    player.setPlayContext(playContext);
    if (player.autoPlayNext) {
      const index = playContext.findIndex((t) => t.id === track.id);
      if (index >= 0) player.setQueue(playContext.slice(index + 1));
    }

    playTrackFromGesture({
      id: track.id,
      title: track.title,
      provider: "discover",
      providerModel: "discover",
      prompt: "",
      status: "done",
      audioUrl: null,
      audioUrlHd: null,
      s3Key: null,
      s3KeyHd: null,
      format: null,
      formatHd: null,
      duration: track.duration,
      lyrics: null,
      createdAt: new Date().toISOString(),
      error: null,
      coverUrl: track.coverUrl ?? withCdn(`/api/discover/${track.id}/cover`),
      s3KeyCover: null,
      artistName: artist?.name ?? null,
      instrumental: false,
      publicSource: true,
    });
  }

  // Play pressed inside the details panel: same play-context wiring as the
  // discover/release page, so the sidebar queue tab and auto-advance follow
  // this artist's track order.
  function handleDetailPlay(url: string) {
    if (!selectedTrack) return;

    const player = usePlayerStore.getState();
    const playContext = buildPlayContext();

    player.setPlayContext(playContext);

    if (player.autoPlayNext) {
      const index = playContext.findIndex((track) => track.id === selectedTrack.id);
      if (index >= 0) {
        player.setQueue(playContext.slice(index + 1));
      }
    }

    player.playTrackFromGesture({
      id: selectedTrack.id,
      title: selectedTrack.title ?? "",
      provider: selectedTrack.provider,
      providerModel: selectedTrack.providerModel,
      prompt: selectedTrack.prompt,
      status: selectedTrack.status,
      audioUrl: url || null,
      audioUrlHd: selectedTrack.audioUrlHd,
      format: selectedTrack.format,
      formatHd: selectedTrack.formatHd,
      s3Key: null,
      s3KeyHd: selectedTrack.s3KeyHd,
      duration: selectedTrack.duration,
      lyrics: selectedTrack.lyrics,
      lyricsTimestamps: selectedTrack.lyricsTimestamps,
      createdAt: selectedTrack.createdAt,
      error: selectedTrack.error,
      coverUrl: selectedTrack.coverUrl ?? null,
      s3KeyCover: selectedTrack.s3KeyCover ?? null,
      rating: selectedTrack.rating ?? null,
      artistName: selectedTrack.artistName ?? null,
      publicSource: true,
    });
  }

  function handleDownloadTrack(url: string, hd: boolean) {
    const a = document.createElement("a");
    a.href = url;
    const fmt = hd
      ? selectedTrack?.formatHd ?? selectedTrack?.format ?? "mp3"
      : selectedTrack?.format ?? "mp3";
    a.download = `${selectedTrack?.title || "track"}${hd ? "_hd" : ""}.${fmt}`;
    a.click();
  }

  const gallery = artist?.gallery ?? [];

  // Keyboard control for the lightbox; only attached while it is open.
  const lightboxCount = lightbox?.images.length ?? 0;
  useEffect(() => {
    if (!lightboxCount) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setLightbox(null);
      else if (e.key === "ArrowRight") {
        setLightbox((current) => (current ? { ...current, index: (current.index + 1) % lightboxCount } : current));
      } else if (e.key === "ArrowLeft") {
        setLightbox((current) => (current ? { ...current, index: (current.index - 1 + lightboxCount) % lightboxCount } : current));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxCount]);

  if (loading) {
    return <div className="min-h-screen bg-canvas" />;
  }

  if (notFound || !artist) {
    return (
      <div className="min-h-screen bg-canvas font-body text-ink">
        <div className="flex h-screen items-center justify-center">
          <p className="text-ink-dim">Artist not found.</p>
        </div>
      </div>
    );
  }

  const hero = artist.heroUrl;
  const portrait = artist.imageUrl;
  const memberOf = artist.stats.sinceYear ? `Solo Artist · Est. ${artist.stats.sinceYear}` : "Solo Artist";

  return (
    <div className="bg-canvas font-body text-ink antialiased flex h-[calc(100vh-var(--player-height)-var(--non-admin-header-height,0px))] overflow-hidden">
      <main className="min-w-0 flex-1 overflow-y-auto">
      {/* Hero */}
      <section className="relative flex min-h-full flex-col">
        {hero && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={hero}
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-top brightness-[0.28] contrast-[1.1]"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(to bottom, transparent 40%, var(--mq-canvas) 100%), linear-gradient(to right, var(--mq-canvas) 0%, transparent 40%)",
          }}
        />

        <nav className="relative z-[1] flex items-center justify-between border-b border-line px-6 py-7 sm:px-12">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Back"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-ink/25 bg-black/40 p-0 text-ink transition-colors hover:bg-black/60"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 12H5" />
                <path d="M12 19l-7-7 7-7" />
              </svg>
            </button>
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-dim">
              Official
            </span>
          </div>
          <div className="flex gap-8">
            {NAV_LINKS.map((link) => (
              <a
                key={link}
                href={link === "Bio" ? "#bio" : "#tracks"}
                className="font-body text-[13px] font-medium text-ink-dim no-underline transition-colors hover:text-ink"
              >
                {link}
              </a>
            ))}
          </div>
        </nav>

        <div className="relative z-[1] flex flex-1 items-end px-6 pb-20 sm:px-12">
          <div className="max-w-[620px]">
            {portrait && (
              // The portrait doubles as entry point to the lightbox; same
              // overlay the gallery uses, so there is one viewer to maintain.
              <button
                type="button"
                onClick={() => setLightbox({ images: [portrait], index: 0 })}
                aria-label={`${artist.name} portrait`}
                className="mb-7 block h-48 w-48 cursor-pointer overflow-hidden rounded-full border border-line-strong bg-surface p-0 transition-transform duration-300 hover:scale-[1.02]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={portrait}
                  alt={artist.name}
                  className="h-full w-full object-cover"
                />
              </button>
            )}
            <div className="mb-6 flex items-center gap-3">
              <span className="inline-block h-px w-7 bg-accent" />
              <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-accent">
                {memberOf}
              </span>
            </div>
            <h1 className="font-display text-[clamp(48px,10vw,128px)] font-black leading-[0.88] text-ink">
              {artist.name}
            </h1>
            {(localizedShortBio || bioParagraphs[0]) && (
              <p className="mt-6 max-w-[420px] font-body text-lg font-light text-ink-muted">
                {localizedShortBio || bioParagraphs[0]}
              </p>
            )}
            <div className="mt-10 flex gap-4">
              <a href="#tracks" className="mq-btn mq-btn-primary no-underline">
                Stream Now
              </a>
              <a href="#bio" className="mq-btn mq-btn-ghost no-underline">
                About
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Bio */}
      {bioParagraphs.length > 0 && (
        <section
          id="bio"
          className="mx-auto grid max-w-[1100px] grid-cols-1 gap-12 border-t border-line px-6 py-20 md:grid-cols-[1fr_1.6fr] md:px-12 md:py-28"
        >
          <div>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-dim">
              Biography
            </span>
            <div className="mt-5 grid grid-cols-3 gap-0 border-t border-line pt-5">
              {[
                [String(artist.stats.tracks), "Tracks"],
                [formatPlays(artist.stats.totalPlays), "Plays"],
                [artist.stats.sinceYear ? String(artist.stats.sinceYear) : "—", "Since"],
              ].map(([value, label]) => (
                <div key={label}>
                  <div className="font-display text-[28px] font-bold text-ink">{value}</div>
                  <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-dim">
                    {label}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            {bioParagraphs.map((paragraph, index) => {
              const isLast = index === bioParagraphs.length - 1 && bioParagraphs.length > 1;
              return (
                <p
                  key={index}
                  className={`mb-5 font-body text-base font-light leading-[1.7] ${
                    isLast ? "italic text-ink-dim" : "text-ink-muted"
                  }`}
                >
                  {paragraph}
                </p>
              );
            })}

            {artist.genres.length > 0 && (
              <div className="mt-6 flex flex-wrap gap-2.5">
                {artist.genres.map((genre) => (
                  <span
                    key={genre}
                    className="border border-line px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Tracks */}
      <section id="tracks" className="border-t border-line px-6 pb-24 pt-12">
        <div className="mx-auto max-w-[1100px]">
          <div className="mb-8 flex items-baseline justify-between">
            <h2 className="font-display text-[clamp(32px,5vw,64px)] font-black text-ink">
              Tracks
            </h2>
            <span className="font-mono text-[11px] text-ink-dim">
              {tracks.length} {tracks.length === 1 ? "Song" : "Songs"}
            </span>
          </div>

          {tracks.length === 0 ? (
            <p className="font-body text-ink-dim">No published tracks yet.</p>
          ) : (
            <>
              <div className="grid grid-cols-[40px_1fr_80px_80px_60px] gap-3 border-b border-line px-3 pb-3 font-mono text-[10px] uppercase tracking-[0.1em] text-ink-dim">
                <span>#</span>
                <span>Title</span>
                <span className="text-right">Plays</span>
                <span className="text-right">Year</span>
                <span className="text-right">Time</span>
              </div>

              {tracks.map((track, index) => {
                const isCurrent = currentTrack?.id === track.id;
                const isPlaying = isCurrent && globalIsPlaying;
                const isHovered = hoveredId === track.id;

                return (
                  <div
                    key={track.id}
                    data-track-id={track.id}
                    onMouseEnter={() => setHoveredId(track.id)}
                    onMouseLeave={() => setHoveredId((id) => (id === track.id ? null : id))}
                    onClick={() => handleTrackClick(track)}
                    className={`grid cursor-pointer grid-cols-[40px_1fr_80px_80px_60px] items-center gap-3 px-3 py-3.5 ${
                      isHovered ? "bg-surface" : ""
                    }`}
                  >
                    <span className={`font-mono text-xs ${isPlaying ? "text-accent" : "text-ink-dim"}`}>
                      {isPlaying ? (
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                          <rect x="2" y="1" width="3" height="10" />
                          <rect x="7" y="1" width="3" height="10" />
                        </svg>
                      ) : isHovered ? (
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" className="text-ink">
                          <polygon points="2,1 11,6 2,11" />
                        </svg>
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span
                      className={`truncate font-body text-[15px] ${
                        isPlaying ? "font-semibold text-accent" : "text-ink"
                      }`}
                    >
                      {track.title}
                    </span>
                    <span className="text-right font-mono text-[11px] text-ink-dim">
                      {formatPlays(track.plays)}
                    </span>
                    <span className="text-right font-mono text-[11px] text-ink-dim">
                      {track.year}
                    </span>
                    <span className="text-right font-mono text-[11px] text-ink-dim">
                      {formatDuration(track.duration)}
                    </span>
                  </div>
                );
              })}
            </>
          )}

          {showJumpToCurrentTrack && (
            <div className="pointer-events-none sticky bottom-24 z-40 flex justify-end">
              <JumpToCurrentTrackButton floating onClick={jumpToCurrentTrack} />
            </div>
          )}
        </div>
      </section>

      {/* Photo gallery */}
      {gallery.length > 0 && (
        <section id="photos" className="border-t border-line px-6 pb-24 pt-12">
          <div className="mx-auto max-w-[1100px]">
            <div className="mb-8 flex items-baseline justify-between">
              <h2 className="font-display text-[clamp(32px,5vw,64px)] font-black text-ink">
                Photos
              </h2>
              <span className="font-mono text-[11px] text-ink-dim">{gallery.length}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {gallery.map((src, index) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setLightbox({ images: gallery, index })}
                  aria-label={`${artist.name} photo ${index + 1}`}
                  className="group aspect-square cursor-pointer overflow-hidden border border-line bg-surface p-0"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={src}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {lightbox && lightbox.images[lightbox.index] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${artist.name} image`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/95 p-4"
          onClick={() => setLightbox(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightbox.images[lightbox.index]}
            alt=""
            className="max-h-full max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close"
            className="absolute right-4 top-4 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-canvas/70 p-0 text-ink"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M3 3l10 10M13 3L3 13" />
            </svg>
          </button>
          {lightbox.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((current) =>
                    current
                      ? { ...current, index: (current.index - 1 + current.images.length) % current.images.length }
                      : current
                  );
                }}
                aria-label="Previous photo"
                className="absolute left-4 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-canvas/70 p-0 text-ink"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 3L5 8l5 5" />
                </svg>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((current) =>
                    current
                      ? { ...current, index: (current.index + 1) % current.images.length }
                      : current
                  );
                }}
                aria-label="Next photo"
                className="absolute right-4 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-canvas/70 p-0 text-ink"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 3l5 5-5 5" />
                </svg>
              </button>
            </>
          )}
        </div>
      )}

      {/* Footer */}
      <footer className="flex items-center justify-between border-t border-line px-6 py-8 sm:px-12">
        <span className="font-display text-lg font-black text-line-strong">
          {artist.name}
        </span>
        <span className="font-mono text-[11px] text-ink-dim">
          © {new Date().getFullYear()} · All Rights Reserved
        </span>
      </footer>
      </main>

      <ResizablePanel
        show={showTrackDetailsPanel && Boolean(selectedTrack) && trackIds.includes(selectedTrack?.id ?? "")}
        width={rightPanelWidth}
        setWidth={setRightPanelWidth}
      >
        <div className="h-full overflow-y-auto pb-4">
          {selectedTrack && (
            <TrackDetail
              mode="sidebar"
              readOnly
              track={selectedTrack}
              onClose={closeTrackDetails}
              onPlay={handleDetailPlay}
              onDownload={handleDownloadTrack}
            />
          )}
        </div>
      </ResizablePanel>
    </div>
  );
}
