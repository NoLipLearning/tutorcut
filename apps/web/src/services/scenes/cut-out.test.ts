import { describe, expect, it } from "vitest";
import { tidyShape } from "./cut-out";

const W = 40, H = 40;
const drawn = (at: (x: number, y: number) => number) => Uint8ClampedArray.from({ length: W * H }, (_, i) => at(i % W, Math.floor(i / W)));
const body = (x: number, y: number) => x >= 10 && x < 30 && y >= 5;

describe("tidyShape", () => {
  it("closes small holes, keeps real gaps and drops crumbs", () => {
    const hole = (x: number, y: number) => x >= 18 && x < 20 && y >= 20 && y < 22, gap = (x: number, y: number) => x >= 12 && x < 17 && y >= 10 && y < 18, crumb = (x: number, y: number) => x === 2 && y === 2;
    const shape = tidyShape(drawn((x, y) => ((body(x, y) && !hole(x, y) && !gap(x, y)) || crumb(x, y) ? 255 : 0)), W, H)!;
    const at = (x: number, y: number) => shape[y * W + x];
    expect([at(18, 20), at(14, 14), at(2, 2), at(25, 30), at(0, 39)]).toEqual([255, 0, 0, 255, 0]);
  });
  it("finds nobody in an empty or nearly empty picture", () => {
    expect(tidyShape(drawn(() => 0), W, H)).toBeNull();
    expect(tidyShape(drawn((x, y) => (x < 4 && y < 4 ? 255 : 0)), W, H)).toBeNull();
  });
});
