#!/usr/bin/env node
/**
 * Gives a finished video the light of another one, frame by frame: where it is bright and which color it has there, how
 * dark, middle and light parts are spread, and how strong fine and rough drawing is. For rebuilding a shot you have a
 * reference of. For everything else there is "Match a Look", which measures a clip once and never pumps.
 *
 *   node scripts/match-light.mjs read reference.mp4 light.json [--from 12.5] [--for 3]
 *   node scripts/match-light.mjs apply mine.mp4 light.json out.mp4 [--strength 0.8] [--at 0] [--field 1] [--tone 1] [--texture 1]
 *
 * `light.json` holds numbers only, no picture. Needs ffmpeg and ffprobe (or FFMPEG and FFPROBE).
 */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const FFMPEG = process.env.FFMPEG ?? "ffmpeg", FFPROBE = process.env.FFPROBE ?? "ffprobe";
/** Everything is measured at this size, whatever the size and shape of the video. */
const W = 480, H = 270, COLS = 16, ROWS = 9, POINTS = 17, BANDS = 4, PIXELS = W * H;
/** More than this leaves soft colored patches on large white areas. */
export const MOST = 0.8;
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

/* ------------------------------------------------ small pictures ------------------------------------------------ */

/** A soft blur in the time of three box blurs, whatever its size. `count` values sit side by side for every point. */
function blur(from, w, h, sigma, count = 1) {
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1), low = Math.floor(ideal) - (Math.floor(ideal) % 2 ? 0 : 1);
  const lows = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
  let a = Float32Array.from(from), b = new Float32Array(a.length);
  const pass = (src, out, length, step, lines, next, r) => {
    for (let line = 0; line < lines; line++) for (let c = 0; c < count; c++) {
      const base = line * next + c, at = (i) => src[base + clamp(i, 0, length - 1) * step];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < length; i++) { out[base + i * step] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
    }
  };
  for (let i = 0; i < 3; i++) {
    const r = ((i < lows ? low : low + 2) - 1) / 2;
    if (r < 1) continue;
    pass(a, b, w, count, h, w * count, r); pass(b, a, h, w * count, w, count, r);
  }
  return a;
}

/** Averages of equal tiles. */
function tiles(rgb, w, h, cols, rows) {
  const sum = new Float64Array(cols * rows * 3), many = new Float64Array(cols * rows);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = Math.floor((y * rows) / h) * cols + Math.floor((x * cols) / w), i = (y * w + x) * 3;
    many[t]++;
    for (let c = 0; c < 3; c++) sum[t * 3 + c] += rgb[i + c];
  }
  return Float32Array.from(sum, (v, i) => v / many[Math.floor(i / 3)]);
}

/** The tiles as one smooth wash of color over the small picture. */
function wash(field) {
  const out = new Float32Array(PIXELS * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = clamp(((x + 0.5) * COLS) / W - 0.5, 0, COLS - 1), v = clamp(((y + 0.5) * ROWS) / H - 0.5, 0, ROWS - 1), x0 = Math.min(COLS - 2, Math.floor(u)), y0 = Math.min(ROWS - 2, Math.floor(v)), fx = u - x0, fy = v - y0;
    for (let c = 0; c < 3; c++) {
      const at = (cx, cy) => field[(cy * COLS + cx) * 3 + c];
      out[(y * W + x) * 3 + c] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    }
  }
  return blur(out, W, H, (H / ROWS) * 0.45, 3);
}

