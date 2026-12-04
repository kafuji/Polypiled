import { readOwnedStorage } from "./game-owner";
import { create } from "zustand";
import type { InventoryObject, InventoryState } from "../../runtime/inventory-state";

/**
 * Polypiled: the adventure log (冒険記録). Four things the hero has
 * learned, in one place:
 *
 * - the chronicle, achievements and conducts, as the core sends them
 *   ("shim_journal"; spoiler events and give-away achievements left out);
 * - clues to intrinsics, read from the messages that come with them
 *   ("You feel full of hot air." → cold resistance, likely);
 * - price notes: for each unidentified appearance priced in a shop, the
 *   types the prices seen so far fit (the core works out each price).
 *
 * The clues and price notes are kept per hero in localStorage, like the
 * dungeon atlas, so they survive a reload of a saved game; a game that
 * starts afresh (turn 1) clears them.
 */

// ---------------------------------------------------------------------------
// The core's journal

export interface JournalEvent {
  readonly turn: number;
  readonly flags: number;
  readonly text: string;
}

export interface JournalAchievement {
  readonly id: number;
  /** For the rank achievements: the title gained. */
  readonly rank: string | null;
}

export interface JournalConduct {
  readonly food: number;
  readonly unvegan: number;
  readonly unvegetarian: number;
  readonly gnostic: number;
  readonly weaphit: number;
  readonly killer: number;
  readonly literate: number;
  readonly polypiles: number;
  readonly polyselfs: number;
  readonly wishes: number;
  readonly wisharti: number;
  readonly sokocheat: number;
  readonly pets: number;
  readonly genocides: number;
  readonly blind: boolean;
  readonly nudist: boolean;
}

export interface CoreJournal {
  readonly turn: number;
  readonly achievements: readonly JournalAchievement[];
  readonly conduct: JournalConduct;
  readonly events: readonly JournalEvent[];
}

/** livelog flags (global.h) that insight.c counts as major events. */
export const LL_MAJOR_FLAGS = 0x0001 | 0x0002 | 0x0004 | 0x0008 | 0x0010 | 0x0040 | 0x0080 | 0x4000;

const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parseCoreJournal(raw: unknown): CoreJournal | null {
  let data = raw;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!isRecord(data) || !Array.isArray(data.achievements) || !Array.isArray(data.events) || !isRecord(data.conduct)) {
    return null;
  }
  const conductRaw = data.conduct;
  const count = (key: string): number => (isInt(conductRaw[key]) ? (conductRaw[key] as number) : 0);
  return {
    turn: isInt(data.turn) ? data.turn : 0,
    achievements: data.achievements
      .filter(isRecord)
      .filter((entry) => isInt(entry.id))
      .map((entry) => ({ id: entry.id as number, rank: typeof entry.rank === "string" ? entry.rank : null })),
    conduct: {
      food: count("food"),
      unvegan: count("unvegan"),
      unvegetarian: count("unvegetarian"),
      gnostic: count("gnostic"),
      weaphit: count("weaphit"),
      killer: count("killer"),
      literate: count("literate"),
      polypiles: count("polypiles"),
      polyselfs: count("polyselfs"),
      wishes: count("wishes"),
      wisharti: count("wisharti"),
      sokocheat: count("sokocheat"),
      pets: count("pets"),
      genocides: count("genocides"),
      blind: conductRaw.blind === true,
      nudist: conductRaw.nudist === true,
    },
    events: data.events
      .filter(isRecord)
      .filter((entry) => isInt(entry.turn) && typeof entry.text === "string")
      .map((entry) => ({ turn: entry.turn as number, flags: isInt(entry.flags) ? entry.flags : 0, text: entry.text as string })),
  };
}

// ---------------------------------------------------------------------------
// Intrinsic clues

export type IntrinsicKey =
  | "fire"
  | "cold"
  | "sleep"
  | "disint"
  | "shock"
  | "poison"
  | "teleportitis"
  | "teleportControl"
  | "telepathy"
  | "speed"
  | "stealth"
  | "warning"
  | "searching"
  | "seeInvisible"
  | "protection";

