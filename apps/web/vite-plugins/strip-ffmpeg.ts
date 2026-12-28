import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";

const FFMPEG_CORE_ASSET = /@ffmpeg\/core(-mt)?\/.*\.(wasm|js)(\?url)?$/;

export function isFfmpegCoreAsset(id: string): boolean {
  return FFMPEG_CORE_ASSET.test(id);
}

/** The desktop build keeps the core out of its code and puts it beside the page (`ffmpeg/`), read only when it is needed. */
export function stripFfmpegPlugin(isDesktop: boolean): Plugin {
  let root = "";
  return {
    name: "openreel-strip-ffmpeg",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
    },
    generateBundle() {
      if (!isDesktop) return;
      const core = createRequire(path.resolve(root, "../../packages/core/package.json"));
      for (const name of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) {
        this.emitFile({ type: "asset", fileName: `ffmpeg/${name}`, source: readFileSync(core.resolve(`@ffmpeg/core/dist/esm/${name}`)) });
      }
    },
    load(id: string): string | undefined {
      if (!isDesktop) return undefined;
      if (isFfmpegCoreAsset(id)) return 'export default "";';
      return undefined;
    },
  };
}
