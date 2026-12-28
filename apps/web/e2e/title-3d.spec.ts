import { expect, test, type Page } from "@playwright/test";
import { seek } from "./helpers";
import { compare, PROGRAM, startWithVideo } from "./monitor-parity";

const LOOKS = ["Gold", "Chrome", "Copper", "Dark steel", "Glass", "Neon", "Plastic", "Stone", "Wood", "Lava"];
const MOVES = ["Sway", "Still", "Push in", "Orbit", "Fly in", "Stand up", "Spin", "Slam", "Fly through"];
const titles = (page: Page) => page.evaluate(() => ((window as any).__openreelE2E.project.getState().project.textClips ?? []).map((clip: any) => ({ text: clip.text, look: clip.text3d?.look, move: clip.text3d?.move, on: Boolean(clip.text3d?.enabled) })));
const undo = (page: Page) => page.evaluate(() => (window as any).__openreelE2E.project.getState().undo());
const panel = (page: Page) => page.getByRole("button", { name: "Callouts", exact: true }).first().click();

for (let half = 0; half < 2; half++) {
  test(`3D titles look the same in the preview and the export, in every material and movement (part ${half + 1}/2)`, async ({ page }) => {
    test.setTimeout(600_000);
    await startWithVideo(page);
    await seek(page, 0.4);
    expect((await compare(page, true)).apart, "with no title").toBeLessThan(3);
    await panel(page);
    for (const [i, look] of LOOKS.entries()) {
      if (i % 2 !== half) continue;
      const move = MOVES[i % MOVES.length];
      await seek(page, 0);
      await page.getByRole("button", { name: `Add 3D title: ${look}` }).click();
      await expect.poll(async () => (await titles(page)).length).toBe(1);
      if (move !== "Sway") {
        await page.getByRole("combobox", { name: "Movement" }).click();
        await page.getByRole("option", { name: move, exact: true }).click();
      }
      // On its way in, resting, and leaving.
      for (const time of [0.4, 2.5, 4.7]) {
        await seek(page, time);
        const { apart, acts } = await compare(page);
        console.log(`[3d titles] ${look}, ${move} at ${time} s: ${apart.toFixed(2)}, changes the picture by ${acts.toFixed(2)}`);
        expect.soft(apart, `${look}, ${move} at ${time} s`).toBeLessThan(3);
        if (time === 2.5) expect.soft(acts, `${look} is there`).toBeGreaterThan(1);
      }
      for (let steps = 0; steps < 4 && (await titles(page)).length; steps++) await undo(page);
      expect(await titles(page)).toEqual([]);
    }
  });
}

test("a normal title becomes 3D and back, each in one step, and stays 3D after the app was closed", async ({ page }) => {
  test.setTimeout(300_000);
  await startWithVideo(page);
  await panel(page);
  await page.getByRole("button", { name: "Add plain text" }).click();
  await expect.poll(async () => (await titles(page)).length).toBe(1);
  const tiles = page.getByRole("group", { name: "3D title" });
  await tiles.getByRole("button", { name: "Chrome" }).click();
  await expect.poll(() => titles(page)).toEqual([{ text: "New Title", look: "chrome", move: "sway", on: true }]);
  await undo(page);
  await expect.poll(() => titles(page)).toMatchObject([{ on: false }]);
  await tiles.getByRole("button", { name: "Lava" }).click();
  await tiles.getByRole("button", { name: "None" }).click();
  await expect.poll(() => titles(page)).toMatchObject([{ on: false }]);
  await tiles.getByRole("button", { name: "Wood" }).click();
  await page.getByRole("combobox", { name: "Movement" }).click();
  await page.getByRole("option", { name: "Slam" }).click();
  const wood = [{ text: "New Title", look: "wood", move: "slam", on: true }];
  await expect.poll(() => titles(page)).toEqual(wood);
  await page.evaluate(() => (window as any).__openreelE2E.project.getState().forceSave());
  await page.reload();
  await page.getByRole("button", { name: "Open my project" }).click();
  await page.locator(PROGRAM).waitFor({ timeout: 90_000 });
  await expect.poll(() => titles(page), { timeout: 30_000 }).toEqual(wood);
});
