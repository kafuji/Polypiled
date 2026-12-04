import { readOwnedStorage } from "./game-owner";
import { create } from "zustand";
import { KnowledgeTerrain, type KnowledgeLevel } from "../../runtime/knowledge";
import { levelKey } from "./level-titles";

/**
 * Polypiled: the dungeon overview's memory. Every level the hero has been
 * on, with the terrain they remember there (copied from the knowledge
 * frames, so only what the hero has seen) and the notes the player pinned
 * on its squares. Kept per hero in localStorage so it survives a reload of
 * a saved game; a game that starts afresh (turn 1) under the same name
 * starts an empty atlas.
 */

export const ATLAS_COLUMNS = 80;
export const ATLAS_ROWS = 21;

export interface AtlasNote {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

export interface AtlasLevel {
  readonly key: string;
  readonly level: KnowledgeLevel;
  /** KnowledgeTerrain per square, row-major, ATLAS_COLUMNS wide. */
  readonly terrain: Uint8Array;
  readonly firstTurn: number;
  readonly lastTurn: number;
  readonly notes: readonly AtlasNote[];
}

interface AtlasState {
  owner: string | null;
  levels: Readonly<Record<string, AtlasLevel>>;
  currentKey: string | null;
  heroX: number;
  heroY: number;
  revision: number;
  /** A map square the player asked to pin a note on (tile menu). */
  noteRequest: { readonly x: number; readonly y: number; readonly levelKey: string } | null;
  /** Whether the overview dialog is open. */
  overviewOpen: boolean;
}

export const useAtlasStore = create<AtlasState>(() => ({
  owner: null,
  levels: {},
  currentKey: null,
  heroX: 0,
  heroY: 0,
  revision: 0,
  noteRequest: null,
  overviewOpen: false,
}));

const STORAGE_PREFIX = "polypiled.atlas.v1:";
let saveTimer: number | null = null;
let nextNoteId = 1;
let startedFresh = false;

/** Terrain the overview marks with an icon. */
export const ATLAS_FEATURES: ReadonlyArray<{ terrain: number; icon: string; en: string; ja: string }> = [
  { terrain: KnowledgeTerrain.altar, icon: "⛩", en: "Altar", ja: "祭壇" },
  { terrain: KnowledgeTerrain.fountain, icon: "⛲", en: "Fountain", ja: "泉" },
  { terrain: KnowledgeTerrain.throne, icon: "👑", en: "Throne", ja: "玉座" },
  { terrain: KnowledgeTerrain.sink, icon: "🚰", en: "Sink", ja: "流し台" },
  { terrain: KnowledgeTerrain.grave, icon: "🪦", en: "Grave", ja: "墓" },
];

export function featuresOf(level: AtlasLevel): number[] {
  const found = new Set<number>();
  for (const value of level.terrain) {
    if (ATLAS_FEATURES.some((feature) => feature.terrain === value)) found.add(value);
  }
  return ATLAS_FEATURES.filter((feature) => found.has(feature.terrain)).map((feature) => feature.terrain);
}

/**
 * Called by the engine for every applied knowledge frame. `terrain` reads
 * the hero's remembered terrain at a square.
 */
export function recordAtlasFrame(
  level: KnowledgeLevel,
  turn: number,
  heroX: number,
  heroY: number,
  terrain: (x: number, y: number) => number,
): void {
  const state = useAtlasStore.getState();
  if (turn <= 1 && !startedFresh) {
    // A brand-new game: whatever was kept under this hero's name is stale.
    startedFresh = true;
    if (Object.keys(state.levels).length > 0) useAtlasStore.setState({ levels: {} });
  }
  const key = levelKey(level);
  const previous = useAtlasStore.getState().levels[key];
  const cells = new Uint8Array(ATLAS_COLUMNS * ATLAS_ROWS);
  let changed = !previous;
  for (let y = 0; y < ATLAS_ROWS; y++) {
    for (let x = 0; x < ATLAS_COLUMNS; x++) {
      const index = y * ATLAS_COLUMNS + x;
      const value = terrain(x, y);
      cells[index] = value;
      if (!changed && previous.terrain[index] !== value) changed = true;
    }
  }
  const moved = state.currentKey !== key || state.heroX !== heroX || state.heroY !== heroY;
  if (!changed && !moved && previous?.lastTurn === turn) return;
  const next: AtlasLevel = {
    key,
    level,
    terrain: changed ? cells : previous!.terrain,
    firstTurn: previous?.firstTurn ?? turn,
    lastTurn: turn,
    notes: previous?.notes ?? [],
  };
  useAtlasStore.setState((current) => ({
    levels: { ...current.levels, [key]: next },
    currentKey: key,
    heroX,
    heroY,
    revision: current.revision + (changed ? 1 : 0),
  }));
  if (changed) scheduleSave();
}

/** A new game or a restarted runtime. */
export function resetAtlas(): void {
  startedFresh = false;
  useAtlasStore.setState({ owner: null, levels: {}, currentKey: null, noteRequest: null, overviewOpen: false });
}

/** Ties the atlas to a game (gameOwnerKey); loads what was kept for it. */
export function setAtlasOwner(name: string): void {
  const owner = name.trim();
  const state = useAtlasStore.getState();
  if (!owner || state.owner === owner) return;
  const stored = startedFresh ? null : loadStored(owner);
  useAtlasStore.setState((current) => ({
    owner,
    // Levels recorded in this session win over the stored copy.
    levels: stored ? { ...stored, ...current.levels } : current.levels,
  }));
  scheduleSave();
}

export function addAtlasNote(key: string, x: number, y: number, text: string): void {
  const trimmed = text.trim().slice(0, 120);
  if (!trimmed) return;
  useAtlasStore.setState((current) => {
    const level = current.levels[key];
    if (!level) return {};
    const notes = [...level.notes.filter((note) => note.x !== x || note.y !== y), { id: nextNoteId++, x, y, text: trimmed }];
    return { levels: { ...current.levels, [key]: { ...level, notes } }, revision: current.revision + 1 };
  });
  scheduleSave();
}

export function removeAtlasNote(key: string, id: number): void {
  useAtlasStore.setState((current) => {
    const level = current.levels[key];
    if (!level) return {};
    const notes = level.notes.filter((note) => note.id !== id);
    return { levels: { ...current.levels, [key]: { ...level, notes } }, revision: current.revision + 1 };
  });
  scheduleSave();
}

export function requestAtlasNote(x: number, y: number): void {
  const key = useAtlasStore.getState().currentKey;
  if (!key) return;
  useAtlasStore.setState({ noteRequest: { x, y, levelKey: key } });
}

export function setOverviewOpen(open: boolean): void {
  useAtlasStore.setState({ overviewOpen: open });
}

const NO_NOTES: readonly AtlasNote[] = [];

/** Notes on the level the hero is on now, for the 3D pins (the same array while they stay the same). */
export function currentLevelNotes(): readonly AtlasNote[] {
  const state = useAtlasStore.getState();
  return state.currentKey ? state.levels[state.currentKey]?.notes ?? NO_NOTES : NO_NOTES;
}

function scheduleSave(): void {
  if (typeof window === "undefined" || saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    const { owner, levels } = useAtlasStore.getState();
    if (!owner) return;
    try {
      const data = Object.values(levels).map((level) => ({
        key: level.key,
        level: level.level,
        terrain: encodeTerrain(level.terrain),
        firstTurn: level.firstTurn,
        lastTurn: level.lastTurn,
        notes: level.notes.map(({ x, y, text }) => ({ x, y, text })),
      }));
      window.localStorage.setItem(STORAGE_PREFIX + owner, JSON.stringify({ v: 1, levels: data }));
    } catch {
      // Storage full or blocked: the atlas still works for this session.
    }
  }, 2000);
}