/** The drawing of a picture in four steps from fine to rough, and the blurred pictures between them. */
function drawing(rgb) {
  const softs = [new Float32Array(PIXELS)], sizes = [];
  for (let i = 0; i < PIXELS; i++) softs[0][i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  for (let k = 0; k < BANDS; k++) {
    softs.push(blur(softs[k], W, H, 1.2 * 2 ** k));
    let sum = 0;
    for (let i = 0; i < PIXELS; i++) sum += Math.abs(softs[k][i] - softs[k + 1][i]);
    sizes.push(sum / PIXELS);
  }
  return { softs, sizes };
}

/** Seventeen points from the darkest to the lightest, for each color. Tiles of 3 x 3 points, so single specks do not count. */
function tones(rgb) {
  const small = tiles(rgb, W, H, W / 3, H / 3), out = [];
  for (let c = 0; c < 3; c++) {
    const own = Float32Array.from({ length: small.length / 3 }, (_, i) => small[i * 3 + c]).sort();
    out.push(Array.from({ length: POINTS }, (_, i) => { const at = (i / (POINTS - 1)) * (own.length - 1), low = Math.floor(at); return own[low] + ((own[low + 1] ?? own[low]) - own[low]) * (at - low); }));
  }
  return out;
}

/** The light of one small picture (480 x 270, values 0 to 1). */
export const readLight = (rgb) => ({ field: [...tiles(rgb, W, H, COLS, ROWS)], tone: tones(rgb), texture: drawing(rgb).sizes });

/* -------------------------------------------------- one frame -------------------------------------------------- */

/** Pushes one frame (`frame`: RGB bytes, `small`: the same at 480 x 270, 0 to 1) toward `light`. Changes `frame`. */
export function applyLight(frame, w, h, small, light, { strength = MOST, field = 1, tone = 1, texture = 1 } = {}) {
  const most = clamp(strength, 0, MOST), f = most * clamp(field, 0, 1), t = most * clamp(tone, 0, 1), x = most * clamp(texture, 0, 1);
  if (!(f || t || x)) return;
  // Seven numbers for every point of the small picture: three factors, three additions, and rough drawing. The frame reads between them.
  const map = new Float32Array(PIXELS * 8), own = wash(tiles(small, W, H, COLS, ROWS)), goal = wash(light.field), moved = new Float32Array(PIXELS * 3), e = 0.06;
  for (let i = 0; i < PIXELS; i++) for (let c = 0; c < 3; c++) {
    const o = clamp(own[i * 3 + c], 0, 1), r = clamp(goal[i * 3 + c], 0, 1);
    // Light parts change by a factor and dark parts by an addition, so the drawing survives both ways.
    const share = clamp((o - 0.05) / 0.25, 0, 1), factor = clamp((r + e) / (o + e), 0.12, 6);
    map[i * 8 + c] = 1 + (factor * share + (1 - share) - 1) * f;
    map[i * 8 + 3 + c] = (r - o) * (1 - share) * f;
    moved[i * 3 + c] = clamp(small[i * 3 + c] * map[i * 8 + c] + map[i * 8 + 3 + c], 0, 1.4);
  }
  const { softs, sizes } = drawing(moved), more = sizes.map((size, k) => clamp((light.texture[k] + 1e-4) / (size + 1e-4), 0.3, 3) ** x - 1);
  for (let i = 0; i < PIXELS; i++) {
    map[i * 8 + 6] = softs[1][i];
    for (let k = 1; k < BANDS; k++) map[i * 8 + 7] += (softs[k][i] - softs[k + 1][i]) * more[k];
  }
  for (let i = 0; i < PIXELS; i++) { const fine = (softs[0][i] - softs[1][i]) * more[0] + map[i * 8 + 7]; for (let c = 0; c < 3; c++) moved[i * 3 + c] = clamp(moved[i * 3 + c] + fine, 0, 1); }
  const curves = tones(moved).map((from, c) => Float32Array.from({ length: 1025 }, (_, i) => {
    const v = i / 1024;
    let k = 0;
    while (k < POINTS - 2 && v > from[k + 1]) k++;
    const span = from[k + 1] - from[k], to = v <= from[0] ? light.tone[c][0] : v >= from[POINTS - 1] ? light.tone[c][POINTS - 1] : light.tone[c][k] + (span > 1e-5 ? (v - from[k]) / span : 0) * (light.tone[c][k + 1] - light.tone[c][k]);
    return v + (to - v) * t;
  }));
  const here = new Float32Array(8), rgb = new Float32Array(3), columns = Float32Array.from({ length: w }, (_, i) => clamp(((i + 0.5) * W) / w - 0.5, 0, W - 1.001));
  for (let y = 0; y < h; y++) {
    const v = clamp(((y + 0.5) * H) / h - 0.5, 0, H - 1.001), y0 = Math.floor(v), fy = v - y0;
    for (let i = 0, o = y * w * 3; i < w; i++, o += 3) {
      const u = columns[i], x0 = Math.floor(u), fx = u - x0, a = (y0 * W + x0) * 8, b = a + W * 8, wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy;
      for (let k = 0; k < 8; k++) here[k] = map[a + k] * wa + map[a + 8 + k] * wb + map[b + k] * wc + map[b + 8 + k] * wd;
      for (let c = 0; c < 3; c++) rgb[c] = clamp((frame[o + c] / 255) * here[c] + here[3 + c], 0, 1.4);
      const add = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] - here[6]) * more[0] + here[7];
      for (let c = 0; c < 3; c++) frame[o + c] = Math.round(clamp(curves[c][Math.round(clamp(rgb[c] + add, 0, 1) * 1024)], 0, 1) * 255);
    }
  }
}

/* ---------------------------------------------------- videos ---------------------------------------------------- */

