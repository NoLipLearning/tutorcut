import { afterEach, describe, expect, it } from "vitest";
import { normalizeGeneratedShaders } from "../../storage/project-serializer";
import { isTimeVaryingProEffect, withProEffectTime } from "../../video/pro-effects";
import { EFFECT_SHADERS } from "./effect-shaders";
import { getMotionShaderDef, isImportedReveal, readImportedEffects, setLibraryMotionShaders, writeEffectFile, type ImportedEffect } from "./index";

const settings = {
  id: "gpt-x", name: "Line Scan", category: "effect",
  params: [
    { name: "strength", label: "Strength", type: "number", default: 100, min: 0, max: 100, step: 1 },
    { name: "tint", label: "Color", type: "color", default: "#ff1838", min: 0, max: 1, step: 1 },
  ],
};
const code = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D u_input;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_strength;
uniform vec4 u_tint;
out vec4 fragColor;
void main() {
  vec4 src = texture(u_input, vUv);
  for (int i = 0; i < 6; i++) { src.r += 0.01; } // while we are here
  fragColor = mix(src, u_tint, u_strength / 100.0);
}`;
const fill = code.replace("uniform sampler2D u_input;\n", "").replace("texture(u_input, vUv)", "vec4(0.2)");
const one = (text: string): ImportedEffect => { const found = readImportedEffects(text); expect(found).toHaveLength(1); return found[0]; };
const problems = (glsl: string, extra: object = {}) => { const read = one(JSON.stringify({ ...settings, ...extra, glsl })); return read.ok ? [] : read.problems; };

afterEach(() => setLibraryMotionShaders([]));

describe("effects made elsewhere", () => {
  it("reads a file with the code in it", () => {
    const read = one(JSON.stringify({ ...settings, glsl: code }));
    expect(read).toMatchObject({ ok: true, def: { name: "Line Scan", category: "effect", origin: "generated", glsl: code } });
    if (read.ok) expect(read.def.id).toMatch(/^my-line-scan-[a-z0-9]+$/);
  });

  it("reads every effect out of a pasted answer, with or without the marks around the code", () => {
    const answer = (name: string) => `Here it is.\n\n\`\`\`json\n${JSON.stringify({ ...settings, name }, null, 2)}\n\`\`\`\n\nThe shader:\n\n\`\`\`glsl\n${code}\n\`\`\`\nIt looks bold.\n\n`;
    expect(readImportedEffects(answer("One") + answer("Two")).map((read) => read.ok && read.def.name)).toEqual(["One", "Two"]);
    expect(one(`Sure!\n${JSON.stringify(settings, null, 2)}\n\n${code}\n\nIt looks bold.`)).toMatchObject({ ok: true, def: { glsl: code } });
    expect(readImportedEffects("Hello, no effect here")).toEqual([]);
  });

  it("gives changed code another id, so a video that uses the old one stays as it is", () => {
    const id = (glsl: string) => { const read = one(JSON.stringify({ ...settings, glsl })); return read.ok ? read.def.id : ""; };
    expect(id(code)).toBe(id(code));
    expect(id(code)).not.toBe(id(code.replace("0.01", "0.02")));
  });

  it("turns a background into light over the picture", () => {
    const read = one(JSON.stringify({ ...settings, category: "fill", glsl: fill }));
    expect(read.ok && read.def.params.map((param) => param.name)).toEqual(["strength", "tint", "showPicture"]);
    expect(read.ok && read.def.glsl).toMatch(/void drawBackground\(\)[\s\S]*uniform sampler2D u_input;[\s\S]*void main\(\)/);
  });

  it("knows an effect that brings the picture in", () => {
    expect(isImportedReveal({ params: [{ name: "progress", label: "Progress", type: "number", default: 0, min: 0, max: 100, step: 1 }] })).toBe(true);
    expect(isImportedReveal({ params: [] })).toBe(false);
  });

  it("says what is wrong", () => {
    expect(problems("")).toEqual(["The shader code is missing."]);
    expect(problems(code.replace("#version 300 es\n", ""))[0]).toContain("#version 300 es");
    expect(problems(code.replace("for (int i = 0; i < 6; i++)", "while (true)"))[0]).toContain("while loop");
    expect(problems(code.replace("i < 6", "i < int(u_strength)"))[0]).toContain("no fixed number of steps");
    expect(problems(code.replace("i < 6", "i < 5000"))[0]).toContain("5000 times");
    expect(problems(code.replace("i < 6", "i < STEPS").replace("void main", "const int STEPS = 12;\nvoid main"))).toEqual([]);
    expect(problems(code.replace(/u_strength \/ 100.0/, "1.0").replace("uniform float u_strength;\n", ""))[0]).toContain("does nothing");
    expect(problems(code.replace("uniform float u_time;", "uniform float u_time;\nuniform float u_speed;"))[0]).toContain("u_speed");
    expect(problems(code, { category: "fill" })[0]).toContain("must not read u_input");
    expect(problems(code, { params: [settings.params[0], { ...settings.params[1], default: "red" }] })[0]).toContain("#ff1838");
  });

  it("keeps its colors when the project is saved and opened again", () => {
    const read = one(JSON.stringify({ ...settings, glsl: code }));
    if (!read.ok) throw new Error("not read");
    expect(normalizeGeneratedShaders(JSON.parse(JSON.stringify([read.def])))).toEqual([read.def]);
  });

  it("reads its own file back", () => {
    const read = one(JSON.stringify({ ...settings, glsl: code }));
    if (!read.ok) throw new Error("not read");
    expect(readImportedEffects(writeEffectFile([read.def, { ...read.def, name: "Other" }])).map((again) => again.ok && [again.def.name, again.def.glsl === code])).toEqual([["Line Scan", true], ["Other", true]]);
  });

  it("is found in any project once it is in the person's own effects", () => {
    const read = one(JSON.stringify({ ...settings, glsl: code }));
    if (!read.ok) throw new Error("not read");
    expect(getMotionShaderDef(read.def.id)).toBeUndefined();
    setLibraryMotionShaders([read.def]);
    expect(getMotionShaderDef(read.def.id)).toBe(read.def);
  });

  it("moves with the clip's time, and leaves shaders that never move alone", () => {
    for (const def of EFFECT_SHADERS) {
      const effect = { type: "shader", enabled: true, params: { shaderId: def.id } }, moves = (def.glsl.match(/\bu_time\b/g) ?? []).length > 1;
      expect([def.id, isTimeVaryingProEffect(effect)]).toEqual([def.id, moves]);
      expect(withProEffectTime([effect], 2)[0].params).toEqual(moves ? { shaderId: def.id, time: 2 } : { shaderId: def.id });
    }
    expect(isTimeVaryingProEffect({ type: "shader", params: { shaderId: "my-thing" } })).toBe(true);
  });
});
