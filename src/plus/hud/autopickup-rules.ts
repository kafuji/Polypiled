import type { InventoryOperation } from "../../runtime/input/inventory-operation";

/**
 * Polypiled: the autopickup rules dialog's settings, kept in localStorage
 * and sent to the core (#nh3dinventory "pickrules") at the start of every
 * game and whenever they change. Until the player saves rules once, the
 * game's own autopickup options are left alone.
 */
export interface AutopickupRules {
  readonly on: boolean;
  /** Always pick up what the hero threw or fired. */
  readonly thrown: boolean;
  /** Object class symbols to pick up; empty means every class. */
  readonly types: string;
  /** Leave behind anything heavier than this (0: no limit). */
  readonly maxWeight: number;
  /** "<pattern" always picks up, ">pattern" never does (NetHack regex on the object's name). */
  readonly exceptions: readonly string[];
}

export const AUTOPICKUP_CLASSES: ReadonlyArray<{ symbol: string; en: string; ja: string }> = [
  { symbol: "$", en: "Gold", ja: "金貨" },
  { symbol: "?", en: "Scrolls", ja: "巻物" },
  { symbol: "!", en: "Potions", ja: "薬" },
  { symbol: "/", en: "Wands", ja: "杖" },
  { symbol: "=", en: "Rings", ja: "指輪" },
  { symbol: '"', en: "Amulets", ja: "魔除け" },
  { symbol: "+", en: "Spellbooks", ja: "魔法書" },
  { symbol: "*", en: "Gems and stones", ja: "宝石・石" },
  { symbol: "(", en: "Tools", ja: "道具" },
  { symbol: "%", en: "Food", ja: "食料" },
  { symbol: ")", en: "Weapons", ja: "武器" },
  { symbol: "[", en: "Armor", ja: "防具" },
];

export const defaultAutopickupRules: AutopickupRules = {
  on: true,
  thrown: true,
  types: '$?!/="+',
  maxWeight: 0,
  exceptions: [],
};

const STORAGE_KEY = "polypiled.autopickupRules.v1";

export function loadAutopickupRules(): AutopickupRules | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return normalizeAutopickupRules(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveAutopickupRules(rules: AutopickupRules): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // Storage full or blocked: the rules still apply to this game.
  }
}

/** Forgets the saved rules: the game's own autopickup options apply again from the next game. */
export function clearAutopickupRules(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was kept anyway.
  }
}

export function normalizeAutopickupRules(value: unknown): AutopickupRules | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  const known = new Set(AUTOPICKUP_CLASSES.map((entry) => entry.symbol));
  return {
    on: data.on !== false,
    thrown: data.thrown !== false,
    types:
      typeof data.types === "string"
        ? Array.from(new Set(data.types.split(""))).filter((symbol) => known.has(symbol)).join("")
        : defaultAutopickupRules.types,
    maxWeight:
      typeof data.maxWeight === "number" && Number.isFinite(data.maxWeight)
        ? Math.max(0, Math.min(99999, Math.trunc(data.maxWeight)))
        : 0,
    exceptions: Array.isArray(data.exceptions)
      ? data.exceptions.filter((line): line is string => isExceptionLine(line))
      : [],
  };
}

export function isExceptionLine(line: unknown): line is string {
  return typeof line === "string" && /^[<>][^"\n]+$/.test(line) && line.length < 200;
}

export function autopickupOperation(rules: AutopickupRules): InventoryOperation {
  return {
    op: "pickrules",
    // No class ticked means nothing to pick up (the core reads "" as every class).
    on: rules.on && rules.types.length > 0,
    thrown: rules.thrown,
    types: rules.types,
    maxWeight: rules.maxWeight,
    exceptions: rules.exceptions,
  };
}
