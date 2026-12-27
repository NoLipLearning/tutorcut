import type { AudioExportSettings } from "./types";
import { applyMp4AudioTiming } from "./mp4-audio-timing";
import { getAacEncoderPriming } from "./audio-priming";
import { browserAudioCodec } from "./browser-audio-codec";

type MediaBunny = typeof import("mediabunny");

/** Takes the mixdown piece by piece, so an hour of sound is never in memory as one decoded buffer. */
export interface AudioFileWriter {
  addAudioBuffer(buffer: AudioBuffer): Promise<void>;
  finish(): Promise<Blob>;
  cancel(): Promise<void>;
}

const WAV_LIMIT = 0xffffffff;

/** Mono or stereo PCM (16 or 24 bit) or 32-bit float. */
function wavWriter({ sampleRate, bitDepth, channels }: Pick<AudioExportSettings, "sampleRate" | "bitDepth" | "channels">): AudioFileWriter {
  const bytes = bitDepth / 8;
  let parts: Blob[] = [];
  let size = 0;
  let width: number = channels;
  return {
    async addAudioBuffer(buffer) {
      width = Math.min(channels, buffer.numberOfChannels);
      const data = Array.from({ length: width }, (_, c) => buffer.getChannelData(c));
      const view = new DataView(new ArrayBuffer(buffer.length * width * bytes));
      if (size + view.byteLength + 44 > WAV_LIMIT) throw new Error("This is too long for a WAV file (4 GB at most). Export it as MP3 or M4A.");
      let at = 0;
      for (let i = 0; i < buffer.length; i++) {
        for (const channel of data) {
          const value = channel[i];
          if (bitDepth === 32) view.setFloat32(at, value, true);
          else {
            const clipped = Math.max(-1, Math.min(1, value));
            const whole = Math.round(clipped * (bitDepth === 24 ? 0x7fffff : 0x7fff));
            view.setInt16(at, bitDepth === 24 ? whole & 0xffff : whole, true);
            if (bitDepth === 24) view.setInt8(at + 2, whole >> 16);
          }
          at += bytes;
        }
      }
      // A Blob lets the browser move finished pieces out of memory.
      parts.push(new Blob([view]));
      size += view.byteLength;
    },
    async finish() {
      const header = new DataView(new ArrayBuffer(44));
      const text = (offset: number, value: string) => { for (let i = 0; i < 4; i++) header.setUint8(offset + i, value.charCodeAt(i)); };
      text(0, "RIFF"); header.setUint32(4, 36 + size, true); text(8, "WAVE"); text(12, "fmt ");
      header.setUint32(16, 16, true);
      header.setUint16(20, bitDepth === 32 ? 3 : 1, true);
      header.setUint16(22, width, true);
      header.setUint32(24, sampleRate, true);
      header.setUint32(28, sampleRate * width * bytes, true);
      header.setUint16(32, width * bytes, true);
      header.setUint16(34, bitDepth, true);
      text(36, "data"); header.setUint32(40, size, true);
      return new Blob([header, ...parts], { type: "audio/wav" });
    },
    async cancel() { parts = []; },
  };
}

let mp3Encoder: Promise<void> | undefined;

/** MP3, M4A (AAC) and Ogg (Opus). Browsers cannot encode MP3 themselves, so its encoder is loaded when first needed. */
async function compressedWriter(library: MediaBunny, settings: AudioExportSettings): Promise<AudioFileWriter> {
  const { sampleRate, channels, format } = settings;
  let bitrate = settings.bitrate * 1000;
  let priming: number | null = null;
  let moov: { bytes: Uint8Array; position: number } | null = null as { bytes: Uint8Array; position: number } | null;
  const target = new library.BufferTarget();
  let output: InstanceType<MediaBunny["Output"]>;
  let codec: "mp3" | "aac" | "opus";
  if (format === "mp3") {
    if (!(await library.canEncodeAudio("mp3"))) {
      mp3Encoder ??= import("@mediabunny/mp3-encoder").then(({ registerMp3Encoder }) => registerMp3Encoder())
        .catch((error: unknown) => { mp3Encoder = undefined; throw error; });
      await mp3Encoder;
    }
    codec = "mp3";
    output = new library.Output({ format: new library.Mp3OutputFormat(), target });
  } else if (format === "aac") {
    const picked = await browserAudioCodec(library, { format: "mp4", audioSettings: settings }, ["aac"]);
    if (!picked) throw new Error("AAC sound cannot be made on this computer. Export as MP3 or WAV.");
    codec = "aac";
    bitrate = picked.bitrate;
    priming = picked.softwareAac ? 1024 : await getAacEncoderPriming(library, { sampleRate, channels, bitrate });
    output = new library.Output({ format: new library.Mp4OutputFormat({ fastStart: false, onMoov: (bytes, position) => { moov = { bytes: bytes.slice(), position }; } }), target });
  } else if (format === "ogg") {
    codec = "opus";
    output = new library.Output({ format: new library.OggOutputFormat(), target });
  } else {
    throw new Error(`Sound cannot be exported as ${format.toUpperCase()}. Use MP3, M4A or WAV.`);
  }
  const source = new library.AudioBufferSource({ codec, bitrate, ...(codec === "aac" ? { fullCodecString: "mp4a.40.2" } : {}) });
  output.addAudioTrack(source);
  await output.start();
  let frames = 0;
  return {
    async addAudioBuffer(buffer) {
      await source.add(buffer);
      frames += buffer.length;
    },
    async finish() {
      source.close();
      await output.finalize();
      if (!target.buffer) throw new Error("The sound file could not be written.");
      const bytes = new Uint8Array(target.buffer);
      // The encoder's lead-in is marked in the file's index, which is last, so players start on the first real sample.
      const pieces = priming !== null && moov
        ? [bytes.subarray(0, moov.position), applyMp4AudioTiming(moov.bytes, priming, sampleRate, frames), bytes.subarray(moov.position + moov.bytes.length)]
        : [bytes];
      return new Blob(pieces as Uint8Array<ArrayBuffer>[], { type: format === "mp3" ? "audio/mpeg" : format === "aac" ? "audio/mp4" : "audio/ogg" });
    },
    async cancel() { await output.cancel().catch(() => undefined); },
  };
}

export async function createAudioFileWriter(library: MediaBunny | null, settings: AudioExportSettings): Promise<AudioFileWriter> {
  if (settings.format === "wav") return wavWriter(settings);
  if (!library) throw new Error("Only WAV can be exported here.");
  return compressedWriter(library, settings);
}
