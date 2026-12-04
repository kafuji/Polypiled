import type { ReactNode } from "react";
import { create } from "zustand";
import { hudNow, hudTimeout } from "./hud-clock";

/**
 * Polypiled: one place that decides where the HUD's passing notices go.
 * A feature calls notify() with a lane and a lifetime; the lane lays its
 * entries out in a column that knows the rest of the screen (the play area,
 * the minimap), drops the oldest when full, replaces an entry with the same
 * key, and times entries on the HUD clock, which stands still while the
 * HUD is hidden.
 *
 * Lanes (positions in hud.css, `.nh3d-hud-lane-*`):
 * - top: under the stats bar, centred: achievements.
 * - right: under the minimap, right edge: new conditions.
 * Later phases move the centre feed, the title card and the bottom notes here.
 */
export type HudLane = "top" | "right";

export interface HudNotificationInput {
  readonly lane: HudLane;
  /** Same key: the newer entry replaces the older one. */
  readonly key?: string;
  readonly ttlMs: number;
  /** Extra class on the entry wrapper (for its look). */
  readonly className?: string;
  readonly render: () => ReactNode;
}

export interface HudNotification extends HudNotificationInput {
  readonly id: number;
  readonly createdAt: number;
}

interface HostState {
  readonly entries: readonly HudNotification[];
}

/** Entries a lane keeps at once; the oldest goes first. */
export const HUD_LANE_CAPACITY: Readonly<Record<HudLane, number>> = { top: 3, right: 4 };

export const useNotificationHost = create<HostState>(() => ({ entries: [] }));

let nextId = 1;
const cancels = new Map<number, () => void>();

function drop(ids: readonly number[]): void {
  if (ids.length === 0) return;
  for (const id of ids) {
    cancels.get(id)?.();
    cancels.delete(id);
  }
  const gone = new Set(ids);
  useNotificationHost.setState((state) => ({ entries: state.entries.filter((entry) => !gone.has(entry.id)) }));
}

export function notify(input: HudNotificationInput): number {
  const entry: HudNotification = { ...input, id: nextId++, createdAt: hudNow() };
  const { entries } = useNotificationHost.getState();
  const replaced = input.key ? entries.filter((other) => other.lane === input.lane && other.key === input.key).map((other) => other.id) : [];
  drop(replaced);
  const inLane = useNotificationHost.getState().entries.filter((other) => other.lane === input.lane);
  const overflow = inLane.length + 1 - HUD_LANE_CAPACITY[input.lane];
  if (overflow > 0) drop(inLane.slice(0, overflow).map((other) => other.id));
  useNotificationHost.setState((state) => ({ entries: [...state.entries, entry] }));
  cancels.set(entry.id, hudTimeout(() => dismiss(entry.id), input.ttlMs));
  return entry.id;
}

export function dismiss(id: number): void {
  drop([id]);
}

/** A new game: nothing from the last one stays up. */
export function clearNotifications(): void {
  drop(useNotificationHost.getState().entries.map((entry) => entry.id));
}

export function HudLaneView({ lane, live }: { readonly lane: HudLane; readonly live?: "polite" | "assertive" }) {
  const entries = useNotificationHost((state) => state.entries);
  const shown = entries.filter((entry) => entry.lane === lane);
  if (shown.length === 0) return null;
  return (
    <div className={`nh3d-hud-lane nh3d-hud-lane-${lane}`} aria-live={live}>
      {shown.map((entry) => (
        <div
          className={`nh3d-hud-lane-entry${entry.className ? ` ${entry.className}` : ""}`}
          key={entry.id}
          style={{ ["--nh3d-hud-entry-ttl" as string]: `${entry.ttlMs}ms` }}
        >
          {entry.render()}
        </div>
      ))}
    </div>
  );
}
