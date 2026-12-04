import { create } from "zustand";
import { shallow } from "zustand/shallow";
import { pushCenterLine } from "../plus/hud/center-feed";
import type { FloorHere } from "../runtime/floor-here";
import type { InventoryState } from "../runtime/inventory-state";
import type { InventoryProcedureState } from "../game/engine/ui/inventory-procedures";
import type {
  GameMessageDamage,
  GameOverState,
  InfoMenuState,
  InventoryDialogState,
  Nethack3DEngineController,
  NethackConnectionState,
  FpsCrosshairContextState,
  NewGamePromptState,
  PlayerStatsSnapshot,
  QuestionDialogState,
  TextInputRequestState,
} from "../game/ui-types";
import {
  createEmptyGameOverPostmortemReports,
  createEmptyRunTelemetrySnapshot,
} from "../game/ui-types";

export const defaultPlayerStats: PlayerStatsSnapshot = {
  name: "Adventurer",
  hp: 10,
  maxHp: 10,
  power: 0,
  maxPower: 0,
  level: 1,
  experience: 0,
  strength: 10,
  dexterity: 10,
  constitution: 10,
  intelligence: 10,
  wisdom: 10,
  charisma: 10,
  armor: 10,
  dungeon: "Dungeons of Doom",
  dlevel: 1,
  locationLabel: "",
  gold: 0,
  alignment: "Neutral",
  hunger: "Not Hungry",
  encumbrance: "",
  conditionMask: 0,
  time: 1,
  score: 0,
};

type GameStore = {
  loadingVisible: boolean;
  uiBlockingVisible: boolean;
  statusText: string;
  connectionState: NethackConnectionState;
  connectionText: string;
  gameMessages: string[];
  /** Game turn of each entry of `gameMessages` (same order); null when unknown. */
  gameMessageTurns: readonly (number | null)[];
  /** Damage each entry of `gameMessages` stands for (same order); null for none. */
  gameMessageDamage: readonly (GameMessageDamage | null)[];
  playerStats: PlayerStatsSnapshot;
  question: QuestionDialogState | null;
  directionQuestion: string | null;
  infoMenu: InfoMenuState | null;
  inventory: InventoryDialogState;
  textInput: TextInputRequestState | null;
  fpsCrosshairContext: FpsCrosshairContextState | null;
  repeatActionVisible: boolean;
  extendedCommands: string[];
  positionRequest: string | null;
  /** What lies under the hero (game report); null before one arrives. */
  floorHere: FloorHere | null;
  /** The hero's inventory (game report); null before one arrives or with an older core. */
  inventoryState: InventoryState | null;
  inventoryScreenOpen: boolean;
  /** The multi-step inventory plan running or last run (equipment sets, layered armor, nested bags). */
  inventoryProcedure: InventoryProcedureState | null;
  positionInputActive: boolean;
  positionInputOrigin: string | null;
  newGamePrompt: NewGamePromptState;
  gameOver: GameOverState;
  engineController: Nethack3DEngineController | null;
  setLoadingVisible: (visible: boolean) => void;
  setUiBlockingVisible: (visible: boolean) => void;
  setStatusText: (text: string) => void;
  setConnectionStatus: (text: string, state: NethackConnectionState) => void;
  setGameMessages: (
    messages: string[],
    turns?: readonly (number | null)[],
    damage?: readonly (GameMessageDamage | null)[],
  ) => void;
  /** A message passing through the centre feed (src/plus/hud/center-feed.ts). */
  pushFloatingMessage: (message: string) => void;
  setPlayerStats: (stats: PlayerStatsSnapshot) => void;
  setQuestion: (question: QuestionDialogState | null) => void;
  setDirectionQuestion: (text: string | null) => void;
  setInfoMenu: (menu: InfoMenuState | null) => void;
  setInventory: (inventory: InventoryDialogState) => void;
  setTextInput: (input: TextInputRequestState | null) => void;
  setFpsCrosshairContext: (context: FpsCrosshairContextState | null) => void;
  setRepeatActionVisible: (visible: boolean) => void;
  setExtendedCommands: (commands: string[]) => void;
  setPositionRequest: (text: string | null) => void;
  setFloorHere: (state: FloorHere | null) => void;
  setInventoryState: (state: InventoryState | null) => void;
  setInventoryScreenOpen: (open: boolean) => void;
  setInventoryProcedure: (state: InventoryProcedureState | null) => void;
  setPositionInputActive: (active: boolean, origin?: string | null) => void;
  setNewGamePrompt: (prompt: NewGamePromptState) => void;
  setGameOver: (state: GameOverState) => void;
  setEngineController: (controller: Nethack3DEngineController | null) => void;
};

