import { describe, expect, it } from "vitest";
import { createAudioFileWriter } from "./audio-file-writer";
import { inferMediaType, isSupportedFormat } from "../media/mediabunny-engine";
import { SegmentedAudioDecoder } from "../audio/audio-engine";

const buffer = (...channels: number[][]) => ({
  numberOfChannels: channels.length, length: channels[0].length, getChannelData: (c: number) => Float32Array.from(channels[c]),
}) as unknown as AudioBuffer;

describe("WAV files", () => {
  it("writes pieces after each other with a header that counts all of them", async () => {
    const writer = await createAudioFileWriter(null, { format: "wav", sampleRate: 48000, bitDepth: 16, bitrate: 0, channels: 2 });
    await writer.addAudioBuffer(buffer([0, 1], [0, -1]));
    await writer.addAudioBuffer(buffer([2], [-0.5]));
    const view = new DataView(await (await writer.finish()).arrayBuffer());
    expect(view.byteLength).toBe(44 + 12);
    expect([view.getUint32(4, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint32(40, true)]).toEqual([48, 2, 48000, 192000, 12]);
    // Too loud is held at full scale instead of wrapping round.
    expect(Array.from({ length: 6 }, (_, i) => view.getInt16(44 + i * 2, true))).toEqual([0, 0, 32767, -32767, 32767, -16383]);
  });

  it("writes 24-bit samples, negative ones too", async () => {
    const writer = await createAudioFileWriter(null, { format: "wav", sampleRate: 48000, bitDepth: 24, bitrate: 0, channels: 1 });
    await writer.addAudioBuffer(buffer([0.5, -0.5]));
    const view = new DataView(await (await writer.finish()).arrayBuffer());
    const sample = (at: number) => (view.getInt8(at + 2) << 16) | view.getUint16(at, true);
    expect(sample(44) / 0x7fffff).toBeCloseTo(0.5, 5);
    expect(sample(47) / 0x7fffff).toBeCloseTo(-0.5, 5);
  });

  it("says what to use instead when a format cannot be made", async () => {
    await expect(createAudioFileWriter(null, { format: "mp3", sampleRate: 48000, bitDepth: 16, bitrate: 192, channels: 2 })).rejects.toThrow("Only WAV");
  });
});

it("knows the names browsers give voice memos and other sound files", () => {
  for (const type of ["audio/x-m4a", "audio/m4a", "audio/x-wav", "audio/x-flac", "audio/mp4; codecs=mp4a"]) {
    expect([type, isSupportedFormat(type), inferMediaType(type)]).toEqual([type, true, "audio"]);
  }
  expect(inferMediaType("video/x-m4v")).toBe("video");
  expect(isSupportedFormat("audio/midi")).toBe(false);
});

it("decodes a piece of sound from a little earlier and leaves the early blocks out", async () => {
  const asked: number[] = [];
  const decoder = new SegmentedAudioDecoder(new Blob([]));
  Object.assign(decoder, { initialized: true, sink: { async *buffers(start: number) {
    asked.push(start);
    for (let t = Math.floor(start * 50) / 50; t < 15.1; t += 0.02) yield { timestamp: t, duration: 0.02, buffer: null };
  } } });
  const got: number[] = [];
  for await (const block of decoder.buffers(15, 15.1)) got.push(block.timestamp);
  expect(asked[0]).toBeCloseTo(14.9);
  expect(got[0]).toBeGreaterThan(14.97);
  expect(got[0]).toBeLessThanOrEqual(15.0001);
});
