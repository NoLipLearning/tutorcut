import type { MotionShaderDef, MotionShaderParamDef } from "./types";

/**
 * Effects written outside the editor: settings as JSON and one WebGL2 fragment shader. Either a .json file with the
 * shader in "glsl", or a chat answer pasted as it is, with the settings and the code in two code blocks.
 * Problems come back as sentences a person can act on or paste back to whoever wrote the effect.
 */
export type ImportedEffect = { readonly ok: true; readonly def: MotionShaderDef } | { readonly ok: false; readonly name: string; readonly problems: readonly string[] };

const MAX_TEXT = 400_000, MAX_SHADER = 60_000, MAX_SETTINGS = 24, MAX_LOOP = 128;
/** A background becomes an effect that puts its light on top of the picture; this setting takes the picture away. */
const SHOW_PICTURE: MotionShaderParamDef = { name: "showPicture", label: "Show the picture", type: "number", default: 100, min: 0, max: 100, step: 1 };

const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const words = (value: unknown, most: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, most) : "");
const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

function readJson(text: string): Record<string, unknown> | null {
  try { return record(JSON.parse(text)); } catch { return null; }
}

/** The settings and code found in a text, in order. A chat answer can hold several effects. */
function pairs(text: string): { settings: Record<string, unknown>; glsl: string }[] {
  const whole = readJson(text);
  if (whole && Array.isArray(whole.effects)) return whole.effects.map(record).filter((one) => one !== null).map((settings) => ({ settings, glsl: typeof settings.glsl === "string" ? settings.glsl : "" }));
  if (whole) return [{ settings: whole, glsl: typeof whole.glsl === "string" ? whole.glsl : "" }];
  const found: { settings: Record<string, unknown>; glsl: string }[] = [];
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1].trim());
  // Copied out of a chat, the marks around the code are often gone.
  if (!blocks.length) for (const match of text.matchAll(/(\{[\s\S]*?\n\})\s*(?=[\s\S]*?#version)|(#version 300 es[\s\S]*?\n\})(?=\s*(?:\n\s*[^\s}]|$))/g)) blocks.push((match[1] ?? match[2]).trim());
  let waiting: Record<string, unknown> | null = null;
  for (const block of blocks) {
    if (block.startsWith("{")) {
      const settings = readJson(block);
      if (!settings || !Array.isArray(settings.params)) continue;
      if (typeof settings.glsl === "string") found.push({ settings, glsl: settings.glsl });
      else waiting = settings;
    } else if (/#version|void\s+main\s*\(/.test(block) && waiting) {
      found.push({ settings: waiting, glsl: block });
      waiting = null;
    }
  }
  if (waiting) found.push({ settings: waiting, glsl: "" });
  return found;
}

function readSettings(value: unknown, problems: string[]): MotionShaderParamDef[] {
  const params: MotionShaderParamDef[] = [], names = new Set<string>();
  if (!Array.isArray(value)) { problems.push("There are no settings (\"params\")."); return params; }
  if (value.length > MAX_SETTINGS) problems.push(`There are ${value.length} settings; the most is ${MAX_SETTINGS}.`);
  for (const entry of value.slice(0, MAX_SETTINGS)) {
    const one = record(entry), name = words(one?.name, 40).replace(/^u_/, "");
    if (!one || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) || ["time", "shaderId", "resolution", "input"].includes(name)) { problems.push(`A setting has no usable name: ${words(one?.name, 40) || "(empty)"}.`); continue; }
    if (names.has(name)) { problems.push(`Two settings are called ${name}.`); continue; }
    names.add(name);
    const label = words(one.label, 60) || name;
    if (one.type === "color") {
      const color = words(one.default, 9);
      if (!/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) problems.push(`The color ${label} does not start as a color like #ff1838.`);
      params.push({ name, label, type: "color", default: color, min: 0, max: 1, step: 1 });
      continue;
    }
    const min = finite(one.min), max = finite(one.max), start = finite(one.default), step = finite(one.step);
    if (min === undefined || max === undefined || start === undefined || max <= min) { problems.push(`The setting ${label} needs numbers for default, min and max, with max above min.`); continue; }
    params.push({ name, label, type: "number", default: Math.min(max, Math.max(min, start)), min, max, step: step && step > 0 ? step : (max - min) / 100 });
  }
  return params;
}

const withoutComments = (glsl: string) => glsl.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");

function checkCode(glsl: string, category: string, params: readonly MotionShaderParamDef[], problems: string[]): void {
  const code = withoutComments(glsl);
  if (!glsl) { problems.push("The shader code is missing."); return; }
  if (glsl.length > MAX_SHADER) problems.push("The shader code is too long.");
  if (!glsl.startsWith("#version 300 es")) problems.push("The first line of the code must be #version 300 es.");
  if (!/\bout\s+(?:highp\s+|mediump\s+)?vec4\s+fragColor\b/.test(code)) problems.push("The code must write its result to out vec4 fragColor.");
  if (category === "effect" && !/uniform\s+(?:highp\s+|mediump\s+|lowp\s+)?sampler2D\s+u_input\b/.test(code)) problems.push("An effect must read the picture from uniform sampler2D u_input.");
  if (category === "fill" && /\bu_input\b/.test(code)) problems.push("A background (\"fill\") must not read u_input.");
  // A loop that never ends would hang the graphics card, and the whole computer with it.
  if (/\b(?:while|do)\b/.test(code)) problems.push("The code uses a while loop. Only for loops with a fixed number of steps are allowed.");
  for (const [, , end] of code.matchAll(/\bfor\s*\(([^;]*);([^;]*);/g)) {
    const steps = /<=?\s*(?:int\s*\(\s*)?(\d+)/.exec(end)?.[1] ?? new RegExp(`\\bconst\\s+int\\s+${/<=?\s*([A-Za-z_]\w*)/.exec(end)?.[1] ?? "-"}\\s*=\\s*(\\d+)`).exec(code)?.[1] ?? />=?\s*(\d+)/.exec(end)?.[1];
    if (steps === undefined) problems.push(`A loop has no fixed number of steps: ${end.trim()}.`);
    else if (Number(steps) > MAX_LOOP) problems.push(`A loop runs ${steps} times; the most is ${MAX_LOOP}.`);
  }
  for (const { name, label } of params) if (!new RegExp(`\\bu_${name}\\b`).test(code)) problems.push(`The setting ${label} (u_${name}) does nothing in the code.`);
  for (const [, name] of code.matchAll(/\buniform\s+(?:highp\s+|mediump\s+|lowp\s+)?\w+\s+u_(\w+)/g))
    if (!["input", "resolution", "time"].includes(name) && !params.some((one) => one.name === name)) problems.push(`The code asks for u_${name}, which is not one of the settings.`);
}

/** A background drawn as light over the picture, so it can be used like any other effect. */
function backgroundAsEffect(glsl: string): string {
  return `${glsl.replace(/\bvoid\s+main\s*\(\s*(?:void)?\s*\)/, "void drawBackground()")}
uniform sampler2D u_input;
uniform float u_showPicture;
void main() {
  drawBackground();
  vec4 picture = texture(u_input, vUv);
  fragColor = vec4(min(picture.rgb * u_showPicture / 100.0 + max(fragColor.rgb, 0.0) * clamp(fragColor.a, 0.0, 1.0), 1.0), picture.a);
}
`;
}

/** Short and the same for the same code, so a changed effect never changes a video it is already in. */
function mark(text: string): string {
  let a = 2166136261;
  for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
  return (a >>> 0).toString(36);
}

function readEffect({ settings, glsl }: { settings: Record<string, unknown>; glsl: string }): ImportedEffect {
  const problems: string[] = [], name = words(settings.name, 60), category = settings.category === "fill" ? "fill" : "effect", code = glsl.replace(/\r\n?/g, "\n").trim();
  if (!name) problems.push("The effect has no name.");
  if (settings.category !== undefined && settings.category !== "effect" && settings.category !== "fill") problems.push("\"category\" must be effect or fill.");
  const params = readSettings(settings.params, problems);
  checkCode(code, category, params, problems);
  if (problems.length) return { ok: false, name: name || "?", problems };
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "effect";
  return {
    ok: true,
    def: {
      id: `my-${slug}-${mark(code + JSON.stringify(params))}`, name, category: "effect", origin: "generated",
      glsl: category === "fill" ? backgroundAsEffect(code) : code, params: category === "fill" && !params.some((one) => one.name === SHOW_PICTURE.name) ? [...params, SHOW_PICTURE] : params,
    },
  };
}

/** Every effect in a file or a pasted chat answer. An empty list means there was none in it. */
export function readImportedEffects(text: string): readonly ImportedEffect[] {
  return text.length > MAX_TEXT ? [{ ok: false, name: "?", problems: ["The text is too long for an effect."] }] : pairs(text.replace(/^\uFEFF/, "").trim()).map(readEffect);
}

/** The person's effects as one file, which {@link readImportedEffects} reads back. */
export const writeEffectFile = (defs: readonly MotionShaderDef[]): string =>
  JSON.stringify({ effects: defs.map(({ name, category, params, glsl }) => ({ name, category, params, glsl })) }, null, 2);

/** An effect with this setting brings the picture in, from 0 (gone) to 100 (clean). */
export const IMPORTED_PROGRESS = "progress";
export const isImportedReveal = (def: Pick<MotionShaderDef, "params">): boolean => def.params.some((one) => one.name === IMPORTED_PROGRESS && one.type === "number");
