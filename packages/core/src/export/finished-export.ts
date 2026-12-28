import type { Project } from "../types/project";
import { trackHasAudioItems } from "../timeline/timeline-items";
import { exportTimelineDuration } from "./segment-plan";
import type { VideoExportSettings } from "./types";

/**
 * The checks around an export: is there room for it, and is the finished file really complete?
 * An encoder that reports success can still leave a file that is cut short, silent or unreadable, and the
 * person would only find out after deleting the project. So every finished file is read back before we say "Saved".
 */
export interface ExpectedExport {
  readonly durationSeconds: number;
  readonly frameRate: number;
  /** Seconds of sound the file must hold; 0 when the timeline is silent. */
  readonly audioSeconds: number;
}

/** What was read back from the finished file. */
export interface FinishedFileFacts {
  readonly bytes: number;
  readonly durationSeconds: number;
  readonly hasVideo: boolean;
  /** Length of the audio track; null when there is none. */
  readonly audioSeconds: number | null;
  /** Places (seconds) where no picture could be decoded. Empty when all were fine or this computer cannot decode the format. */
  readonly unreadableAt: readonly number[];
  /** False when the end of the audio track could not be decoded. */
  readonly audioReadable?: boolean;
}

export type FinishedFileProblem = "empty" | "no-video" | "short" | "long" | "no-audio" | "short-audio" | "unreadable" | "unreadable-audio";

export function expectedExport(project: Project, settings: Pick<VideoExportSettings, "frameRate" | "range">): ExpectedExport {
  const timelineEnd = exportTimelineDuration(project);
  const start = settings.range?.startTime ?? 0;
  const end = Math.min(settings.range?.endTime ?? timelineEnd, timelineEnd);
  const audible = project.timeline.tracks.some((track) => !track.muted && trackHasAudioItems(project, track.id));
  // The mix is rendered up to the last clip; titles after it add picture but no sound.
  const lastClip = project.timeline.tracks.reduce((max, track) => track.clips.reduce((m, clip) => Math.max(m, clip.startTime + clip.duration), max), 0);
  return {
    durationSeconds: Math.max(0, end - start),
    frameRate: settings.frameRate,
    audioSeconds: audible ? Math.max(0, Math.min(end, lastClip) - start) : 0,
  };
}

/** Containers round to frames and audio packets; anything beyond this is missing content. */
const toleranceSeconds = (frameRate: number): number => Math.max(0.35, 3 / Math.max(1, frameRate));

export function findExportProblem(expected: ExpectedExport, facts: FinishedFileFacts): FinishedFileProblem | null {
  const slack = toleranceSeconds(expected.frameRate);
  if (facts.bytes <= 0) return "empty";
  if (!facts.hasVideo) return "no-video";
  if (facts.durationSeconds < expected.durationSeconds - slack) return "short";
  if (facts.durationSeconds > expected.durationSeconds + Math.max(1, slack)) return "long";
  if (facts.unreadableAt.length > 0) return "unreadable";
  // A very short tail of sound may round away to nothing.
  if (expected.audioSeconds > slack) {
    if (facts.audioSeconds === null) return "no-audio";
    if (facts.audioSeconds < expected.audioSeconds - slack) return "short-audio";
    if (facts.audioReadable === false) return "unreadable-audio";
  }
  return null;
}

const PROBLEM_TEXT: Record<FinishedFileProblem, string> = {
  empty: "The finished video file is empty.",
  "no-video": "The finished file has no picture.",
  short: "The finished video is shorter than your project.",
  long: "The finished video is longer than your project.",
  "no-audio": "The finished video has no sound.",
  "short-audio": "The sound stops before the end of the finished video.",
  unreadable: "Part of the finished video does not play.",
  "unreadable-audio": "Part of the sound in the finished video does not play.",
};

export class FinishedExportError extends Error {
  constructor(readonly problem: FinishedFileProblem) {
    super(`${PROBLEM_TEXT[problem]} Your project is safe. Please export it again.`);
    this.name = "FinishedExportError";
  }
}

