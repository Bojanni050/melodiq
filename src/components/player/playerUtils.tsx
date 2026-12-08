"use client";

import type { Track } from "@/lib/store";
import { withCdn } from "@/lib/cdn-client";

export type AudioSource = "cache" | "s3" | "unknown";
export type AudioSourceState = "hit" | "miss" | "fallback" | "unknown";

// Public Discover tracks may not be owned by the viewer — route their media
// and side-effect calls through the public /api/discover/{id}/* endpoints
// instead of the private, ownership-gated /api/tracks/{id}/* ones. The
// discover base additionally goes through withCdn() since it's the only one
// of the two that's safe to serve from a public CDN hostname.
export function mediaBase(track: Track): string {
  return track.publicSource ? withCdn(`/api/discover/${track.id}`) : `/api/tracks/${track.id}`;
}

// Loudness normalization: bring every track to the same integrated loudness
// (LUFS) via one constant gain multiplier per track, rather than compressing
// or limiting — a single scalar applied uniformly can't change a track's
// internal dynamics, it only rebalances level between tracks. -14 LUFS
// matches the reference level Spotify/YouTube normalize to.
const TARGET_LUFS = -14;
// A measured LUFS that's wildly off (bad analysis, silence, corrupt audio)
// shouldn't be allowed to swing playback level wildly — clamp to a sane
// +/-12dB range.
const MIN_NORMALIZATION_GAIN = 10 ** (-12 / 20);
const MAX_NORMALIZATION_GAIN = 10 ** (12 / 20);

export function loudnessToGain(loudnessLufs: number | null | undefined): number {
  if (loudnessLufs == null || !Number.isFinite(loudnessLufs)) return 1;
  const gain = 10 ** ((TARGET_LUFS - loudnessLufs) / 20);
  return Math.min(MAX_NORMALIZATION_GAIN, Math.max(MIN_NORMALIZATION_GAIN, gain));
}

const loudnessCache = new Map<string, number | null>();

/** Fetches a track's measured integrated loudness (LUFS), cached in memory
 * for the lifetime of the page since it never changes once analysis has run. */
export async function getTrackLoudness(track: Track): Promise<number | null> {
  const cached = loudnessCache.get(track.id);
  if (cached !== undefined) return cached;

  try {
    const res = await fetch(`${mediaBase(track)}/loudness`);
    if (!res.ok) {
      loudnessCache.set(track.id, null);
      return null;
    }
    const data = await res.json();
    const loudness = typeof data?.loudness === "number" ? data.loudness : null;
    loudnessCache.set(track.id, loudness);
    return loudness;
  } catch {
    // Network hiccup — don't cache a transient failure, worth retrying next time.
    return null;
  }
}

