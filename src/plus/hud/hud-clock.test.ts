import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hudNow, hudTimeout, isHudPaused, resetHudClockForTest, setHudPauseReason } from "./hud-clock";
import { amendNotification, clearNotifications, HUD_LANE_CAPACITY, notify, useNotificationHost } from "./notification-host";

beforeEach(() => {
  vi.useFakeTimers();
  resetHudClockForTest();
});

afterEach(() => {
  clearNotifications();
  resetHudClockForTest();
  vi.useRealTimers();
});

describe("hud clock", () => {
  it("fires after its time when nothing holds it", () => {
    const callback = vi.fn();
    hudTimeout(callback, 1000);
    vi.advanceTimersByTime(999);
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(callback).toHaveBeenCalledOnce();
  });

  it("stands still while held and owes the rest afterwards", () => {
    const callback = vi.fn();
    hudTimeout(callback, 1000);
    vi.advanceTimersByTime(400);
    setHudPauseReason("hidden", true);
    const before = hudNow();
    vi.advanceTimersByTime(5000);
    expect(hudNow()).toBeCloseTo(before, 0);
    expect(callback).not.toHaveBeenCalled();
    setHudPauseReason("hidden", false);
    vi.advanceTimersByTime(599);
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(callback).toHaveBeenCalledOnce();
  });

  it("runs only when no reason holds it", () => {
    setHudPauseReason("hidden", true);
    setHudPauseReason("plus-modal", true);
    setHudPauseReason("hidden", false);
    expect(isHudPaused()).toBe(true);
    setHudPauseReason("plus-modal", false);
    expect(isHudPaused()).toBe(false);
  });

  it("does not fire once cancelled", () => {
    const callback = vi.fn();
    const cancel = hudTimeout(callback, 100);
    cancel();
    cancel();
    vi.advanceTimersByTime(1000);
    expect(callback).not.toHaveBeenCalled();
  });
});

describe("notification host", () => {
  const entries = () => useNotificationHost.getState().entries;

  it("drops an entry when its time is up, on the HUD clock", () => {
    notify({ lane: "right", ttlMs: 1000, render: () => null });
    setHudPauseReason("hidden", true);
    vi.advanceTimersByTime(3000);
    expect(entries()).toHaveLength(1);
    setHudPauseReason("hidden", false);
    vi.advanceTimersByTime(1001);
    expect(entries()).toHaveLength(0);
  });

  it("replaces an entry with the same key", () => {
    notify({ lane: "right", key: "condition:Stun", ttlMs: 1000, render: () => "a" });
    notify({ lane: "right", key: "condition:Stun", ttlMs: 1000, render: () => "b" });
    expect(entries()).toHaveLength(1);
    expect(entries()[0].render()).toBe("b");
  });

  it("keeps the right lane to its capacity, dropping the oldest", () => {
    const capacity = HUD_LANE_CAPACITY.right;
    for (let index = 0; index < capacity + 2; index += 1) {
      notify({ lane: "right", ttlMs: 1000, render: () => index });
    }
    const right = entries().filter((entry) => entry.lane === "right");
    expect(right).toHaveLength(capacity);
    expect(right[0].render()).toBe(2);
  });

  it("shows the top lane one at a time, the rest in turn, a priority entry first", () => {
    notify({ lane: "top", ttlMs: 1000, render: () => "achievement 1" });
    notify({ lane: "top", ttlMs: 1000, render: () => "achievement 2" });
    notify({ lane: "top", ttlMs: 1000, priority: true, render: () => "title" });
    const shown = () => entries().filter((entry) => !entry.queued).map((entry) => entry.render());
    expect(shown()).toEqual(["achievement 1"]);
    vi.advanceTimersByTime(1001);
    expect(shown()).toEqual(["title"]);
    vi.advanceTimersByTime(1001);
    expect(shown()).toEqual(["achievement 2"]);
    vi.advanceTimersByTime(1001);
    expect(entries()).toHaveLength(0);
  });

  it("keeps a waiting priority entry when the queue overflows", () => {
    notify({ lane: "top", ttlMs: 1000, render: () => "on screen" });
    notify({ lane: "top", ttlMs: 1000, priority: true, render: () => "title" });
    for (let index = 0; index < 6; index += 1) notify({ lane: "top", ttlMs: 1000, render: () => `achievement ${index}` });
    expect(entries().some((entry) => entry.render() === "title")).toBe(true);
    expect(entries().filter((entry) => entry.queued)).toHaveLength(4);
  });

  it("adds a line to an entry of a group and keeps it up long enough to read", () => {
    notify({ lane: "top", group: "level-title", ttlMs: 1000, render: () => "Minetown" });
    vi.advanceTimersByTime(900);
    expect(amendNotification("level-title", () => "Reached Minetown", 2000)).toBe(true);
    expect(entries()[0].extras).toHaveLength(1);
    vi.advanceTimersByTime(1500);
    expect(entries()).toHaveLength(1);
    vi.advanceTimersByTime(501);
    expect(entries()).toHaveLength(0);
    expect(amendNotification("level-title", () => "late", 2000)).toBe(false);
  });
});