function about(file) {
  const found = spawnSync(FFPROBE, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate,color_space", "-of", "json", file], { encoding: "utf8" }), stream = found.status === 0 && JSON.parse(found.stdout).streams?.[0];
  if (!stream) throw new Error(`${file} is not a video ffmpeg can read. ${found.stderr ?? found.error ?? ""}`.trim());
  const [a, b] = stream.r_frame_rate.split("/").map(Number);
  // A file that does not say how its colors are written: HD and larger is always written the HD way.
  const matrix = !stream.color_space || stream.color_space === "unknown" ? (stream.height >= 720 ? "bt709" : "bt601") : "auto";
  return { width: stream.width, height: stream.height, rate: stream.r_frame_rate, fps: a / b, matrix };
}

/** Every frame of a video as RGB bytes of one size. */
async function* frames(file, { width, height, before = [], fps, matrix }) {
  const run = spawn(FFMPEG, ["-v", "error", ...before, "-i", file, "-map", "0:v:0", "-vf", `${fps ? `fps=${fps},` : ""}scale=${width}:${height}:flags=area+accurate_rnd+full_chroma_int:in_color_matrix=${matrix},format=rgb24`, "-f", "rawvideo", "-"], { stdio: ["ignore", "pipe", "inherit"] });
  const ended = new Promise((done, fail) => { run.on("close", done); run.on("error", fail); });
  const frame = Buffer.alloc(width * height * 3);
  let filled = 0;
  try {
    for await (const part of run.stdout) for (let at = 0; at < part.length;) {
      const take = Math.min(part.length - at, frame.length - filled);
      part.copy(frame, filled, at, at + take);
      at += take; filled += take;
      if (filled === frame.length) { yield frame; filled = 0; }
    }
    if (await ended) throw new Error(`ffmpeg could not read ${file}`);
  } finally { run.kill(); }
}

const toShares = (bytes) => Float32Array.from(bytes, (v) => v / 255);
/** The frame at measuring size: averages of the points under each small one. */
export function shrink(frame, w, h) {
  const out = new Float32Array(PIXELS * 3), many = new Uint32Array(PIXELS);
  if (w < W || h < H) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) out[(y * W + x) * 3 + c] = frame[(Math.floor((y * h) / H) * w + Math.floor((x * w) / W)) * 3 + c] / 255;
    return out;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = Math.floor((y * H) / h) * W + Math.floor((x * W) / w), i = (y * w + x) * 3; many[t]++; out[t * 3] += frame[i]; out[t * 3 + 1] += frame[i + 1]; out[t * 3 + 2] += frame[i + 2]; }
  for (let i = 0; i < out.length; i++) out[i] /= many[Math.floor(i / 3)] * 255;
  return out;
}

async function read(file, out, { from, length }) {
  const { fps, matrix } = about(file), found = [], short = (v) => Math.round(v * 1e4) / 1e4;
  const before = [...(from ? ["-ss", String(from)] : []), ...(length ? ["-t", String(length)] : [])];
  for await (const frame of frames(file, { width: W, height: H, before, matrix })) { const light = readLight(toShares(frame)); found.push({ field: light.field.map(short), tone: light.tone.map((one) => one.map(short)), texture: light.texture.map((v) => Math.round(v * 1e6) / 1e6) }); }
  if (!found.length) throw new Error(`No frames in this part of ${file}`);
  writeFileSync(out, JSON.stringify({ version: 1, fps, frames: found }));
  console.log(`Read the light of ${found.length} frames`);
}

async function apply(file, lightFile, out, { at, ...options }) {
  const light = JSON.parse(readFileSync(lightFile, "utf8")), { width, height, rate, fps, matrix } = about(file);
  if (light.version !== 1 || !light.frames?.length) throw new Error(`${lightFile} was not made by "read"`);
  const run = spawn(FFMPEG, ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${width}x${height}`, "-r", rate, "-i", "-", "-i", file, "-map", "0:v:0", "-map", "1:a?", "-c:a", "copy", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", "14", "-preset", "medium", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", out], { stdio: ["pipe", "ignore", "inherit"] });
  const ended = new Promise((done, fail) => { run.on("close", done); run.on("error", fail); });
  run.stdin.on("error", () => {});
  let done = 0, changed = 0;
  for await (const frame of frames(file, { width, height, fps: rate, matrix })) {
    // The two videos may differ by part of a frame at the end.
    const wanted = Math.floor((done / fps - at) * light.fps + 0.5), own = light.frames[wanted === light.frames.length ? wanted - 1 : wanted];
    if (own && done / fps >= at - 1e-6) { applyLight(frame, width, height, shrink(frame, width, height), own, options); changed++; }
    if (!run.stdin.write(Buffer.from(frame))) await Promise.race([new Promise((next) => run.stdin.once("drain", next)), ended]);
    if (run.exitCode !== null) break;
    if (++done % 50 === 0) console.log(`${done} frames`);
  }
  run.stdin.end();
  if (await ended) throw new Error(`ffmpeg could not write ${out}`);
  console.log(`Changed ${changed} of ${done} frames`);
}

async function main([job, ...rest]) {
  const files = [], flags = {};
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) { const name = rest[i].slice(2), value = Number(rest[++i]); if (!Number.isFinite(value)) throw new Error(`--${name} needs a number`); flags[name] = value; } else files.push(rest[i]);
  const known = job === "read" ? ["from", "for"] : ["strength", "at", "field", "tone", "texture"], odd = Object.keys(flags).find((name) => !known.includes(name));
  if (odd) throw new Error(`Unknown setting --${odd}`);
  if (job === "read" && files.length === 2) return read(...files, { from: flags.from, length: flags.for });
  if (job === "apply" && files.length === 3) {
    if (files[0] === files[2]) throw new Error("Write to another file than the one that is read");
    return apply(...files, { at: flags.at ?? 0, strength: flags.strength, field: flags.field, tone: flags.tone, texture: flags.texture });
  }
  throw new Error("match-light.mjs read reference.mp4 light.json | apply mine.mp4 light.json out.mp4");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
