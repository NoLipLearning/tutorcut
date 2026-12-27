import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { probeMediaFile } from "../ingest/probe-media";
import { resolveFfmpegPath } from "./ffmpeg-path";

export interface CheckFinishedFileArgs {
  path: string;
  /** What the file should hold, in seconds. */
  durationSeconds: number;
  audioSeconds: number;
  frameRate: number;
}

/** The same shape core's `FinishedFileFacts` has; the renderer compares it with the project. */
export interface FinishedFileReport {
  bytes: number;
  durationSeconds: number;
  hasVideo: boolean;
  audioSeconds: number | null;
  unreadableAt: number[];
  audioReadable: boolean;
}

/** Decode a stretch of one stream and say how much came out. `ran` is false when ffmpeg itself could not start. */
function decode(file: string, stream: "v" | "a", from: number, limit: string[]): Promise<{ ran: boolean; frames: number; seconds: number }> {
  return new Promise((resolve) => {
    let out = "";
    const proc = spawn(resolveFfmpegPath(), [
      "-hide_banner", "-nostdin", "-v", "error", "-progress", "pipe:1",
      "-ss", from.toFixed(3), "-i", file, "-map", `0:${stream}:0`, ...limit, "-f", "null", "-",
    ], { stdio: ["ignore", "pipe", "ignore"] });
    proc.stdout.on("data", (chunk: Buffer) => {
      out = (out + chunk.toString()).slice(-4096);
    });
    proc.on("error", () => resolve({ ran: false, frames: 0, seconds: 0 }));
    proc.on("close", () => {
      const last = (key: string): number => Number([...out.matchAll(new RegExp(`^${key}=\\s*(\\d+)`, "gm"))].at(-1)?.[1] ?? 0);
      resolve({ ran: true, frames: last("frame"), seconds: last("out_time_us") / 1e6 });
    });
  });
}

/** Read a finished export back from disk with ffmpeg. Null when the check itself could not run. */
export async function checkFinishedFile(args: CheckFinishedFileArgs): Promise<FinishedFileReport | null> {
  if (!path.isAbsolute(args.path) || args.path.includes("\0")) throw new Error("The finished file needs an absolute path.");
  const bytes = await fs.stat(args.path).then((stat) => stat.size, () => 0);
  const report: FinishedFileReport = { bytes, durationSeconds: 0, hasVideo: false, audioSeconds: null, unreadableAt: [], audioReadable: true };
  if (bytes === 0) return report;
  const media = await probeMediaFile(args.path);
  if (!media) {
    // Either the file is unreadable or ffmpeg is not there: only the first is the file's fault.
    const ran = (await decode(args.path, "v", 0, ["-frames:v", "1"])).ran;
    return ran ? report : null;
  }
  report.hasVideo = media.hasVideo;
  report.durationSeconds = media.duration ?? 0;
  const slack = Math.max(0.35, 3 / Math.max(1, args.frameRate));
  if (media.hasVideo) {
    // The container's length is its longest stream; asking for the picture at the end also catches a video that stops before the sound.
    const times = [...new Set([0, args.durationSeconds / 2, Math.max(0, args.durationSeconds - slack)])];
    const results = await Promise.all(times.map((time) => decode(args.path, "v", time, ["-frames:v", "1"])));
    if (results.some((result) => !result.ran)) return null;
    report.unreadableAt = times.filter((_, i) => results[i].frames < 1);
  }
  if (media.hasAudio) {
    const from = Math.max(0, args.audioSeconds - 1);
    const tail = await decode(args.path, "a", from, ["-t", "2"]);
    if (!tail.ran) return null;
    report.audioSeconds = tail.seconds > 0 ? from + tail.seconds : 0;
  }
  return report;
}
