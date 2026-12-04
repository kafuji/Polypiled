/**
 * Polypiled: the HUD's own clock. It stands still while the HUD cannot be
 * seen (pause menu, a client dialog, a conversation page), so a banner or
 * notice that appeared just before is still there when the player comes
 * back. Every HUD lifetime goes through hudTimeout() instead of
 * window.setTimeout.
 */

const pauseReasons = new Set<string>();
let pausedSince = 0;
let pausedTotal = 0;
const listeners = new Set<(paused: boolean) => void>();

function realNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** Milliseconds of HUD time: real time minus the time spent paused. */
export function hudNow(): number {
  const now = realNow();
  return now - pausedTotal - (pauseReasons.size > 0 ? now - pausedSince : 0);
}

export function isHudPaused(): boolean {
  return pauseReasons.size > 0;
}

/** Holds (or releases) the clock for one reason; the clock runs when no reason holds it. */
export function setHudPauseReason(reason: string, paused: boolean): void {
  const wasPaused = pauseReasons.size > 0;
  if (paused) pauseReasons.add(reason);
  else pauseReasons.delete(reason);
  const isPaused = pauseReasons.size > 0;
  if (wasPaused === isPaused) return;
  const now = realNow();
  if (isPaused) pausedSince = now;
  else pausedTotal += now - pausedSince;
  for (const listener of listeners) listener(isPaused);
}

export function onHudPauseChange(listener: (paused: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Calls back after `ms` of HUD time. Returns a cancel function, which is
 * safe to call more than once.
 */
export function hudTimeout(callback: () => void, ms: number): () => void {
  const deadline = hudNow() + Math.max(0, ms);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;
  const arm = (): void => {
    if (done || isHudPaused()) return;
    timer = setTimeout(fire, Math.max(0, deadline - hudNow()));
  };
  const disarm = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const fire = (): void => {
    timer = null;
    if (done) return;
    // A pause that began between arming and firing leaves time owed.
    if (isHudPaused() || hudNow() < deadline - 1) {
      arm();
      return;
    }
    cancel();
    callback();
  };
  const offPause = onHudPauseChange((paused) => (paused ? disarm() : arm()));
  const cancel = (): void => {
    if (done) return;
    done = true;
    disarm();
    offPause();
  };
  arm();
  return cancel;
}

/** For tests: run the clock again with no reasons held. */
export function resetHudClockForTest(): void {
  pauseReasons.clear();
  pausedSince = 0;
  pausedTotal = 0;
  listeners.clear();
}
