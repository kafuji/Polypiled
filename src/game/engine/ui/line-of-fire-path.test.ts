import { describe, expect, it } from "vitest";
import { RAY_REACH, THROW_REACH, traceLineOfFire, type LineOfFireMap } from "./line-of-fire-path";

/** A room x 1..9, y 1..5 surrounded by walls, with optional monsters. */
function room(monsters: Record<string, boolean> = {}, doors: string[] = []): LineOfFireMap {
  return {
    passable: (x, y) => x >= 1 && x <= 9 && y >= 1 && y <= 5,
    doorway: (x, y) => doors.includes(`${x},${y}`),
    monster: (x, y) => (`${x},${y}` in monsters ? { friendly: monsters[`${x},${y}`] } : null),
  };
}

describe("traceLineOfFire", () => {
  it("throws stop at the wall", () => {
    const trace = traceLineOfFire(2, 3, 1, 0, "throw", room());
    expect(trace.steps.map((step) => step.x)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(trace.steps.length).toBeLessThanOrEqual(THROW_REACH);
  });

  it("throws stop at the first monster and flag a pet in the way", () => {
    const trace = traceLineOfFire(2, 3, 1, 0, "throw", room({ "4,3": true, "6,3": false }));
    expect(trace.steps.map((step) => step.x)).toEqual([3, 4]);
    expect(trace.endangersFriend).toBe(true);
  });

  it("does not flag a hostile reached first", () => {
    const trace = traceLineOfFire(2, 3, 1, 0, "throw", room({ "4,3": false, "6,3": true }));
    expect(trace.endangersFriend).toBe(false);
    expect(trace.steps[trace.steps.length - 1]).toMatchObject({ x: 4, hostile: true });
  });

  it("rays bounce straight back off a wall and can hit the hero", () => {
    const trace = traceLineOfFire(7, 3, 1, 0, "ray", room());
    expect(trace.steps.find((step) => step.bounce)).toMatchObject({ x: 9, y: 3 });
    expect(trace.steps.some((step) => step.x === 7 && step.y === 3 && step.friendly)).toBe(true);
    expect(trace.endangersFriend).toBe(true);
    expect(trace.steps.length).toBeLessThanOrEqual(RAY_REACH);
  });

  it("rays pass through monsters", () => {
    const trace = traceLineOfFire(1, 3, 1, 0, "ray", room({ "3,3": false, "5,3": false }));
    // On the way out, then again on the way back after the bounce.
    expect(trace.steps.filter((step) => step.hostile).map((step) => step.x)).toEqual([3, 5, 5]);
  });

  it("nothing flies diagonally through a doorway", () => {
    const trace = traceLineOfFire(2, 2, 1, 1, "throw", room({}, ["3,3"]));
    expect(trace.steps).toEqual([]);
  });
});
