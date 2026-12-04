import { create } from "zustand";
import type { KnowledgeLevel, KnowledgeMonster } from "../../runtime/knowledge";

/**
 * Polypiled: what the HUD layer (src/plus/hud) needs from the engine. The
 * engine pushes game messages and a summary of each knowledge frame here;
 * banners, title cards, notices and sounds subscribe without the engine
 * knowing about them.
 */

type MessageListener = (text: string) => void;

const messageListeners = new Set<MessageListener>();

/** A game message that went into the log (raw English, before translation). */
export function emitHudMessage(text: string): void {
  for (const listener of messageListeners) {
    try {
      listener(text);
    } catch (error) {
      console.warn("[hud] message listener failed", error);
    }
  }
}

export function onHudMessage(listener: MessageListener): () => void {
  messageListeners.add(listener);
  return () => messageListeners.delete(listener);
}

type DamageListener = (kind: "dealt" | "taken", amount: number) => void;

const damageListeners = new Set<DamageListener>();

/** Damage the core tagged onto the newest message: dealt by or taken by the hero. */
export function emitHudDamage(kind: "dealt" | "taken", amount: number): void {
  for (const listener of damageListeners) {
    try {
      listener(kind, amount);
    } catch (error) {
      console.warn("[hud] damage listener failed", error);
    }
  }
}

export function onHudDamage(listener: DamageListener): () => void {
  damageListeners.add(listener);
  return () => damageListeners.delete(listener);
}

/** Polypiled: set while the frame loop should hold still (hit-stop); performance.now() ms. */
let frameHoldUntilMs = 0;

export function holdFrames(durationMs: number): void {
  frameHoldUntilMs = Math.max(frameHoldUntilMs, performance.now() + durationMs);
}

export function isFrameHeld(nowMs: number = performance.now()): boolean {
  return nowMs < frameHoldUntilMs;
}

export interface HudKnowledgeSummary {
  readonly turn: number;
  readonly heroX: number;
  readonly heroY: number;
  readonly level: KnowledgeLevel;
  readonly monsters: readonly KnowledgeMonster[];
}

/** Why a click-travel stopped short (engine/ui/travel-stop.ts). */
export interface HudStopReason {
  readonly kind: "monster" | "objects" | "message" | "other";
  readonly x: number;
  readonly y: number;
  readonly message: string | null;
  readonly at: number;
}

interface HudStore {
  knowledge: HudKnowledgeSummary | null;
  /** Bumped when a new game starts, so per-game memory resets. */
  gameSerial: number;
  /** Search repetitions while `s` is held; null when not searching. */
  heldSearch: { count: number; startedAt: number } | null;
  setKnowledge: (summary: HudKnowledgeSummary | null) => void;
  bumpGameSerial: () => void;
  setHeldSearch: (state: { count: number; startedAt: number } | null) => void;
  stopReason: HudStopReason | null;
  setStopReason: (reason: HudStopReason | null) => void;
  /** A rank title just earned (journal achievement), for the level-up burst; performance.now() ms. */
  rankTitle: { readonly text: string; readonly at: number } | null;
  setRankTitle: (text: string) => void;
}

export const useHudStore = create<HudStore>((set) => ({
  knowledge: null,
  gameSerial: 0,
  heldSearch: null,
  setKnowledge: (knowledge) => set({ knowledge }),
  bumpGameSerial: () => set((state) => ({ gameSerial: state.gameSerial + 1, knowledge: null, rankTitle: null })),
  setHeldSearch: (heldSearch) => set({ heldSearch }),
  stopReason: null,
  setStopReason: (stopReason) => set({ stopReason }),
  rankTitle: null,
  setRankTitle: (text) => set({ rankTitle: { text, at: performance.now() } }),
}));