// /api/tracks/[id]/stream (and its discover equivalent) is cached by the
// browser as `immutable, max-age=31536000` — correct only as long as the
// URL's identity actually tracks what audio it resolves to. Converting a
// track to OGG, replacing a section, or any other in-place audio change
// swaps which S3 key gets served without changing the track's id, so a
// browser that already cached the old response at the bare /stream URL
// would keep replaying the stale audio for up to a year. Appending a token
// derived from every field resolveTrackAudioSource() reads gives the URL a
// real identity: it changes exactly when the resolved audio would, so the
// browser fetches fresh content instead of serving what it played before.
function audioVersionToken(track: Track): string {
  const raw = [track.s3Key, track.s3KeyHd, track.s3KeyMp3, track.s3KeyOgg, track.format, track.formatHd]
    .map((v) => v ?? "")
    .join("|");
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/** True when the track has a lossless (FLAC or WAV) version in either the HD
 * slot or the primary slot. Uploaded WAV/FLAC files live in the primary slot
 * (`s3Key`) and only carry an MP3 derivative in `s3KeyMp3`, so checking the HD
 * slot alone misses exactly those tracks. */
export function trackHasLossless(track: Track | null | undefined): boolean {
  if (!track) return false;
  return Boolean(
    (track.formatHd === "flac" && track.s3KeyHd) ||
      (track.format === "flac" && track.s3Key) ||
      (track.formatHd === "wav" && track.s3KeyHd) ||
      (track.format === "wav" && track.s3Key),
  );
}

export function resolveStreamSuffix(track: Track, playHighestQuality: boolean): string {
  const v = audioVersionToken(track);

  if (!playHighestQuality) return `?v=${v}`;

  // Ask for the HD chain whenever a lossless version exists at all. The
  // server's non-HD chain is OGG -> MP3 -> FLAC -> WAV, so for a WAV/FLAC
  // upload (lossless primary key + generated MP3 derivative) requesting the
  // plain URL resolves to that MP3 first — "play highest quality" then
  // silently streamed the lossy copy.
  if (trackHasLossless(track)) return `?hd=true&v=${v}`;
  return `?v=${v}`;
}

/** Reads the format the stream endpoint actually resolved and served, so the
 * player chip reflects the delivered audio instead of re-deriving it from the
 * track row (which can disagree once a track has several derivatives). */
export function detectStreamFormat(headers: Headers): string | null {
  const explicit = (headers.get("x-melodiq-audio-format") || "").toLowerCase().trim();
  if (explicit) return explicit;

  const contentType = (headers.get("content-type") || "").toLowerCase();
  if (!contentType.startsWith("audio/")) return null;
  if (contentType.includes("flac")) return "flac";
  if (contentType.includes("wav")) return "wav";
  if (contentType.includes("ogg") || contentType.includes("vorbis")) return "ogg";
  if (contentType.includes("mpeg") || contentType.includes("mp3")) return "mp3";
  if (contentType.includes("mp4") || contentType.includes("m4a")) return "m4a";
  return null;
}

export function getPlayingFormat(track: Track | null | undefined, playHighestQuality: boolean): string {
  if (!track) return "mp3";
  if (playHighestQuality) {
    if (track.formatHd === "flac" && track.s3KeyHd) return "flac";
    if (track.format === "flac" && track.s3Key) return "flac";
    if (track.formatHd === "wav" && track.s3KeyHd) return "wav";
    if (track.format === "wav" && track.s3Key) return "wav";
    if (track.s3KeyOgg || track.format === "ogg" || track.formatHd === "ogg") return "ogg";
    if (track.s3KeyMp3 || track.format === "mp3" || track.formatHd === "mp3") return "mp3";
    return track.formatHd || track.format || "mp3";
  }
  // Default playback: OGG -> MP3 -> FLAC -> WAV
  if (track.s3KeyOgg || track.format === "ogg") return "ogg";
  if (track.s3KeyMp3 || track.format === "mp3") return "mp3";
  if (track.formatHd === "flac" || track.format === "flac") return "flac";
  if (track.formatHd === "wav" || track.format === "wav") return "wav";
  return track.format || "mp3";
}

export function AudioSourceBadge({ source }: { source: AudioSource; state: AudioSourceState }) {
  // Only show a badge when streaming (not from cache)
  if (source !== "s3") return null;

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-sky-200"
      title="Streaming from server"
    >
      <span className="text-[11px] leading-none">☁</span>
      Stream
    </span>
  );
}

declare global {
  interface Window {
    __melodiqSharedAudioElement?: HTMLAudioElement;
  }
}

export function getSharedAudioElement() {
  if (typeof window === "undefined") return null;
  if (!window.__melodiqSharedAudioElement) {
    const audio = new Audio();
    // Without this, mobile browsers fall back to their own default (which
    // varies by platform and can be as conservative as "metadata only"),
    // buffering just enough to report duration before waiting for a play
    // gesture to fetch more. "auto" tells the browser it's free to buffer
    // ahead of playback proactively, closing that data gap on flaky mobile
    // connections.
    audio.preload = "auto";
    window.__melodiqSharedAudioElement = audio;
  }
  return window.__melodiqSharedAudioElement;
}

export function formatProviderLabel(provider: string) {
  const normalized = (provider || "").toLowerCase();
  if (normalized === "poyo") return "PoYo";
  if (normalized === "tempolor") return "Tempolor";
  if (normalized === "apiframe") return "APIFrame";
  if (normalized === "musicgpt") return "MusicGPT";
  if (normalized === "melodygenie") return "Melody Genie";
  if (normalized === "mozart") return "Mozart AI";
  if (normalized === "lyria") return "Lyria";
  if (normalized === "minimax") return "MiniMax";
  if (normalized === "heartmula") return "HeartMuLa";
  if (!provider) return "";
  return provider[0].toUpperCase() + provider.slice(1);
}

export type ActionTimestampRef = { current: number };

export function allowWithDelay(ref: ActionTimestampRef, delayMs: number) {
  const now = Date.now();
  if (now - ref.current < delayMs) return false;
  ref.current = now;
  return true;
}