function loadStored(owner: string): Record<string, AtlasLevel> | null {
  try {
    const raw = readOwnedStorage(window.localStorage, STORAGE_PREFIX, owner);
    if (!raw) return null;
    const data = JSON.parse(raw) as { v?: number; levels?: unknown[] };
    if (data.v !== 1 || !Array.isArray(data.levels)) return null;
    const levels: Record<string, AtlasLevel> = {};
    for (const entry of data.levels as Array<Record<string, unknown>>) {
      if (!entry || typeof entry.key !== "string" || typeof entry.terrain !== "string" || !entry.level) continue;
      const terrain = decodeTerrain(entry.terrain);
      if (!terrain) continue;
      const notes = Array.isArray(entry.notes)
        ? (entry.notes as Array<Record<string, unknown>>)
            .filter((note) => typeof note.x === "number" && typeof note.y === "number" && typeof note.text === "string")
            .map((note) => ({ id: nextNoteId++, x: note.x as number, y: note.y as number, text: note.text as string }))
        : [];
      levels[entry.key] = {
        key: entry.key,
        level: entry.level as KnowledgeLevel,
        terrain,
        firstTurn: Number(entry.firstTurn) || 0,
        lastTurn: Number(entry.lastTurn) || 0,
        notes,
      };
    }
    return levels;
  } catch {
    return null;
  }
}

function encodeTerrain(terrain: Uint8Array): string {
  let text = "";
  for (const value of terrain) text += String.fromCharCode(48 + value);
  return text;
}

function decodeTerrain(text: string): Uint8Array | null {
  if (text.length !== ATLAS_COLUMNS * ATLAS_ROWS) return null;
  const terrain = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) terrain[i] = text.charCodeAt(i) - 48;
  return terrain;
}
