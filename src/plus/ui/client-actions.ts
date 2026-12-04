import { setOverviewOpen } from "../hud/level-atlas";
import { setJournalOpen } from "../hud/journal-store";

/**
 * Polypiled: actions the client answers itself instead of the game. They sit
 * in the action catalog as quick actions (menus/mobile-actions.ts), so the
 * hotbars, the action sheet and the gamepad wheel offer them; whoever runs
 * a quick action asks runClientAction first.
 */
export const CLIENT_ACTIONS = {
  overview: "polypiled-overview",
  journal: "polypiled-journal",
} as const;

/** Opens what a client action names; false when the value is the game's. */
export function runClientAction(value: string): boolean {
  switch (value) {
    case CLIENT_ACTIONS.overview:
      setJournalOpen(false);
      setOverviewOpen(true);
      return true;
    case CLIENT_ACTIONS.journal:
      setOverviewOpen(false);
      setJournalOpen(true);
      return true;
    default:
      return false;
  }
}

/** The keys that open (and close) the client's dialogs; the game never reads F-keys. */
export const CLIENT_ACTION_KEYS: Readonly<Record<string, (typeof CLIENT_ACTIONS)[keyof typeof CLIENT_ACTIONS]>> = {
  F4: CLIENT_ACTIONS.overview,
  F8: CLIENT_ACTIONS.journal,
};

/** The client action a key press asks for, or null. */
export function clientActionForKey(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "metaKey" | "shiftKey">): string | null {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return null;
  return CLIENT_ACTION_KEYS[event.key] ?? null;
}
