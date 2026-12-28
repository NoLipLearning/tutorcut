import { describe, expect, it } from "vitest";
import { canScopeEffect, effectScope } from "./effect-scope";
import { planGpuGradeChain } from "./gpu-grade-plan";

const effect = (type: string, params: Record<string, unknown> = {}) => ({ id: "e", type, enabled: true, params });

describe("effects on the person or the background only", () => {
  it("reads the setting, and only from effects that can have it", () => {
    expect(effectScope(effect("hyper-melt"))).toBeNull();
    expect(effectScope(effect("hyper-melt", { onlyOn: "all" }))).toBeNull();
    expect(effectScope(effect("hyper-melt", { onlyOn: "subject" }))).toBe("subject");
    expect(effectScope(effect("brightness", { onlyOn: "background" }))).toBe("background");
    expect(effectScope(effect("echo", { onlyOn: "subject" }))).toBeNull();
    expect(canScopeEffect("vr-projection")).toBe(false);
  });
  it("puts Portal Skin and Flesh of Marble on the person unless told otherwise", () => {
    expect(effectScope(effect("depth-portal"))).toBe("subject");
    expect(effectScope(effect("depth-marble"))).toBe("subject");
    expect(effectScope(effect("depth-portal", { onlyOn: "all" }))).toBeNull();
    expect(effectScope(effect("depth-zipper"))).toBeNull();
  });
  it("keeps those effects off the graphics-card shortcut, which cannot find a person", () => {
    const melt = (onlyOn?: string) => effect("exposure", { exposure: 1, onlyOn });
    expect(planGpuGradeChain([melt("subject")], undefined, 64, 64)).toBeNull();
  });
});
