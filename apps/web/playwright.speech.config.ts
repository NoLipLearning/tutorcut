import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/** The speech model itself, downloaded as the app downloads it (about 100 MB). Run by .github/workflows/speech-model.yml. */
export default defineConfig({
  ...base,
  testDir: "./e2e/speech-model",
  timeout: 15 * 60_000,
  projects: [{ ...base.projects!.find((project) => project.name === "gpu")!, testIgnore: [], grep: /./ }],
});