export const useGameStore = create<GameStore>((set, get) => ({
  loadingVisible: true,
  uiBlockingVisible: false,
  statusText: "",
  connectionState: "disconnected",
  connectionText: "Disconnected",
  gameMessages: [],
  gameMessageTurns: [],
  gameMessageDamage: [],
  playerStats: { ...defaultPlayerStats },
  question: null,
  directionQuestion: null,
  infoMenu: null,
  inventory: {
    visible: false,
    items: [],
    contextActionsEnabled: true,
  },
  textInput: null,
  fpsCrosshairContext: null,
  repeatActionVisible: false,
  extendedCommands: [],
  positionRequest: null,
  floorHere: null,
  inventoryState: null,
  inventoryScreenOpen: false,
  inventoryProcedure: null,
  positionInputActive: false,
  positionInputOrigin: null,
  newGamePrompt: { visible: false, reason: null },
  gameOver: {
    active: false,
    deathMessage: null,
    promptReady: false,
    tombstoneLines: null,
    postmortemReports: createEmptyGameOverPostmortemReports(),
    telemetry: createEmptyRunTelemetrySnapshot(),
  },
  engineController: null,
  setLoadingVisible: (visible) => {
    if (get().loadingVisible === visible) return;
    set({ loadingVisible: visible });
  },
  setUiBlockingVisible: (visible) => {
    if (get().uiBlockingVisible === visible) return;
    set({ uiBlockingVisible: visible });
  },
  setStatusText: (text) => {
    if (get().statusText === text) return;
    set({ statusText: text });
  },
  setConnectionStatus: (text, state) => {
    if (get().connectionText === text && get().connectionState === state) return;
    set({
      connectionText: text,
      connectionState: state,
    });
  },
  setGameMessages: (messages, turns = [], damage = []) => {
    const current = get();
    if (
      shallow(current.gameMessages, messages) &&
      shallow(current.gameMessageTurns, turns) &&
      shallow(current.gameMessageDamage, damage)
    ) return;
    set({ gameMessages: messages, gameMessageTurns: turns, gameMessageDamage: damage });
  },
  pushFloatingMessage: (message) => pushCenterLine(message),
  setPlayerStats: (stats) => {
    // Runtime callbacks still run synchronously in full. Identical HUD values
    // retain their reference so the App hooks and layout effects can stay idle.
    if (shallow(get().playerStats, stats)) return;
    set({ playerStats: stats });
  },
  setQuestion: (question) => {
    set({ question });
  },
  setDirectionQuestion: (text) => {
    if (get().directionQuestion === text) return;
    set({ directionQuestion: text });
  },
  setInfoMenu: (menu) => {
    set({ infoMenu: menu });
  },
  setInventory: (inventory) => {
    set({ inventory });
  },
  setTextInput: (input) => {
    set({ textInput: input });
  },
  setFpsCrosshairContext: (context) => {
    set({ fpsCrosshairContext: context });
  },
  setRepeatActionVisible: (visible) => {
    if (get().repeatActionVisible === Boolean(visible)) return;
    set({ repeatActionVisible: Boolean(visible) });
  },
  setExtendedCommands: (commands) => {
    if (shallow(get().extendedCommands, commands)) return;
    set({ extendedCommands: commands });
  },
  setPositionRequest: (text) => {
    if (get().positionRequest === text) return;
    set({ positionRequest: text });
  },
  setFloorHere: (state) => {
    if (get().floorHere === state) return;
    set({ floorHere: state });
  },
  setInventoryState: (state) => {
    if (get().inventoryState === state) return;
    set({ inventoryState: state });
  },
  setInventoryScreenOpen: (open) => {
    if (get().inventoryScreenOpen === open) return;
    set({ inventoryScreenOpen: open });
  },
  setInventoryProcedure: (state) => {
    set({ inventoryProcedure: state });
  },
  setPositionInputActive: (active, origin = null) => {
    const normalized = Boolean(active);
    const normalizedOrigin = normalized && typeof origin === "string" ? origin : null;
    if (get().positionInputActive === normalized && get().positionInputOrigin === normalizedOrigin) return;
    set({
      positionInputActive: normalized,
      positionInputOrigin: normalizedOrigin,
    });
  },
  setNewGamePrompt: (prompt) => {
    set({ newGamePrompt: prompt });
  },
  setGameOver: (state) => {
    set({ gameOver: state });
  },
  setEngineController: (controller) => {
    set({ engineController: controller });
  },
}));
