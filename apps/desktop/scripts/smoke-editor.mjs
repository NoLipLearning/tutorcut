// Import a clip and open the Inspector, the chat editor and every menu language in the app.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { desktop, expect, startApp } from "./lib/smoke-app.mjs";

const profile = await mkdtemp(path.join(tmpdir(), "openreel-panel-smoke-"));
const { app, inEditor, clickControl, newProjectWithClip } = await startApp(profile);
try {
  await newProjectWithClip();
  await clickControl('button,[role="button"]',"Select clip practice-cells",true);
  await expect.poll(() => inEditor(`!!document.querySelector('.workspace-inspector-tab-stack[data-clip-type="video"]')`)).toBe(true);
  await clickControl('[role="menuitem"]',"View");
  await clickControl('[role="menuitem"]',"Show every panel",true);
  if (await inEditor('Boolean(document.querySelector("button.workspace-compact-menu")?.getClientRects().length)')) {
    await clickControl("button", "Application menu");
  }
  await clickControl('[role="menuitem"]',"View");
  await clickControl('[role="menuitem"]',"AI assist",true);
  await expect.poll(() => inEditor('document.body.innerText.includes("Edit by chatting")'), { message: "Show the chat editor", timeout: 90_000 }).toBe(true);
  console.log("Desktop AI assistant and video clip Inspector loaded.");
  // Exercise the built main process, including the JSON files resolved from
  // the installed app's archive. A source-only test misses packaging errors.
  for (const locale of ["cs", "fr", "tr", "vi", "zh-CN", "en"]) {
    const expected = locale === "en" ? "File" : JSON.parse(
      await readFile(path.join(desktop, "../../packages/i18n/src", locale + ".json"), "utf8"),
    ).File;
    const selection = JSON.stringify({ preference: locale, locale });
    await inEditor(`window.openreel.language.set(${selection})`);
    const menu = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map(item => item.label));
    expect(menu).toContain(expected);
  }
  console.log("All six desktop menu languages loaded.");
} catch (error) {
  console.error("Recent renderer requests", await inEditor('performance.getEntriesByType("resource").slice(-14).map(r=>[r.name.split("/").pop(),Math.round(r.duration),r.responseStatus])').catch(String));
  console.error("Renderer", await inEditor("document.body.innerText.slice(0,3500)").catch(String));
  throw error;
} finally {
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.destroy(); }).catch(() => {});
  await app.close().catch(() => {});
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 });
}