export const INTRINSIC_LABELS: Readonly<Record<IntrinsicKey, { readonly en: string; readonly ja: string; readonly icon: string }>> = {
  fire: { en: "Fire resistance", ja: "炎耐性", icon: "🔥" },
  cold: { en: "Cold resistance", ja: "冷気耐性", icon: "❄" },
  sleep: { en: "Sleep resistance", ja: "睡眠耐性", icon: "💤" },
  disint: { en: "Disintegration resistance", ja: "分解耐性", icon: "🧱" },
  shock: { en: "Shock resistance", ja: "電撃耐性", icon: "⚡" },
  poison: { en: "Poison resistance", ja: "毒耐性", icon: "☠" },
  teleportitis: { en: "Teleportitis", ja: "テレポート体質", icon: "🌀" },
  teleportControl: { en: "Teleport control", ja: "テレポート制御", icon: "🎯" },
  telepathy: { en: "Telepathy", ja: "テレパシー", icon: "🧠" },
  speed: { en: "Speed", ja: "高速", icon: "💨" },
  stealth: { en: "Stealth", ja: "隠密", icon: "🐾" },
  warning: { en: "Warning", ja: "警告", icon: "⚠" },
  searching: { en: "Automatic searching", ja: "自動探索", icon: "🔍" },
  seeInvisible: { en: "See invisible", ja: "透明視", icon: "👁" },
  protection: { en: "Protection", ja: "守護", icon: "🛡" },
};

type ClueChange = "gained" | "lost" | "present";

