import { onHudMessage, useHudStore } from "../../../plus/hud/hud-bus";

/**
 * Polypiled: holding `s` searches again and again. The first press searches
 * once as usual; while the key stays down a search is sent each time the
 * game has taken the previous one (the turn counter moved), and the run
 * stops by itself as soon as anything happens: a message, a new hostile in
 * view, lost HP, or a prompt. The HUD shows a ring with the count.
 */
const HOLD_DELAY_MS = 320;
const STEP_INTERVAL_MS = 90;
const STALL_TIMEOUT_MS = 900;

export interface HeldSearchDependencies {
  readonly sendSearch: () => void;
  readonly isBlocked: () => boolean;
  readonly currentHp: () => number;
}

export class HeldSearch {
  private holdTimer: number | null = null;
  private stepTimer: number | null = null;
  private running = false;
  private count = 0;
  private lastTurn = -1;
  private lastSentAt = 0;
  private hostiles = 0;
  private hp = 0;
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly dependencies: HeldSearchDependencies) {}

  /** Key went down (not an auto-repeat). The caller has already sent one search. */
  begin(): void {
    this.stop();
    this.holdTimer = window.setTimeout(() => this.start(), HOLD_DELAY_MS);
  }

  /** Key released, focus lost, or something else wants the keyboard. */
  stop(): void {
    if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
    if (this.stepTimer !== null) window.clearTimeout(this.stepTimer);
    this.holdTimer = null;
    this.stepTimer = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.running) {
      this.running = false;
      // Leave the final count on screen for a moment.
      const finalCount = this.count;
      window.setTimeout(() => {
        const state = useHudStore.getState();
        if (!this.running && state.heldSearch?.count === finalCount) state.setHeldSearch(null);
      }, 450);
    }
  }

  get active(): boolean {
    return this.holdTimer !== null || this.running;
  }

  private start(): void {
    this.holdTimer = null;
    if (this.dependencies.isBlocked()) return;
    const knowledge = useHudStore.getState().knowledge;
    this.running = true;
    this.count = 1;
    this.lastTurn = knowledge?.turn ?? -1;
    this.hostiles = knowledge?.level.hostiles.count ?? 0;
    this.hp = this.dependencies.currentHp();
    this.unsubscribe = onHudMessage(() => this.stop());
    useHudStore.getState().setHeldSearch({ count: this.count, startedAt: performance.now() });
    this.lastSentAt = 0;
    this.step();
  }

  private step(): void {
    if (!this.running) return;
    this.stepTimer = null;
    const knowledge = useHudStore.getState().knowledge;
    if (this.dependencies.isBlocked()) {
      this.stop();
      return;
    }
    const hostiles = knowledge?.level.hostiles.count ?? 0;
    if (hostiles > this.hostiles || this.dependencies.currentHp() < this.hp) {
      this.stop();
      return;
    }
    this.hostiles = hostiles;
    const now = performance.now();
    const turn = knowledge?.turn ?? -1;
    const tookPrevious = this.lastSentAt === 0 || turn !== this.lastTurn || now - this.lastSentAt > STALL_TIMEOUT_MS;
    if (tookPrevious) {
      this.count += 1;
      useHudStore.getState().setHeldSearch({ count: this.count, startedAt: now });
      this.lastTurn = turn;
      this.lastSentAt = now;
      this.dependencies.sendSearch();
    }
    this.stepTimer = window.setTimeout(() => this.step(), STEP_INTERVAL_MS);
  }
}
