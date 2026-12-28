import { expect, test, type Page } from "@playwright/test";
import { importInput, openEditor } from "../helpers";
import { DURATION, SAID, TALK } from "../speech-fixture";

/** The real speech model on a recording where the place of every "um" is known. */
async function talkOnTimeline(page: Page): Promise<string> {
  await page.addInitScript(() => {
    localStorage.setItem("tutorcut-screen", "simple");
    localStorage.setItem("tutorcut-speech", JSON.stringify({ model: "fast", language: "en" }));
  });
  const seconds = () => `${Math.round(performance.now() / 1000)} s`;
  page.on("console", (message) => { if (message.type() === "error" || message.type() === "warning" || /whisper/i.test(message.text())) console.log(seconds(), message.type(), message.text().slice(0, 600)); });
  page.on("pageerror", (error) => console.log(seconds(), "page error", error.message));
  page.on("requestfailed", (request) => console.log(seconds(), "no answer", request.url().slice(0, 200), request.failure()?.errorText));
  page.on("response", (response) => { if (response.status() >= 400 || /huggingface|\.onnx|ort-wasm/.test(response.url())) console.log(seconds(), response.status(), response.url().slice(0, 200)); });
  await openEditor(page);
  await importInput(page).setInputFiles(TALK);
  await page.getByLabel("Select media talk-with-fillers.mp4").waitFor({ timeout: 60_000 });
  return page.evaluate(async () => {
    const state = () => (window as any).__openreelE2E.project.getState();
    for (const track of state().project.timeline.tracks) for (const clip of [...track.clips]) await state().removeClip(clip.id);
    const track = state().project.timeline.tracks.find((one: any) => one.type === "video");
    await state().addClip(track.id, state().project.mediaLibrary.items.find((one: any) => one.name === "talk-with-fillers.mp4").id, 0);
    return state().project.timeline.tracks.find((one: any) => one.id === track.id).clips[0].id;
  });
}

test("the speech model writes down every word with its own time, and finds the hesitations", async ({ page }) => {
  const clip = await talkOnTimeline(page);
  await page.locator(`[data-timeline-item-id="${clip}"]`).first().click({ button: "right", position: { x: 40, y: 15 } });
  await page.getByTestId("cut-fillers").click();
  // Says what it is doing, and stops at once when the app says that it did not work.
  const review = page.getByTestId("cut-review-sum"), failure = page.getByText("Couldn't listen to this clip");
  for (let before = "", i = 0; i < 12 * 30 && !(await review.isVisible()); i++) {
    const now = await page.locator(".cut-review").innerText({ timeout: 500 }).catch(() => "no bar");
    if (now !== before) console.log("bar:", (before = now).replace(/\s+/g, " "));
    if (await failure.isVisible()) throw new Error(`the app gave up: ${await failure.locator("xpath=ancestor::*[2]").innerText()}`);
    await page.waitForTimeout(2000);
  }
  await expect(review).toBeVisible();
  const zones = await page.locator(".cut-zone-body").evaluateAll((all) => all.map((one) => ({ name: one.getAttribute("aria-label")!, on: one.getAttribute("aria-pressed") === "true" })));
  console.log("found", JSON.stringify(zones));
  const cuts = zones.map((zone) => { const [, start, length] = /at ([\d.]+) s, ([\d.]+) s/.exec(zone.name)!; return { ...zone, start: Number(start), end: Number(start) + Number(length) }; });
  const said = SAID.map(([text, start, end]) => ({ text, start, end }));
  for (const word of said.filter((one) => one.text === "Um,")) {
    const cut = cuts.find((one) => one.on && one.start < word.end && one.end > word.start);
    expect(cut, `the "um" at ${word.start} s is cut`).toBeTruthy();
    expect(cut!.start).toBeLessThan(word.start + 0.08);
    expect(cut!.end).toBeGreaterThan(word.end - 0.08);
  }
  // No cut that starts on goes into a sentence.
  for (const cut of cuts.filter((one) => one.on))
    for (const sentence of said.filter((one) => !/^(Um|Uh)/.test(one.text)))
      expect(Math.min(cut.end, sentence.end) - Math.max(cut.start, sentence.start), `${cut.name} in "${sentence.text}"`).toBeLessThan(0.08);

  // The words as text, each at its place.
  await page.locator(".cut-review").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Captions", exact: true }).first().click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  await page.getByRole("button", { name: "Write down what is said" }).click();
  await page.locator("[data-word-index]").first().waitFor({ timeout: 5 * 60_000 });
  const words = await page.locator("[data-word-index]").evaluateAll((all) => all.map((one) => ({ text: one.textContent!, start: Number(one.getAttribute("data-word-start")), end: Number(one.getAttribute("data-word-end")) })));
  console.log("words", JSON.stringify(words.map((one) => [one.text, one.start, one.end])));
  const at = (text: string, after = 0) => words.find((one) => one.start >= after && one.text.toLowerCase().replace(/\W/g, "") === text)!;
  for (const [text, truth] of [["today", 0.18], ["first", 4.47], ["simple", 11.4], ["everything", 13.2]] as const) expect(Math.abs(at(text).start - truth), text).toBeLessThan(0.35);
  expect(words.at(-1)!.end).toBeLessThanOrEqual(DURATION);
});
