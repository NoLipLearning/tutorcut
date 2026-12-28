import { expect, it } from "vitest";
import { useTimelineStore } from "./timeline-store";

it("makes every track taller and shorter within limits, those sized by hand too", () => {
  const store = () => useTimelineStore.getState();
  store().setTrackHeight(62);
  store().setTrackHeightById("mine", 100);
  store().resizeTracks(1.2);
  expect(store().trackHeight).toBeCloseTo(74.4);
  expect(store().trackHeights.mine).toBeCloseTo(120);
  for (let i = 0; i < 20; i++) store().resizeTracks(1 / 1.2);
  expect(store().trackHeight).toBe(40);
  expect(store().trackHeights.mine).toBe(40);
});