/** Messages that come with an intrinsic changing; Hallucination's wordings too. */
const CLUE_RULES: ReadonlyArray<{ readonly pattern: RegExp; readonly key: IntrinsicKey; readonly change: ClueChange }> = [
  // eat.c givit()
  { pattern: /^You feel a momentary chill\.$|^You be chillin'\.$/, key: "fire", change: "gained" },
  { pattern: /^You feel wide awake\.$/, key: "sleep", change: "gained" },
  { pattern: /^You feel full of hot air\.$/, key: "cold", change: "gained" },
  { pattern: /^You feel very firm\.$|^You feel totally together, man\.$/, key: "disint", change: "gained" },
  { pattern: /^Your health currently feels amplified!$|^You feel grounded in reality\.$/, key: "shock", change: "gained" },
  { pattern: /^You feel healthy[.!]$|^You feel hardy!$/, key: "poison", change: "gained" },
  { pattern: /^You feel especially healthy\.$/, key: "poison", change: "present" },
  { pattern: /^You feel very jumpy\.$|^You feel diffuse\.$/, key: "teleportitis", change: "gained" },
  { pattern: /^You feel in control of yourself\.$|^You feel centered in your personal space\.$|^You feel controlled!$/, key: "teleportControl", change: "gained" },
  { pattern: /^You feel a strange mental acuity\.$|^You feel in touch with the cosmos\.$/, key: "telepathy", change: "gained" },
  { pattern: /^You seem faster\.$|^You feel quick!$/, key: "speed", change: "gained" },
  // attrib.c level abilities
  { pattern: /^You feel cool!$/, key: "fire", change: "gained" },
  { pattern: /^You feel warm!$/, key: "cold", change: "gained" },
  { pattern: /^You feel stealthy!$/, key: "stealth", change: "gained" },
  { pattern: /^You feel sensitive!$/, key: "warning", change: "gained" },
  { pattern: /^You feel perceptive!$/, key: "searching", change: "gained" },
  { pattern: /^You feel insulated!$/, key: "shock", change: "gained" },
  { pattern: /^You feel unaware!$/, key: "searching", change: "lost" },
  { pattern: /^You feel conductive!$/, key: "shock", change: "lost" },
  { pattern: /^You feel uncontrolled!$/, key: "teleportControl", change: "lost" },
  { pattern: /^You feel slow!$/, key: "speed", change: "lost" },
  // sit.c attrcurse() and losing level abilities
  { pattern: /^You feel warmer[.!]$/, key: "fire", change: "lost" },
  { pattern: /^You feel less jumpy\.$/, key: "teleportitis", change: "lost" },
  { pattern: /^You feel a little sick!$/, key: "poison", change: "lost" },
  { pattern: /^Your senses fail!$/, key: "telepathy", change: "lost" },
  { pattern: /^You feel cooler[.!]$/, key: "cold", change: "lost" },
  { pattern: /^You feel paranoid\.$/, key: "teleportControl", change: "lost" },
  { pattern: /^You thought you saw something!$|^You tawt you taw a puttie tat!$/, key: "seeInvisible", change: "lost" },
  { pattern: /^You feel slower\.$|^You seem slower\.$/, key: "speed", change: "lost" },
  { pattern: /^You feel clumsy\.$/, key: "stealth", change: "lost" },
  { pattern: /^You feel vulnerable\.$/, key: "protection", change: "lost" },
];

export interface IntrinsicClue {
  readonly key: IntrinsicKey;
  readonly change: ClueChange;
  readonly turn: number;
  readonly message: string;
}

export function resolveIntrinsicClue(text: string): { key: IntrinsicKey; change: ClueChange } | null {
  const trimmed = String(text || "").trim();
  for (const rule of CLUE_RULES) {
    if (rule.pattern.test(trimmed)) return { key: rule.key, change: rule.change };
  }
  return null;
}

/** What the clues so far say of each intrinsic: the latest change wins. */
export function summarizeClues(clues: readonly IntrinsicClue[]): Array<{ key: IntrinsicKey; likely: boolean; turn: number }> {
  const latest = new Map<IntrinsicKey, IntrinsicClue>();
  for (const clue of clues) latest.set(clue.key, clue);
  return [...latest.values()]
    .map((clue) => ({ key: clue.key, likely: clue.change !== "lost", turn: clue.turn }))
    .sort((a, b) => Number(b.likely) - Number(a.likely) || a.turn - b.turn);
}

// ---------------------------------------------------------------------------
// Price notes

export interface PriceNote {
  readonly key: string;
  readonly objectClass: number;
  readonly look: string;
  /** The type names every price seen so far fits. */
  readonly candidates: readonly string[];
  /** Prices asked for one, as seen. */
  readonly units: readonly number[];
  readonly lastTurn: number;
}

/** "scroll of", "potion of" ... for a class's type names. */
export const PRICE_CLASS_PREFIX: Readonly<Record<number, string>> = {
  4: "ring of ",
  5: "",
  8: "potion of ",
  9: "scroll of ",
  10: "spellbook of ",
  11: "wand of ",
};

export const PRICE_CLASS_LABEL: Readonly<Record<number, { readonly en: string; readonly ja: string }>> = {
  4: { en: "Ring", ja: "指輪" },
  5: { en: "Amulet", ja: "護符" },
  8: { en: "Potion", ja: "ポーション" },
  9: { en: "Scroll", ja: "巻物" },
  10: { en: "Spellbook", ja: "魔法書" },
  11: { en: "Wand", ja: "杖" },
};

export function mergePriceNote(previous: PriceNote | undefined, object: InventoryObject, turn: number): PriceNote | null {
  const priceId = object.priceId;
  if (!priceId) return null;
  const key = `${object.objectClass}:${priceId.look}`;
  const candidates = previous
    ? previous.candidates.filter((name) => priceId.candidates.includes(name))
    : [...priceId.candidates];
  const units = previous?.units.includes(priceId.unit) ? previous.units : [...(previous?.units ?? []), priceId.unit];
  if (
    previous &&
    previous.candidates.length === candidates.length &&
    previous.units === units
  ) {
    return previous.lastTurn === turn ? previous : { ...previous, lastTurn: turn };
  }
  return { key, objectClass: object.objectClass, look: priceId.look, candidates, units, lastTurn: turn };
}

// ---------------------------------------------------------------------------
// The store

export type JournalTab = "chronicle" | "achievements" | "intrinsics" | "prices";

interface JournalState {
  owner: string | null;
  core: CoreJournal | null;
  clues: readonly IntrinsicClue[];
  prices: Readonly<Record<string, PriceNote>>;
  open: boolean;
  tab: JournalTab;
  turn: number;
}

export const useJournalStore = create<JournalState>(() => ({
  owner: null,
  core: null,
  clues: [],
  prices: {},
  open: false,
  tab: "chronicle",
  turn: 0,
}));

const STORAGE_PREFIX = "polypiled.journal.v1:";
let saveTimer: number | null = null;
let startedFresh = false;

export function recordCoreJournal(raw: unknown): void {
  const core = parseCoreJournal(raw);
  if (core) useJournalStore.setState({ core });
}

/** Every knowledge frame's turn: a game that starts afresh clears what was kept. */
export function recordJournalTurn(turn: number): void {
  const state = useJournalStore.getState();
  if (turn <= 1 && !startedFresh) {
    startedFresh = true;
    if (state.clues.length > 0 || Object.keys(state.prices).length > 0) {
      useJournalStore.setState({ clues: [], prices: {} });
      scheduleSave();
    }
  }
  if (state.turn !== turn) useJournalStore.setState({ turn });
}

export function recordJournalMessage(text: string): void {
  const clue = resolveIntrinsicClue(text);
  if (!clue) return;
  const { turn } = useJournalStore.getState();
  useJournalStore.setState((state) => ({
    clues: [...state.clues, { ...clue, turn, message: String(text).trim() }].slice(-200),
  }));
  scheduleSave();
}

export function recordJournalInventory(inventory: InventoryState | null): void {
  if (!inventory) return;
  const objects = [...inventory.objects, ...inventory.floor].filter((object) => object.priceId);
  if (objects.length === 0) return;
  const { prices, turn } = useJournalStore.getState();
  let next: Record<string, PriceNote> | null = null;
  for (const object of objects) {
    const key = `${object.objectClass}:${object.priceId!.look}`;
    const previous: PriceNote | undefined = (next ?? prices)[key];
    const merged = mergePriceNote(previous, object, turn);
    if (!merged || merged === previous) continue;
    next = { ...(next ?? prices), [key]: merged };
  }
  if (!next) return;
  useJournalStore.setState({ prices: next });
  scheduleSave();
}

export function removePriceNote(key: string): void {
  useJournalStore.setState((state) => {
    const prices = { ...state.prices };
    delete prices[key];
    return { prices };
  });
  scheduleSave();
}

export function setJournalOpen(open: boolean, tab?: JournalTab): void {
  useJournalStore.setState((state) => ({ open, tab: tab ?? state.tab }));
}

export function setJournalTab(tab: JournalTab): void {
  useJournalStore.setState({ tab });
}

/** A new game or a restarted runtime. */
export function resetJournal(): void {
  startedFresh = false;
  useJournalStore.setState({ owner: null, core: null, clues: [], prices: {}, open: false, turn: 0 });
}

/** Ties the journal to a game (gameOwnerKey); loads what was kept for it. */
export function setJournalOwner(name: string): void {
  const owner = name.trim();
  const state = useJournalStore.getState();
  if (!owner || state.owner === owner) return;
  const stored = startedFresh ? null : loadStored(owner);
  useJournalStore.setState((current) => ({
    owner,
    clues: stored ? [...stored.clues, ...current.clues] : current.clues,
    prices: stored ? { ...stored.prices, ...current.prices } : current.prices,
  }));
  scheduleSave();
}

function scheduleSave(): void {
  if (typeof window === "undefined" || saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    const { owner, clues, prices } = useJournalStore.getState();
    if (!owner) return;
    try {
      window.localStorage.setItem(STORAGE_PREFIX + owner, JSON.stringify({ v: 1, clues, prices: Object.values(prices) }));
    } catch {
      // Storage full or blocked: the journal still works for this session.
    }
  }, 1500);
}