/** Seconds at which a finished file is sampled: the first, middle and last frame. */
export function checkTimes(durationSeconds: number, frameRate: number): number[] {
  const last = Math.max(0, durationSeconds - 1.5 / Math.max(1, frameRate));
  return [...new Set([0, durationSeconds / 2, last])];
}

/** Read a finished file back in the browser. Throws when the file cannot be opened at all. */
export async function readFinishedFile(file: Blob, frameRate: number): Promise<FinishedFileFacts> {
  const { ALL_FORMATS, AudioSampleSink, BlobSource, Input, VideoSampleSink } = await import("mediabunny");
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    const durationSeconds = video ? (await video.computeDuration()) - Math.max(0, await video.getFirstTimestamp()) : 0;
    const unreadableAt: number[] = [];
    if (video && (await video.canDecode())) {
      const sink = new VideoSampleSink(video);
      for (const time of checkTimes(durationSeconds, frameRate)) {
        const sample = await sink.getSample(Math.max(time, await video.getFirstTimestamp())).catch(() => null);
        // The sink answers with the last picture before the asked time; a far older one means the pictures stop early.
        if (!sample || time - sample.timestamp > 1) unreadableAt.push(time);
        sample?.close();
      }
    }
    let audioSeconds: number | null = null;
    let audioReadable = true;
    if (audio) {
      audioSeconds = await audio.computeDuration();
      if (await audio.canDecode()) {
        const sample = await new AudioSampleSink(audio).getSample(Math.max(0, audioSeconds - 0.1)).catch(() => null);
        audioReadable = sample !== null;
        sample?.close();
      }
    }
    return { bytes: file.size, durationSeconds, hasVideo: video !== null, audioSeconds, unreadableAt, audioReadable };
  } finally {
    input.dispose();
  }
}

/** Mbit/s of a 1920x1080 picture at 30 fps for the codecs whose size follows the profile, not a bitrate setting. */
const PRORES_MBPS: Record<string, number> = { proxy: 45, lt: 102, standard: 147, hq: 220, "4444": 330, "4444xq": 500 };
const DNXHR_MBPS: Record<string, number> = { lb: 45, sq: 145, hq: 220, hqx: 220, "444": 440 };

/** About how many bytes the finished file takes. Leans high: a full disk in the last minute costs the whole export. */
export function estimateExportBytes(
  settings: Pick<VideoExportSettings, "codec" | "width" | "height" | "frameRate" | "bitrate" | "proresProfile" | "dnxhrProfile" | "audioSettings">,
  seconds: number,
): number {
  const load = ((settings.width * settings.height) / (1920 * 1080)) * (settings.frameRate / 30);
  let videoBits: number;
  if (settings.codec === "prores") videoBits = (PRORES_MBPS[settings.proresProfile ?? "hq"] ?? 220) * 1e6 * load;
  else if (settings.codec === "dnxhr") videoBits = (DNXHR_MBPS[settings.dnxhrProfile ?? "hq"] ?? 220) * 1e6 * load;
  else videoBits = Math.max(0, settings.bitrate) * 1000;
  const intra = settings.codec === "prores" || settings.codec === "dnxhr";
  const audioBits = intra ? 48_000 * 24 * 2 : Math.max(0, settings.audioSettings?.bitrate ?? 320) * 1000;
  return Math.ceil(((videoBits + audioBits) / 8) * Math.max(0, seconds));
}

/** Room kept free on top of the estimate, so the export never fills the disk the system runs on. */
const DISK_RESERVE_BYTES = 200 * 1024 * 1024;

export interface DiskNeed {
  readonly freeBytes: number | null;
  readonly neededBytes: number;
}

const gigabytes = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

/** The message to show when an export would not fit, or null when it does (or the free space is unknown). */
export function diskSpaceProblem({ freeBytes, neededBytes }: DiskNeed): string | null {
  const needed = Math.ceil(neededBytes * 1.1) + DISK_RESERVE_BYTES;
  if (freeBytes === null || !Number.isFinite(freeBytes) || freeBytes >= needed) return null;
  return `Not enough disk space for this export. It needs about ${gigabytes(needed)} and ${gigabytes(freeBytes)} is free. Free up some space or choose another drive.`;
}
