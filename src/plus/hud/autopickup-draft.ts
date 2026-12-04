import { useSyncExternalStore } from "react";
import {
  clearAutopickupRules,
  defaultAutopickupRules,
  isExceptionLine,
  loadAutopickupRules,
  saveAutopickupRules,
  type AutopickupRules,
} from "./autopickup-rules";

/**
 * Polypiled: the autopickup rules being edited in the options dialog. The
 * draft outlives the Controls tab, so switching tabs keeps the changes;
 * confirming the options saves and applies it, closing them throws it
 * away, and resetting the options forgets the saved rules
 * (use-client-options-actions.ts).
 */
export interface AutopickupDraft {
  readonly rules: AutopickupRules;
  readonly exceptionsText: string;
  /** Changed since it was last saved. */
  readonly dirty: boolean;
  /** Whether rules were saved before (otherwise the game's own options apply). */
  readonly saved: boolean;
  /** What the last save did, for the line under the button. */
  readonly status: "" | "appliedNow" | "appliesNext";
}

let draft: AutopickupDraft | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function fresh(): AutopickupDraft {
  const saved = loadAutopickupRules();
  const rules = saved ?? defaultAutopickupRules;
  return { rules, exceptionsText: rules.exceptions.join("\n"), dirty: false, saved: saved !== null, status: "" };
}

function current(): AutopickupDraft {
  return draft ?? (draft = fresh());
}

export function useAutopickupDraft(): AutopickupDraft {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    current,
    current,
  );
}

export function editAutopickupDraft(patch: Partial<Pick<AutopickupDraft, "rules" | "exceptionsText">>): void {
  draft = { ...current(), ...patch, dirty: true, status: "" };
  emit();
}

/** The lines of the exceptions box. */
export function exceptionLinesOf(text: string): string[] {
  return text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
}

/**
 * Saves the draft and hands it to `apply` (the game in progress, or null
 * when there is none). With `onlyIfDirty`, an untouched draft is left as is.
 */
export function commitAutopickupDraft(apply: ((rules: AutopickupRules) => void) | null, onlyIfDirty = false): void {
  const state = current();
  if (onlyIfDirty && !state.dirty) return;
  const rules: AutopickupRules = { ...state.rules, exceptions: exceptionLinesOf(state.exceptionsText).filter(isExceptionLine) };
  saveAutopickupRules(rules);
  apply?.(rules);
  draft = { rules, exceptionsText: rules.exceptions.join("\n"), dirty: false, saved: true, status: apply ? "appliedNow" : "appliesNext" };
  emit();
}

/** Throws the draft away; the next edit starts from what is saved. */
export function discardAutopickupDraft(): void {
  draft = null;
  emit();
}

/** Forgets the saved rules and the draft. */
export function resetAutopickupRules(): void {
  clearAutopickupRules();
  discardAutopickupDraft();
}
