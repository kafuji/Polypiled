import { useCallback, useRef, type ReactNode } from "react";
import { create } from "zustand";
import { trackElementEdge } from "../../game/helpers/track-element-edge";
import { hudNow, hudTimeout } from "./hud-clock";

/**
 * Polypiled: one place that decides where the HUD's passing notices go.
 * A feature calls notify() with a lane and a lifetime; the lane lays its
 * entries out in a column that knows the rest of the screen (the play area,
 * the minimap), replaces an entry with the same key, and times entries on
 * the HUD clock, which stands still while the HUD is hidden.
 *
 * Lanes (positions in hud.css, `.nh3d-hud-lane-*`):
 * - top: under the stats bar, centred, one at a time: the level title card,
 *   then achievements, in turn. An achievement about the level just entered
 *   joins the title card as its last line (amendNotification).
 * - right: under the minimap, right edge: new conditions; when full the
 *   oldest goes.
 * The top lane publishes its bottom edge (--nh3d-hud-top-lane-bottom); the
 * centre feed's column starts below it.
 */
export type HudLane = "top" | "right";

export interface HudNotificationInput {
  readonly lane: HudLane;
  /** Same key: the newer entry replaces the older one. */
  readonly key?: string;
  /** For amendNotification: what the entry is (for example "level-title"). */
  readonly group?: string;
  /** Goes to the front of the lane's queue. */
  readonly priority?: boolean;
  readonly ttlMs: number;
  /** Extra class on the entry wrapper (for its look). */
  readonly className?: string;
  readonly render: () => ReactNode;
}

export interface HudNotification extends HudNotificationInput {
  readonly id: number;
  readonly createdAt: number;
  /** Waiting for its turn in the lane (not on screen yet). */
  readonly queued: boolean;
  /** Lines added after it was posted. */
  readonly extras: readonly (() => ReactNode)[];
}

interface HostState {
  readonly entries: readonly HudNotification[];
}

/** Entries a lane shows at once. */
export const HUD_LANE_CAPACITY: Readonly<Record<HudLane, number>> = { top: 1, right: 4 };
/** Entries a lane keeps waiting; 0: when full, the oldest on screen goes instead. */
export const HUD_LANE_QUEUE: Readonly<Record<HudLane, number>> = { top: 4, right: 0 };

export const useNotificationHost = create<HostState>(() => ({ entries: [] }));

let nextId = 1;
const cancels = new Map<number, () => void>();
/** HUD-clock time each shown entry is due to go. */
const expiries = new Map<number, number>();

function setEntries(update: (entries: readonly HudNotification[]) => readonly HudNotification[]): void {
  useNotificationHost.setState((state) => ({ entries: update(state.entries) }));
}

function arm(id: number, ms: number): void {
  cancels.get(id)?.();
  expiries.set(id, hudNow() + ms);
  cancels.set(id, hudTimeout(() => dismiss(id), ms));
}

function drop(ids: readonly number[]): void {
  if (ids.length === 0) return;
  for (const id of ids) {
    cancels.get(id)?.();
    cancels.delete(id);
    expiries.delete(id);
  }
  const gone = new Set(ids);
  setEntries((entries) => entries.filter((entry) => !gone.has(entry.id)));
}

/** Brings waiting entries on screen while the lane has room. */
function promote(lane: HudLane): void {
  for (;;) {
    const inLane = useNotificationHost.getState().entries.filter((entry) => entry.lane === lane);
    const shown = inLane.filter((entry) => !entry.queued).length;
    const next = inLane.find((entry) => entry.queued);
    if (!next || shown >= HUD_LANE_CAPACITY[lane]) return;
    const now = hudNow();
    setEntries((entries) => entries.map((entry) => (entry.id === next.id ? { ...entry, queued: false, createdAt: now } : entry)));
    arm(next.id, next.ttlMs);
  }
}

