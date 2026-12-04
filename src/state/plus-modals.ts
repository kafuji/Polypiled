import { useSyncExternalStore } from "react";

/**
 * Polypiled: the client's own dialogs (adventure log, dungeon overview, map
 * notes) that are not game windows. While one is open the engine treats the
 * screen as modal: keys, wheel, gamepad and pointer lock stay away from the
 * game, and HUD lifetimes stand still. PlusModal (src/plus/ui) registers
 * itself here; the engine only asks isPlusModalOpen().
 */

const open = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function notify(): void {
  version += 1;
  for (const listener of listeners) {
    try {
      listener();
    } catch (error) {
      console.warn("[plus-modals] listener failed", error);
    }
  }
}

export function registerPlusModal(id: string): () => void {
  open.add(id);
  notify();
  return () => {
    if (open.delete(id)) notify();
  };
}

export function isPlusModalOpen(): boolean {
  return open.size > 0;
}

export function subscribePlusModals(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For tests: forget every registration. */
export function resetPlusModalsForTest(): void {
  open.clear();
  notify();
}

export function usePlusModalOpen(): boolean {
  useSyncExternalStore(subscribePlusModals, () => version, () => version);
  return open.size > 0;
}
