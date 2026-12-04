import { afterEach, describe, expect, it } from "vitest";
import { gameNow, holdFrames, isFrameHeld, resetHitStopClockForTest } from "./hit-stop-clock";

describe("hit-stop clock", () => {
  afterEach(() => resetHitStopClockForTest());

  it("runs with real time when nothing holds it", () => {
    expect(gameNow(1000)).toBe(1000);
    expect(isFrameHeld(1000)).toBe(false);
  });

  it("stands still during a hold and resumes without a jump", () => {
    holdFrames(50, 1000);
    expect(isFrameHeld(1020)).toBe(true);
    expect(gameNow(1020)).toBe(1000);
    expect(isFrameHeld(1050)).toBe(false);
    expect(gameNow(1050)).toBe(1000);
    expect(gameNow(1100)).toBe(1050);
  });

  it("joins overlapping holds", () => {
    holdFrames(50, 1000);
    holdFrames(50, 1030);
    expect(isFrameHeld(1070)).toBe(true);
    expect(gameNow(1200)).toBe(1120);
  });
});
