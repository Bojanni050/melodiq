export type AudioFormat = "mp3" | "wav" | "flac" | "ogg";

/** Formats a provider can hand us that we do not transcode ourselves. */
export type DetectedAudioFormat = AudioFormat | "m4a" | "webm";

/**
 * Detect the real format from the first bytes of a file.
 *
 * Providers lie: APIMart answers task requests with `audio/mpeg` and a URL that
 * ends in `.mp3` while the payload is a 40 MB RIFF/WAVE file. Storing that under
 * an `.mp3` key made the library's MP3 button download lossless audio with an
 * `.mp3` name, so ingestion has to trust the bytes, not the metadata.
 *
 * Returns null when the header is not a container we recognise, which lets the
 * caller fall back to the provider's (still unreliable) hint.
 */
export function detectAudioFormatFromBuffer(
  input: Buffer | Uint8Array | ArrayBuffer | null | undefined
): DetectedAudioFormat | null {
  if (!input) return null;
  const b = Buffer.isBuffer(input)
    ? input
    : input instanceof ArrayBuffer
      ? Buffer.from(input)
      : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (b.length < 12) return null;

  const ascii = (start: number, end: number) => b.toString("latin1", start, end);

  if (ascii(0, 4) === "fLaC") return "flac";
  // RIFF has a four-byte size in between, so the WAVE marker sits at offset 8.
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return "wav";
  if (ascii(0, 4) === "OggS") return "ogg";
  // MP3 either starts with an ID3 tag or straight into a frame sync. The
  // version/layer bits must not be the reserved 01 combination.
  if (ascii(0, 3) === "ID3") return "mp3";
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && ((b[1] >> 3) & 0x03) !== 0x01) return "mp3";
  // MP4/M4A/ALAC: the box size comes first, so `ftyp` sits at offset 4.
  if (ascii(4, 8) === "ftyp") return "m4a";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";

  return null;
}

/** Detect audio format from a URL or Content-Type header value */
export function detectFormatFromUrl(url: string): AudioFormat {
  const lower = url.toLowerCase().split("?")[0];
  if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "ogg";
  if (lower.endsWith(".flac")) return "flac";
  if (lower.endsWith(".wav")) return "wav";
  return "mp3";
}

export function detectFormatFromContentType(contentType: string): AudioFormat {
  const lower = contentType.toLowerCase();
  if (lower.includes("ogg") || lower.includes("vorbis")) return "ogg";
  if (lower.includes("flac")) return "flac";
  if (lower.includes("wav")) return "wav";
  return "mp3";
}

export function contentTypeForFormat(format: AudioFormat | string): string {
  const lower = (format || "").toLowerCase();
  if (lower === "ogg") return "audio/ogg";
  if (lower === "wav") return "audio/wav";
  if (lower === "flac") return "audio/flac";
  if (lower === "m4a") return "audio/mp4";
  if (lower === "webm") return "audio/webm";
  return "audio/mpeg";
}

export interface TrackAudioSourceOptions {
  hd?: boolean;
}

export interface TrackAudioFields {
  s3Key?: string | null;
  s3KeyHd?: string | null;
  s3KeyMp3?: string | null;
  s3KeyOgg?: string | null;
  format?: string | null;
  formatHd?: string | null;
}

export interface ResolvedAudioSource {
  s3Key: string;
  format: AudioFormat | string;
}

/**
 * Resolves the S3 key and audio format to play/stream for a track according to
 * MelodIQ playback priorities:
 *
 * - Standard (default non-HD) playback:
 *     1. OGG Vorbis (s3KeyOgg or format='ogg')
 *     2. MP3 (s3KeyMp3 or format='mp3')
 *     3. FLAC (formatHd='flac' or format='flac')
 *     4. WAV (formatHd='wav' or format='wav')
 *     5. s3Key fallback
 *
 * - HD (highest quality) playback:
 *     1. FLAC (formatHd='flac' or format='flac')
 *     2. WAV (formatHd='wav' or format='wav')
 *     3. OGG Vorbis (s3KeyOgg or format='ogg')
 *     4. MP3 (s3KeyMp3 or format='mp3')
 *     5. s3Key fallback
 */
