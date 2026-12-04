import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetHudClockForTest, setHudPauseReason } from "./hud-clock";
import {
  CENTER_FEED_MAX_LINES,
  centerLineLifetimeMs,
  clearCenterFeed,
  configureCenterFeed,
  noteConditionNotice,
  pushCenterLine,
  useCenterFeed,
} from "./center-feed";

const lines = () => useCenterFeed.getState().lines;
const texts = () => lines().map((line) => line.text);

beforeEach(() => {
  vi.useFakeTimers();
  resetHudClockForTest();
  configureCenterFeed({ displayMs: 1000, fadeMs: 200, emphasis: true, japanese: false, measure: (text) => text.length });
});

afterEach(() => {
  clearCenterFeed();
  resetHudClockForTest();
  vi.useRealTimers();
});

describe("centre feed", () => {
  it("keeps at most four lines, pushing out plain ones before banners, and counts them", () => {
    pushCenterLine("You are slowing down.");
    for (let index = 1; index <= 5; index += 1) pushCenterLine(`Line ${index}.`);
    expect(lines()).toHaveLength(CENTER_FEED_MAX_LINES);
    expect(texts()).toEqual(["You are slowing down.", "Line 3.", "Line 4.", "Line 5."]);
    expect(useCenterFeed.getState().overflow).toBe(2);
  });

  it("draws important lines as banners only while banners are on", () => {
    pushCenterLine("You are slowing down.");
    configureCenterFeed({ emphasis: false });
    pushCenterLine("Your limbs are stiffening.");
    expect(lines().map((line) => line.important?.kind ?? null)).toEqual(["deadly", null]);
  });

  it("leaves out what another HUD part shows", () => {
    pushCenterLine("Welcome to experience level 2.");
    pushCenterLine("You feel more confident in your weapon skills.");
    pushCenterLine("The jackal turns to flee.");
    expect(texts()).toEqual(["The jackal turns to flee."]);
    expect(lines()[0].important).toBeNull();
  });

  it("lets lines that came together leave one after another, oldest first", () => {
    pushCenterLine("One.");
    pushCenterLine("Two.");
    vi.advanceTimersByTime(1001);
    expect(lines().map((line) => line.leaving)).toEqual([true, false]);
    vi.advanceTimersByTime(320); // "One." has faded out by now
    expect(lines().map((line) => [line.text, line.leaving])).toEqual([["Two.", true]]);
    vi.advanceTimersByTime(400);
    expect(lines()).toHaveLength(0);
    expect(useCenterFeed.getState().overflow).toBe(0);
  });

  it("stands still while the HUD clock is held", () => {
    pushCenterLine("One.");
    setHudPauseReason("hidden", true);
    vi.advanceTimersByTime(10_000);
    expect(lines()[0].leaving).toBe(false);
    setHudPauseReason("hidden", false);
    vi.advanceTimersByTime(1001);
    expect(lines()[0].leaving).toBe(true);
  });

  it("gives long lines, Japanese and banners more time", () => {
    const options = { displayMs: 1000, japanese: false };
    const short = centerLineLifetimeMs(6, null, options);
    const long = centerLineLifetimeMs(80, null, options);
    expect(short).toBe(1000);
    expect(long).toBeGreaterThan(short);
    expect(centerLineLifetimeMs(40, null, { ...options, japanese: true })).toBeGreaterThan(centerLineLifetimeMs(40, null, options));
    expect(centerLineLifetimeMs(6, { kind: "deadly", icon: "🗿", route: "line" }, options)).toBeGreaterThanOrEqual(5000);
  });

  it("does not make later lines wait for lines that were pushed out", () => {
    for (let index = 1; index <= 10; index += 1) pushCenterLine(`Line ${index}.`);
    expect(texts()).toEqual(["Line 7.", "Line 8.", "Line 9.", "Line 10."]);
    // The four on screen leave from 1 s on, 320 ms apart: not after the six pushed out.
    vi.advanceTimersByTime(1001);
    expect(lines().filter((line) => line.leaving)).toHaveLength(1);
    vi.advanceTimersByTime(3 * 320);
    expect(lines().every((line) => line.leaving)).toBe(true);
  });

  it("never lets a plain line push out a deadly one", () => {
    for (const text of ["You are slowing down.", "Your limbs are stiffening.", "You feel deathly sick.", "You're gasping for air."]) {
      pushCenterLine(text);
    }
    pushCenterLine("You miss the cockatrice.");
    expect(texts()).not.toContain("You miss the cockatrice.");
    expect(lines()).toHaveLength(4);
    expect(useCenterFeed.getState().overflow).toBe(1);
  });

  it("drops a hunger line once its condition notice is posted, and shows it when none comes", () => {
    pushCenterLine("You are beginning to feel hungry.");
    expect(texts()).toEqual(["You are beginning to feel hungry."]);
    noteConditionNotice("hunger:hungry");
    expect(lines()).toHaveLength(0);
    pushCenterLine("You feel hungry.");
    expect(lines()).toHaveLength(0);
    vi.advanceTimersByTime(5000);
    pushCenterLine("You feel hungry.");
    expect(texts()).toEqual(["You feel hungry."]);
    expect(lines()[0].important?.route).toBe("condition");
  });
});
