/**
 * Polypiled: where a thrown object or a ray would go from the hero, worked
 * out only from what the hero knows of the map (remembered terrain and the
 * monsters they sense). Pure so it can be tested; LineOfFire draws it.
 */

export type LineOfFireKind = "throw" | "ray";

export interface LineOfFireMap {
  /** Whether something flying can pass through the square. */
  passable(x: number, y: number): boolean;
  /** Whether the square is a doorway (nothing passes it diagonally). */
  doorway(x: number, y: number): boolean;
  /** A monster the hero senses there, if any. */
  monster(x: number, y: number): { readonly friendly: boolean } | null;
}

export interface LineOfFireStep {
  readonly x: number;
  readonly y: number;
  /** Squares travelled so far, 1 for the first. */
  readonly distance: number;
  /** A ray turned back here. */
  readonly bounce: boolean;
  /** A pet or peaceful monster stands here. */
  readonly friendly: boolean;
  /** A hostile or unknown monster stands here. */
  readonly hostile: boolean;
}

export interface LineOfFireTrace {
  readonly steps: readonly LineOfFireStep[];
  /** A pet or peaceful monster would be hit first (throw) or at all (ray). */
  readonly endangersFriend: boolean;
}

/** Thrown objects fly about this far; the real range depends on the object and Strength. */
export const THROW_REACH = 10;
/** The longest a ray can travel (NetHack: 7 to 13 squares). */
export const RAY_REACH = 13;

export function traceLineOfFire(
  startX: number,
  startY: number,
  dx: number,
  dy: number,
  kind: LineOfFireKind,
  map: LineOfFireMap,
): LineOfFireTrace {
  const steps: LineOfFireStep[] = [];
  let endangersFriend = false;
  if (dx === 0 && dy === 0) return { steps, endangersFriend };
  let x = startX;
  let y = startY;
  let range = kind === "ray" ? RAY_REACH : THROW_REACH;
  let distance = 0;
  let firstMonsterSeen = false;
  let guard = 64;
  while (range > 0 && guard-- > 0) {
    const nx = x + dx;
    const ny = y + dy;
    const diagonalDoor = dx !== 0 && dy !== 0 && (map.doorway(nx, ny) || map.doorway(x, y));
    if (!map.passable(nx, ny) || diagonalDoor) {
      if (kind !== "ray") break;
      // NetHack's buzz(): straight rays come back; diagonal ones flip the
      // blocked component when the square beside lets them through.
      if (dx === 0 || dy === 0) {
        dx = -dx;
        dy = -dy;
      } else if (map.passable(nx, y) && !map.doorway(nx, y)) {
        dy = -dy;
      } else if (map.passable(x, ny) && !map.doorway(x, ny)) {
        dx = -dx;
      } else {
        dx = -dx;
        dy = -dy;
      }
      range -= 1;
      if (steps.length > 0) {
        const last = steps[steps.length - 1];
        steps[steps.length - 1] = { ...last, bounce: true };
      }
      continue;
    }
    x = nx;
    y = ny;
    distance += 1;
    range -= 1;
    // A ray that bounces back through the hero's own square hits the hero.
    const monster = x === startX && y === startY ? { friendly: true } : map.monster(x, y);
    const friendly = monster?.friendly === true;
    const hostile = monster !== null && !friendly;
    steps.push({ x, y, distance, bounce: false, friendly, hostile });
    if (monster) {
      if (kind === "throw") {
        if (!firstMonsterSeen && friendly) endangersFriend = true;
        firstMonsterSeen = true;
        break; // a thrown object stops at the first monster it reaches
      }
      if (friendly) endangersFriend = true;
    }
  }
  return { steps, endangersFriend };
}
