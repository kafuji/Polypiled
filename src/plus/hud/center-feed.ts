import { create } from "zustand";
import { hudNow, hudTimeout } from "./hud-clock";
import { classifyImportantMessage, type ImportantMessage } from "./important-messages";

/**
 * Polypiled: the centre feed. Every message that goes into the log passes
 * through the middle of the screen once, here. Important ones (important-
 * messages.ts) are the same line drawn as a banner and kept longer: there is
 * no second copy elsewhere. Messages another HUD part says better (level up,
 * skills) are left out; hunger and paralysis lines give way to their
 * condition notice when it is posted (noteConditionNotice).
 *
 * - At most CENTER_FEED_MAX_LINES lines. The oldest plain line makes room
 *   first, then the oldest banner that is not deadly; a deadly line is never
 *   pushed out by a plain one. "+N" counts what was pushed out (it is all
 *   in the log).
 * - A line stays longer the longer the shown text is; Japanese reads slower
 *   per letter.
 * - Lines leave in the order they came, a little apart, never all at once.
 * - Times run on the HUD clock, so nothing leaves behind the pause menu.
 */

export const CENTER_FEED_MAX_LINES = 4;
/** The least time between two lines leaving. */
export const CENTER_FEED_STAGGER_MS = 320;
/** A condition line and its notice belong together when this close in time. */
const CONDITION_PAIRING_MS = 1500;

export interface CenterLine {
  readonly id: number;
  readonly text: string;
  /** Null for a plain line. */
  readonly important: ImportantMessage | null;
  readonly leaving: boolean;
}

interface FeedState {
  /** Oldest first. */
  readonly lines: readonly CenterLine[];
  /** Lines pushed out early since the feed was last empty. */
  readonly overflow: number;
}

export interface CenterFeedConfig {
  /** How long a short plain line stays (Options: live message display time). */
  readonly displayMs: number;
  /** Fade-out time (Options). */
  readonly fadeMs: number;
  /** Important lines are drawn as banners (Options: HUD banners). */
  readonly emphasis: boolean;
  readonly japanese: boolean;
  /** Letters of the text as shown (translated, with its original when that is shown too). */
  readonly measure: (text: string) => number;
}

let config: CenterFeedConfig = {
  displayMs: 3000,
  fadeMs: 520,
  emphasis: true,
  japanese: false,
  measure: (text) => text.length,
};

export function configureCenterFeed(next: Partial<CenterFeedConfig>): void {
  config = { ...config, ...next };
}

export const useCenterFeed = create<FeedState>(() => ({ lines: [], overflow: 0 }));

/** How long a line of `letters` shown letters stays before it starts to fade. */
export function centerLineLifetimeMs(
  letters: number,
  important: ImportantMessage | null,
  { displayMs, japanese }: Pick<CenterFeedConfig, "displayMs" | "japanese">,
): number {
  const base = Math.max(250, displayMs);
  const extraLetters = Math.max(0, letters - (japanese ? 18 : 32));
  const reading = Math.min(3500, extraLetters * (japanese ? 70 : 40));
  const plain = base + reading;
  if (!important) return plain;
  return Math.max(Math.round(plain * 1.5), important.kind === "deadly" ? 5000 : 3600);
}

let nextId = 1;
const timers = new Map<number, () => void>();
/** HUD-clock time each staying line would start fading on its own (arrival + lifetime). */
const naturalExpiries = new Map<number, number>();
/** HUD-clock time each staying line is due to start fading, after staggering. */
const expiries = new Map<number, number>();
/** Condition-route lines on screen: id → the condition key prefix and when it came. */
const conditionLines = new Map<number, { readonly prefix: string; readonly at: number }>();
/** When the notice for each condition key was last posted (HUD clock). */
const noticesPosted = new Map<string, number>();

function forget(id: number): void {
  timers.get(id)?.();
  timers.delete(id);
  expiries.delete(id);
  naturalExpiries.delete(id);
  conditionLines.delete(id);
}

function remove(id: number): void {
  forget(id);
  useCenterFeed.setState((state) => {
    const lines = state.lines.filter((line) => line.id !== id);
    return { lines, overflow: lines.length === 0 ? 0 : state.overflow };
  });
}

