import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";

/**
 * Serves the MediaPipe runtime from the installed package under `person-finder/`, in the dev server, the web build and the
 * desktop app alike, so finding a person needs no internet. The models are in public/models/person.
 */
const FILES: Record<string, string> = {
  "vision_bundle.js": "vision_bundle.cjs",
  "vision_wasm_internal.js": "wasm/vision_wasm_internal.js",
  "vision_wasm_internal.wasm": "wasm/vision_wasm_internal.wasm",
};

export function personFinderPlugin(): Plugin {
  let dir = "";
  // The package's own source map comment points at a file that is not shipped.
  const read = (name: string) => name === "vision_bundle.js" ? Buffer.from(readFileSync(join(dir, FILES[name]), "utf8").replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n")) : readFileSync(join(dir, FILES[name]));
  return {
    name: "tutorcut-person-finder",
    configResolved(config) {
      const require = createRequire(join(config.root, "package.json"));
      dir = dirname(require.resolve("@mediapipe/tasks-vision"));
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? "").split("?")[0].replace(/^\/person-finder\//, "");
        if (!req.url?.startsWith("/person-finder/") || !(name in FILES)) return next();
        res.setHeader("Content-Type", name.endsWith(".wasm") ? "application/wasm" : "text/javascript");
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        res.end(read(name));
      });
    },
    generateBundle() {
      for (const name of Object.keys(FILES)) this.emitFile({ type: "asset", fileName: `person-finder/${name}`, source: read(name) });
    },
  };
}
