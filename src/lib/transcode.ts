import ffmpegStatic from "ffmpeg-static";
import { execFileSync, spawn } from "child_process";
import { Readable } from "stream";

export function resolveFfmpegPath(): string | null {
  // 1. Explicit override via env var
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;

  // 2. System ffmpeg (works when ffmpeg is installed on the server)
  try {
    const whichCmd = process.platform === "win32" ? "where" : "which";
    const result = execFileSync(whichCmd, ["ffmpeg"], { encoding: "utf-8" }).trim();
    const firstLine = result.split(/\r?\n/)[0].trim();
    if (firstLine) return firstLine;
  } catch {}

  // 3. ffmpeg-static bundled binary — verify it actually exists before trusting it
  if (ffmpegStatic) {
    try {
      execFileSync(ffmpegStatic, ["-version"], { stdio: "ignore" });
      return ffmpegStatic;
    } catch {}
  }

  return null;
}

export interface Mp3TranscodeOptions {
  /** Output channel count. Mono halves the payload at the same bitrate. */
  channels?: 1 | 2;
  /** Output sample rate in Hz (default 44100). */
  sampleRate?: number;
  /**
   * Drop everything before this offset, in seconds. Applied while decoding,
   * so it works on a piped input that cannot be seeked.
   */
  startSeconds?: number;
  /** Encode at most this many seconds, starting at `startSeconds`. */
  maxSeconds?: number;
}

/**
 * Transcode any audio buffer to MP3 using ffmpeg.
 * Bitrate in kbps, default 192 (analysis/transcode); upload pipeline uses 320.
 * Returns the MP3 as a Buffer.
 */
export function transcodeToMp3(
  input: Buffer,
  bitrateKbps: number = 192,
  options: Mp3TranscodeOptions = {}
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const bin = resolveFfmpegPath();
    if (!bin) {
      reject(new Error("ffmpeg not available"));
      return;
    }

    const chunks: Buffer[] = [];

    const proc = spawn(bin, [
      "-i", "pipe:0",
      ...(options.startSeconds && options.startSeconds > 0
        ? ["-ss", String(options.startSeconds)]
        : []),
      ...(options.maxSeconds && options.maxSeconds > 0
        ? ["-t", String(options.maxSeconds)]
        : []),
      "-vn",
      "-ar", String(options.sampleRate ?? 44100),
      "-ac", String(options.channels ?? 2),
      "-b:a", `${bitrateKbps}k`,
      "-f", "mp3",
      "pipe:1",
    ]);

    proc.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    proc.stdout.on("end", () => resolve(Buffer.concat(chunks)));
    proc.stderr.on("data", () => {}); // suppress ffmpeg logs
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code !== 0 && chunks.length === 0) {
        reject(new Error(`ffmpeg exited with code ${code}`));
      }
    });

    const readable = Readable.from(input);
    readable.pipe(proc.stdin);
    readable.on("error", reject);
  });
}

/**
 * Transcode any audio buffer to Ogg Vorbis using ffmpeg libvorbis encoder.
 * Returns the OGG as a Buffer.
 */
export function transcodeToOgg(input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const bin = resolveFfmpegPath();
    if (!bin) {
      reject(new Error("ffmpeg not available"));
      return;
    }

    const chunks: Buffer[] = [];

    const proc = spawn(bin, [
      "-i", "pipe:0",
      "-vn",
      "-c:a", "libvorbis",
      "-q:a", "6",
      "-f", "ogg",
      "pipe:1",
    ]);

    proc.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    proc.stdout.on("end", () => resolve(Buffer.concat(chunks)));
    proc.stderr.on("data", () => {}); // suppress ffmpeg logs
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code !== 0 && chunks.length === 0) {
        reject(new Error(`ffmpeg exited with code ${code}`));
      }
    });

    const readable = Readable.from(input);
    readable.pipe(proc.stdin);
    readable.on("error", reject);
  });
}
