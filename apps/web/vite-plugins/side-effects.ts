import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const PACKAGES = ["core", "i18n", "ui", "agent", "collab"];

/** What a package's own package.json says about one of its files: true when loading it does something by itself. */
export function sideEffectsOf(packageDir: string, declared: unknown): (file: string) => boolean {
  if (typeof declared === "boolean") return () => declared;
  if (!Array.isArray(declared)) return () => true;
  if (declared.length === 0) return () => false;
  const patterns = declared.map((pattern: string) => {
    const glob = pattern.includes("/") ? pattern.replace(/^\.\//, "") : `**/${pattern}`;
    const parts: Record<string, string> = { "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*" };
    return new RegExp(`^${glob.replace(/\*\*\/|\*\*|\*|[.+?^${}()|[\]\\]/g, (part) => parts[part] ?? `\\${part}`)}$`);
  });
  return (file) => patterns.some((pattern) => pattern.test(file.slice(packageDir.length + 1)));
}

/**
 * Vite reads "sideEffects" for a relative import, but not for one through an alias (`@openreel/core`), and Rollup keeps the
 * answer of whichever import it meets first. On a busy machine that order changes, and with it which files share a chunk: the
 * desktop start screen was 1174 KB in one build and 1523 KB in the next, from the same source. Every file of our own packages
 * gets its package's answer here, whoever imports it.
 */
export function packageSideEffectsPlugin(packagesDir: string): Plugin {
  const rules = PACKAGES.map((name) => {
    const dir = path.join(packagesDir, name).split(path.sep).join("/");
    const declared = (JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { sideEffects?: unknown }).sideEffects;
    return { prefix: `${dir}/`, has: sideEffectsOf(dir, declared) };
  });
  return {
    name: "openreel-package-side-effects",
    apply: "build",
    transform(_code, id) {
      if (id.includes("?") || id.includes("/node_modules/")) return null;
      const rule = rules.find(({ prefix }) => id.startsWith(prefix));
      return rule ? { moduleSideEffects: rule.has(id) } : null;
    },
  };
}
