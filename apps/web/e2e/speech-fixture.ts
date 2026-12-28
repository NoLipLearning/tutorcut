import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Sentences and hesitations read by a computer voice, with the seconds at which each one really is in the file. */
export const TALK = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "talk-with-fillers.mp4");
export const SAID: readonly [text: string, start: number, end: number][] = [
  ["Today I want to show you how the editor works.", 0.18, 3.48],
  ["Um,", 3.83, 4.17],
  ["first you open the file menu.", 4.47, 6.24],
  ["Uh,", 6.74, 7.14],
  ["then you choose a video.", 7.44, 8.86],
  ["It is, you know, really simple.", 10.26, 11.89],
  ["Um,", 12.29, 12.61],
  ["that is everything for today.", 12.96, 14.64],
];
export const DURATION = 15.14;
