/**
 * Polypiled: the hit-stop clock. A big blow holds the frame for a moment
 * (src/plus/hud/impact.ts); time spent held is taken out of the game's
 * clock, so a move under way picks up where it stopped instead of jumping
 * ahead by the length of the hold.
 */

let holdStartMs: number | null = null;
let holdUntilMs = 0;
let heldTotalMs = 0;

function settle(nowMs: number): void {
  if (holdStartMs !== null && nowMs >= holdUntilMs) {
    heldTotalMs += holdUntilMs - holdStartMs;
    holdStartMs = null;
  }
}

/** Holds the frame loop still for `durationMs` from now (overlapping holds join). */
export function holdFrames(durationMs: number, nowMs: number = performance.now()): void {
  if (durationMs <= 0) return;
  settle(nowMs);
  if (holdStartMs === null) holdStartMs = nowMs;
  holdUntilMs = Math.max(holdUntilMs, nowMs + durationMs);
}

export function isFrameHeld(nowMs: number = performance.now()): boolean {
  settle(nowMs);
  return holdStartMs !== null;
}

/** performance.now() without the time spent held: what game animations run on. */
export function gameNow(nowMs: number = performance.now()): number {
  settle(nowMs);
  const holding = holdStartMs !== null ? nowMs - holdStartMs : 0;
  return nowMs - heldTotalMs - holding;
}

/** For tests. */
export function resetHitStopClockForTest(): void {
  holdStartMs = null;
  holdUntilMs = 0;
  heldTotalMs = 0;
}
