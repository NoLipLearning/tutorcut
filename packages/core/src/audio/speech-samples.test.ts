import { describe, expect, it } from "vitest";
import { SPEECH_RATE, SpeechMixer, speechPieces } from "./speech-samples";

const sine = (hz: number, rate: number, seconds: number) => Float32Array.from({ length: rate * seconds }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));
const rms = (data: Float32Array) => Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);

describe("SpeechMixer", () => {
  it("gives the same sound from one block or many odd-sized ones", () => {
    const sound = sine(300, 44_100, 2), one = new SpeechMixer(2), many = new SpeechMixer(2);
    one.add([sound], 44_100, 0);
    for (let at = 0; at < sound.length; at += 1021) many.add([sound.subarray(at, at + 1021)], 44_100, at / 44_100);
    expect(rms(one.samples())).toBeCloseTo(Math.SQRT1_2, 2);
    expect(Math.max(...one.samples().map((v, i) => Math.abs(v - many.samples()[i])))).toBeLessThan(0.05);
  });
  it("mixes channels, keeps gaps silent and leaves out what lies outside", () => {
    const mixer = new SpeechMixer(1);
    mixer.add([new Float32Array(24_000).fill(1), new Float32Array(24_000).fill(0)], 48_000, -0.25);
    mixer.add([new Float32Array(48_000).fill(0.5)], 48_000, 0.75);
    expect([0.1, 0.5, 0.9].map((at) => mixer.samples()[at * SPEECH_RATE])).toEqual([0.5, 0, 0.5]);
  });
  it("keeps sounds the model can't hear out of the voice", () => {
    const mixer = new SpeechMixer(1);
    mixer.add([sine(15_900, 48_000, 1)], 48_000, 0);
    expect(rms(mixer.samples())).toBeLessThan(0.1);
  });
});

describe("speechPieces", () => {
  it("cuts long speech in its pauses and loses nothing", () => {
    const samples = new Float32Array(SPEECH_RATE * 70).fill(0.3);
    samples.fill(0, SPEECH_RATE * 15, SPEECH_RATE * 15.5);
    samples.fill(0, SPEECH_RATE * 33, SPEECH_RATE * 33.5);
    const pieces = speechPieces(samples, 20);
    expect(pieces[0].from).toBe(0);
    expect(pieces.at(-1)!.to).toBe(samples.length);
    pieces.slice(1).forEach((piece, i) => expect(piece.from).toBe(pieces[i].to));
    expect(pieces[0].to / SPEECH_RATE).toBeCloseTo(15.2, 0);
    expect(pieces[1].to / SPEECH_RATE).toBeCloseTo(33.2, 0);
    expect(speechPieces(samples.subarray(0, 100), 20)).toEqual([{ from: 0, to: 100 }]);
    expect(speechPieces(new Float32Array(0))).toEqual([]);
  });
});