function startLeaving(id: number): void {
  expiries.delete(id);
  naturalExpiries.delete(id);
  useCenterFeed.setState((state) => ({
    lines: state.lines.map((line) => (line.id === id ? { ...line, leaving: true } : line)),
  }));
  timers.set(id, hudTimeout(() => remove(id), Math.max(120, config.fadeMs)));
}

/** Whether the line is left out because another HUD part always shows it. */
function shownElsewhere(important: ImportantMessage | null): boolean {
  return important !== null && (important.route === "levelup" || important.route === "enhance");
}

function noticePostedRecently(prefix: string, now: number): boolean {
  for (const [key, at] of noticesPosted) {
    if (key.startsWith(prefix) && now - at <= CONDITION_PAIRING_MS) return true;
  }
  return false;
}

/**
 * The condition notice for `key` (condition-help.ts) was just posted: a line
 * about the same condition that came a moment before goes, and one that
 * comes a moment after is left out.
 */
export function noteConditionNotice(key: string): void {
  const now = hudNow();
  noticesPosted.set(key, now);
  for (const [id, line] of [...conditionLines]) {
    if (key.startsWith(line.prefix) && now - line.at <= CONDITION_PAIRING_MS) remove(id);
  }
}

/** Which staying line makes room for a new one; null when the new line should give way itself. */
function pickVictim(staying: readonly CenterLine[], incoming: ImportantMessage | null): CenterLine | null {
  const plain = staying.find((line) => !line.important);
  if (plain) return plain;
  const notDeadly = staying.find((line) => line.important?.kind !== "deadly");
  if (notDeadly) return notDeadly;
  return incoming?.kind === "deadly" ? (staying[0] ?? null) : null;
}

export function pushCenterLine(message: string): void {
  const text = String(message || "").replace(/\s+/g, " ").trim();
  if (!text) return;
  const classified = classifyImportantMessage(text);
  if (shownElsewhere(classified)) return;
  const now = hudNow();
  const conditionPrefix = classified?.route === "condition" ? classified.condition ?? null : null;
  if (conditionPrefix && noticePostedRecently(conditionPrefix, now)) return;
  const important =
    config.emphasis && (classified?.route === "line" || classified?.route === "condition") ? classified : null;

  // Make room.
  const staying = useCenterFeed.getState().lines.filter((line) => !line.leaving);
  let overflow = 0;
  for (let excess = staying.length + 1 - CENTER_FEED_MAX_LINES; excess > 0; excess -= 1) {
    const victim = pickVictim(staying, important);
    if (!victim) {
      // Every line on screen is deadly: this one goes straight to "+N".
      useCenterFeed.setState((state) => ({ overflow: state.overflow + 1 }));
      return;
    }
    staying.splice(staying.indexOf(victim), 1);
    remove(victim.id);
    overflow += 1;
  }

  const lifetime = centerLineLifetimeMs(config.measure(text), important, config);
  const line: CenterLine = { id: nextId++, text, important, leaving: false };
  naturalExpiries.set(line.id, now + lifetime);
  if (conditionPrefix) conditionLines.set(line.id, { prefix: conditionPrefix, at: now });
  useCenterFeed.setState((state) => ({ lines: [...state.lines, line], overflow: state.overflow + overflow }));
  restagger(now);
}

/**
 * Times the lines on screen to leave oldest first, at least the stagger
 * apart, each no sooner than its own lifetime. Worked out from the lines on
 * screen only, so lines pushed out early make no one wait.
 */
function restagger(now: number): void {
  let previous = -Infinity;
  for (const line of useCenterFeed.getState().lines) {
    if (line.leaving) continue;
    const natural = naturalExpiries.get(line.id) ?? now;
    const expiry = Math.max(natural, previous + CENTER_FEED_STAGGER_MS);
    previous = expiry;
    if (expiries.get(line.id) === expiry) continue;
    expiries.set(line.id, expiry);
    timers.get(line.id)?.();
    timers.set(line.id, hudTimeout(() => {
      timers.delete(line.id);
      startLeaving(line.id);
    }, Math.max(0, expiry - now)));
  }
}

/** A new game, or leaving the game: the feed starts empty. */
export function clearCenterFeed(): void {
  for (const cancel of timers.values()) cancel();
  timers.clear();
  expiries.clear();
  naturalExpiries.clear();
  conditionLines.clear();
  noticesPosted.clear();
  useCenterFeed.setState({ lines: [], overflow: 0 });
}