function loadStored(owner: string): { clues: IntrinsicClue[]; prices: Record<string, PriceNote> } | null {
  try {
    const raw = readOwnedStorage(window.localStorage, STORAGE_PREFIX, owner);
    if (!raw) return null;
    const data = JSON.parse(raw) as { v?: number; clues?: unknown; prices?: unknown };
    if (data.v !== 1) return null;
    const clues = Array.isArray(data.clues)
      ? (data.clues as Array<Record<string, unknown>>).filter(
          (clue) =>
            clue &&
            typeof clue.key === "string" &&
            clue.key in INTRINSIC_LABELS &&
            (clue.change === "gained" || clue.change === "lost" || clue.change === "present") &&
            isInt(clue.turn) &&
            typeof clue.message === "string",
        ) as unknown as IntrinsicClue[]
      : [];
    const prices: Record<string, PriceNote> = {};
    if (Array.isArray(data.prices)) {
      for (const note of data.prices as Array<Record<string, unknown>>) {
        if (
          !note ||
          typeof note.key !== "string" ||
          !isInt(note.objectClass) ||
          typeof note.look !== "string" ||
          !Array.isArray(note.candidates) ||
          !Array.isArray(note.units)
        ) {
          continue;
        }
        prices[note.key] = {
          key: note.key,
          objectClass: note.objectClass,
          look: note.look,
          candidates: (note.candidates as unknown[]).filter((name): name is string => typeof name === "string"),
          units: (note.units as unknown[]).filter(isInt),
          lastTurn: isInt(note.lastTurn) ? note.lastTurn : 0,
        };
      }
    }
    return { clues, prices };
  } catch {
    return null;
  }
}
