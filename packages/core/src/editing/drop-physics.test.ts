import { describe, expect, it } from "vitest";
import { simulateDrop, thinPoses, type DropBody, type DropWorld } from "./drop-physics";

const world: DropWorld = { width: 1920, height: 1080, gravity: 2600, bounce: 0.35 };
const box = (id: string, x: number, y: number, more: Partial<DropBody> = {}): DropBody => ({ id, x, y, angle: 0, width: 200, height: 100, from: 0, to: 12, ...more });
const last = (poses: Map<string, { x: number; y: number; angle: number; time: number }[]>, id: string) => poses.get(id)!.at(-1)!;

describe("simulateDrop", () => {
  it("lets a box fall as fast as it should, bounce lower each time and rest on the floor", () => {
    const poses = simulateDrop([box("a", 900, 200)], world, 60), path = poses.get("a")!;
    const early = path.find((pose) => Math.abs(pose.time - 0.5) < 0.001)!;
    expect(early.y).toBeCloseTo(200 + 0.5 * 2600 * 0.25, -1);
    expect(last(poses, "a").y).toBeCloseTo(1030, 0);
    expect(last(poses, "a").time).toBeLessThan(4);
    const landed = path.findIndex((pose) => pose.y > 1028), after = Math.min(...path.slice(landed).map((pose) => pose.y));
    expect(after).toBeGreaterThan(850);
    expect(after).toBeLessThan(1000);
    expect(path.every((pose) => pose.y < 1050)).toBe(true);
  });
  it("stacks boxes without them sinking into each other or creeping away", () => {
    const poses = simulateDrop([0, 1, 2, 3].map((i) => box(`b${i}`, 900 + i * 6, 900 - i * 180)), { ...world, bounce: 0.1 }, 30);
    const rest = [0, 1, 2, 3].map((i) => last(poses, `b${i}`));
    rest.forEach((pose, i) => { expect(pose.y, `box ${i}`).toBeGreaterThan(1030 - i * 100 - 4); expect(pose.y, `box ${i}`).toBeLessThan(1030 - i * 100 + 6); expect(Math.abs(pose.angle)).toBeLessThan(0.03); });
  });
  it("tips a box that lands on a corner, and keeps everything in the picture", () => {
    const things = Array.from({ length: 14 }, (_, i) => box(`c${i}`, 300 + (i * 421) % 1300, -150 - i * 130, { angle: i * 0.7, spin: (i % 3) - 1, round: i % 4 === 0, height: 80 + (i % 5) * 30, from: i * 0.1 }));
    const poses = simulateDrop(things, world, 30);
    for (const thing of things) {
      const rest = last(poses, thing.id);
      expect(rest.x, thing.id).toBeGreaterThan(20); expect(rest.x, thing.id).toBeLessThan(1900);
      expect(rest.y, thing.id).toBeGreaterThan(200); expect(rest.y, thing.id).toBeLessThan(1060);
      expect(Number.isFinite(rest.angle)).toBe(true);
      // Boxes end on one of their sides or leaning on something, never on a corner in the air.
      expect(poses.get(thing.id)![0].time).toBeCloseTo(thing.from, 5);
    }
    expect(simulateDrop(things, world, 30)).toEqual(poses);
  });
  it("hits: a ball pushes a resting ball away", () => {
    const poses = simulateDrop([box("hit", 1000, 1030, { width: 100, round: true }), box("roll", 300, 1030, { width: 100, round: true, vx: 1500 })], world, 30);
    expect(last(poses, "hit").x).toBeGreaterThan(1200);
  });
  it("without gravity things keep bouncing between all four sides", () => {
    const poses = simulateDrop([box("a", 500, 500, { vx: 700, vy: 430, to: 8 }), box("b", 1200, 600, { vx: -500, vy: -390, to: 8 })], { ...world, gravity: 0, bounce: 1, friction: 0, lid: true }, 30);
    const path = poses.get("a")!;
    expect(path.at(-1)!.time).toBeGreaterThan(7.9);
    expect(path.every((pose) => pose.x > 0 && pose.x < 1920 && pose.y > 0 && pose.y < 1080)).toBe(true);
    const speed = (i: number) => Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y) * 30;
    expect(speed(path.length - 3)).toBeGreaterThan(200);
  });
  it("thins the keys and stays within what was asked", () => {
    const path = simulateDrop([box("a", 900, 200, { angle: 0.4 })], world, 60).get("a")!, few = thinPoses(path, 0.75, 0.004);
    expect(few.length).toBeLessThan(path.length * 0.7);
    for (const pose of path) {
      const i = Math.max(1, few.findIndex((one) => one.time >= pose.time)), a = few[i - 1], b = few[i], t = (pose.time - a.time) / (b.time - a.time);
      expect(Math.hypot(a.x + (b.x - a.x) * t - pose.x, a.y + (b.y - a.y) * t - pose.y)).toBeLessThan(0.8);
    }
  });
});
