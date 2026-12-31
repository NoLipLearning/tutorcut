import path from "node:path";
import { describe, expect, it } from "vitest";
import { packageSideEffectsPlugin, sideEffectsOf } from "./side-effects";

describe("package side effects", () => {
  it("follows the list of a package", () => {
    const has = sideEffectsOf("/repo/packages/core", ["./src/actions/handlers/**", "./src/**/*worker*.ts", "*.css"]);
    expect(has("/repo/packages/core/src/actions/handlers/clip.ts")).toBe(true);
    expect(has("/repo/packages/core/src/video/decode-worker.ts")).toBe(true);
    expect(has("/repo/packages/core/src/theme/base.css")).toBe(true);
    expect(has("/repo/packages/core/src/index.ts")).toBe(false);
  });

  it("keeps everything of a package that declares nothing", () => {
    expect(sideEffectsOf("/repo/packages/agent", undefined)("/repo/packages/agent/src/index.ts")).toBe(true);
    expect(sideEffectsOf("/repo/packages/i18n", false)("/repo/packages/i18n/src/index.ts")).toBe(false);
  });

  it("answers for our own packages and leaves other files alone", () => {
    const packages = path.resolve(__dirname, "../../../packages");
    const transform = packageSideEffectsPlugin(packages).transform as (code: string, id: string) => { moduleSideEffects: boolean } | null;
    const id = (file: string) => `${packages.split(path.sep).join("/")}/${file}`;
    expect(transform("", id("core/src/index.ts"))?.moduleSideEffects).toBe(false);
    expect(transform("", id("core/src/motion/motion-keyframes.ts"))?.moduleSideEffects).toBe(true);
    expect(transform("", id("core/src/index.ts?raw"))).toBeNull();
    expect(transform("", "/elsewhere/file.ts")).toBeNull();
  });
});
