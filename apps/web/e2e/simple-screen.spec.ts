import { expect, test } from "@playwright/test";

/** The everyday screen (tutorcut-screen = "simple"). The other specs run on the full screen. */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("tutorcut-screen")) localStorage.setItem("tutorcut-screen", "simple");
    localStorage.setItem("openreel-onboarding-complete", "true");
    localStorage.setItem("openreel-mograph-tour-complete", "true");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Horizontal/ }).click();
  await page.locator('canvas[aria-label^="Program frame"]').waitFor({ timeout: 60_000 });
});

test("every named tab opens its own panel", async ({ page }) => {
  const rail = page.getByRole("navigation", { name: "Editor tools" });
  for (const name of ["Library", "Callouts", "Transitions", "Animations", "Effects", "Audio", "Captions", "Media"]) {
    await rail.getByRole("button", { name, exact: true }).click();
    await expect(rail.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".workspace-assets").getByRole("heading", { name, exact: true, level: 2 })).toBeVisible();
  }
  await expect(page.getByText(/failed to load/i)).toHaveCount(0);
});

test("a title can be added, split, deleted and brought back from the timeline toolbar", async ({ page }) => {
  await page.getByRole("button", { name: "Callouts", exact: true }).click();
  await page.getByRole("button", { name: /Add plain text/ }).click();
  const titles = page.locator('[data-clip-kind="text"]');
  await expect(titles).toHaveCount(1);
  await titles.first().click();
  await page.evaluate(() => {
    const hook = (window as unknown as { __openreelE2E: { timeline: { getState(): { seekTo(time: number): void } } } }).__openreelE2E;
    hook.timeline.getState().seekTo(2);
  });
  await expect(page.locator(".simple-clock")).toContainText("0:02");
  await page.getByRole("button", { name: "Split at playhead" }).click();
  await expect(titles).toHaveCount(2);
  await titles.last().click();
  await page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Delete" }).click();
  await expect(titles).toHaveCount(1);
  await page.locator(".simple-timeline-toolbar").getByRole("button", { name: "Undo" }).click();
  await expect(titles).toHaveCount(2);
});

test("the full screen is one click away, and the choice is remembered", async ({ page }) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Show every panel" }).click();
  await expect(page.getByRole("button", { name: "Selection tool (V)" })).toBeVisible();
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: /Simple screen/ }).click();
  await expect(page.getByRole("button", { name: "Selection tool (V)" })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("tutorcut-screen"))).toBe("simple");
});