/** Posts an entry; returns its id, or -1 when the lane's queue holds only priority entries. */
export function notify(input: HudNotificationInput): number {
  const { entries } = useNotificationHost.getState();
  const replaced = input.key ? entries.filter((other) => other.lane === input.lane && other.key === input.key).map((other) => other.id) : [];
  drop(replaced);

  const inLane = useNotificationHost.getState().entries.filter((other) => other.lane === input.lane);
  const shown = inLane.filter((other) => !other.queued);
  const waiting = inLane.filter((other) => other.queued);
  const queueLimit = HUD_LANE_QUEUE[input.lane];
  const roomNow = shown.length < HUD_LANE_CAPACITY[input.lane];
  if (!roomNow && queueLimit === 0) drop(shown.slice(0, shown.length + 1 - HUD_LANE_CAPACITY[input.lane]).map((other) => other.id));
  const queued = !roomNow && queueLimit > 0;
  if (queued && waiting.length >= queueLimit) {
    // A full queue loses its oldest ordinary entry; priority entries (the title card) stay.
    const ordinary = waiting.filter((other) => !other.priority);
    if (ordinary.length === 0 && !input.priority) return -1;
    const victims = ordinary.length > 0 ? ordinary : waiting;
    drop(victims.slice(0, waiting.length + 1 - queueLimit).map((other) => other.id));
  }

  const entry: HudNotification = { ...input, id: nextId++, createdAt: hudNow(), queued, extras: [] };
  setEntries((current) => {
    if (!queued || !input.priority) return [...current, entry];
    const firstWaiting = current.findIndex((other) => other.lane === input.lane && other.queued);
    if (firstWaiting < 0) return [...current, entry];
    return [...current.slice(0, firstWaiting), entry, ...current.slice(firstWaiting)];
  });
  if (!queued) arm(entry.id, input.ttlMs);
  return entry.id;
}

/**
 * Adds a line to the newest entry of `group` that is on screen or waiting,
 * keeping it up at least `extendMs` more. False when there is none.
 */
export function amendNotification(group: string, line: () => ReactNode, extendMs: number): boolean {
  const target = [...useNotificationHost.getState().entries].reverse().find((entry) => entry.group === group);
  if (!target) return false;
  let ttlMs = target.ttlMs;
  if (!target.queued) {
    const now = hudNow();
    const remaining = Math.max(0, (expiries.get(target.id) ?? now) - now);
    if (remaining < extendMs) {
      ttlMs = Math.round(now - target.createdAt + extendMs);
      arm(target.id, extendMs);
    }
  } else {
    ttlMs = Math.max(ttlMs, extendMs);
  }
  setEntries((entries) => entries.map((entry) => (entry.id === target.id ? { ...entry, ttlMs, extras: [...entry.extras, line] } : entry)));
  return true;
}

export function dismiss(id: number): void {
  const entry = useNotificationHost.getState().entries.find((other) => other.id === id);
  drop([id]);
  if (entry) promote(entry.lane);
}

/** A new game: nothing from the last one stays up. */
export function clearNotifications(): void {
  drop(useNotificationHost.getState().entries.map((entry) => entry.id));
}

export function HudLaneView({ lane, live }: { readonly lane: HudLane; readonly live?: "polite" | "assertive" }) {
  const entries = useNotificationHost((state) => state.entries);
  const untrack = useRef<(() => void) | null>(null);
  // The top lane tells the centre feed where it ends.
  const laneRef = useCallback(
    (element: HTMLDivElement | null) => {
      untrack.current?.();
      untrack.current = null;
      if (element && lane === "top") untrack.current = trackElementEdge(element, "--nh3d-hud-top-lane-bottom", (rect) => rect.bottom);
    },
    [lane],
  );
  const shown = entries.filter((entry) => entry.lane === lane && !entry.queued);
  if (shown.length === 0) return null;
  return (
    <div className={`nh3d-hud-lane nh3d-hud-lane-${lane}`} aria-live={live} ref={laneRef}>
      {shown.map((entry) => (
        <div
          className={`nh3d-hud-lane-entry${entry.className ? ` ${entry.className}` : ""}`}
          key={entry.id}
          style={{ ["--nh3d-hud-entry-ttl" as string]: `${entry.ttlMs}ms` }}
        >
          {entry.render()}
          {entry.extras.map((extra, index) => (
            <div className="nh3d-hud-lane-extra" key={index}>
              {extra()}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