export function resolveTrackAudioSource(
  track: TrackAudioFields,
  options?: TrackAudioSourceOptions
): ResolvedAudioSource | null {
  const hd = Boolean(options?.hd);

  if (hd) {
    // 1. Lossless FLAC
    if (track.formatHd === "flac" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "flac" };
    if (track.format === "flac" && track.s3Key) return { s3Key: track.s3Key, format: "flac" };

    // 2. Uncompressed WAV
    if (track.formatHd === "wav" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "wav" };
    if (track.format === "wav" && track.s3Key) return { s3Key: track.s3Key, format: "wav" };

    // 3. OGG Vorbis
    if (track.s3KeyOgg) return { s3Key: track.s3KeyOgg, format: "ogg" };
    if (track.formatHd === "ogg" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "ogg" };
    if (track.format === "ogg" && track.s3Key) return { s3Key: track.s3Key, format: "ogg" };

    // 4. MP3
    if (track.s3KeyMp3) return { s3Key: track.s3KeyMp3, format: "mp3" };
    if (track.formatHd === "mp3" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "mp3" };
    if (track.format === "mp3" && track.s3Key) return { s3Key: track.s3Key, format: "mp3" };

    if (track.s3KeyHd) return { s3Key: track.s3KeyHd, format: track.formatHd ?? "wav" };
    if (track.s3Key) return { s3Key: track.s3Key, format: track.format ?? "mp3" };
    return null;
  }

  // Default playback: OGG -> MP3 -> FLAC -> WAV
  // 1. OGG Vorbis
  if (track.s3KeyOgg) return { s3Key: track.s3KeyOgg, format: "ogg" };
  if (track.format === "ogg" && track.s3Key) return { s3Key: track.s3Key, format: "ogg" };
  if (track.formatHd === "ogg" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "ogg" };

  // 2. MP3
  if (track.s3KeyMp3) return { s3Key: track.s3KeyMp3, format: "mp3" };
  if (track.format === "mp3" && track.s3Key) return { s3Key: track.s3Key, format: "mp3" };
  if (track.formatHd === "mp3" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "mp3" };

  // 3. FLAC
  if (track.formatHd === "flac" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "flac" };
  if (track.format === "flac" && track.s3Key) return { s3Key: track.s3Key, format: "flac" };

  // 4. WAV
  if (track.formatHd === "wav" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "wav" };
  if (track.format === "wav" && track.s3Key) return { s3Key: track.s3Key, format: "wav" };

  // 5. General fallback
  if (track.s3Key) return { s3Key: track.s3Key, format: track.format ?? "mp3" };
  if (track.s3KeyHd) return { s3Key: track.s3KeyHd, format: track.formatHd ?? "wav" };

  return null;
}

/**
 * Resolves the highest quality audio source available to transcode into Ogg Vorbis.
 * Priority:
 * 1. Uncompressed WAV (highest fidelity source)
 * 2. Lossless FLAC
 * 3. MP3 (fallback if no WAV or FLAC is available)
 * 4. General fallback
 */
export function getBestSourceForOggConversion(
  track: TrackAudioFields
): ResolvedAudioSource | null {
  // 1. WAV
  if (track.formatHd === "wav" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "wav" };
  if (track.format === "wav" && track.s3Key) return { s3Key: track.s3Key, format: "wav" };
  if (track.s3KeyHd?.toLowerCase().endsWith(".wav")) return { s3Key: track.s3KeyHd, format: "wav" };
  if (track.s3Key?.toLowerCase().endsWith(".wav")) return { s3Key: track.s3Key, format: "wav" };

  // 2. FLAC
  if (track.formatHd === "flac" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "flac" };
  if (track.format === "flac" && track.s3Key) return { s3Key: track.s3Key, format: "flac" };
  if (track.s3KeyHd?.toLowerCase().endsWith(".flac")) return { s3Key: track.s3KeyHd, format: "flac" };
  if (track.s3Key?.toLowerCase().endsWith(".flac")) return { s3Key: track.s3Key, format: "flac" };

  // 3. MP3
  if (track.s3KeyMp3) return { s3Key: track.s3KeyMp3, format: "mp3" };
  if (track.format === "mp3" && track.s3Key) return { s3Key: track.s3Key, format: "mp3" };
  if (track.formatHd === "mp3" && track.s3KeyHd) return { s3Key: track.s3KeyHd, format: "mp3" };
  if (track.s3Key?.toLowerCase().endsWith(".mp3")) return { s3Key: track.s3Key, format: "mp3" };
  if (track.s3KeyHd?.toLowerCase().endsWith(".mp3")) return { s3Key: track.s3KeyHd, format: "mp3" };

  // 4. Any remaining source key (excluding already converted OGG files)
  if (track.s3KeyHd) return { s3Key: track.s3KeyHd, format: track.formatHd ?? "wav" };
  if (track.s3Key && !track.s3Key.endsWith(".ogg")) return { s3Key: track.s3Key, format: track.format ?? "mp3" };

  return null;
}

