import type { RuntimeEvent } from "../runtime/types";
import type { RuntimeInputPurpose } from "../runtime/protocol/types";
import type { KnowledgeFrame, KnowledgeHero, KnowledgeLevel, KnowledgeMonster } from "../runtime/knowledge";
import type { InventoryObject, InventoryState } from "../runtime/inventory-state";
import { encodeInventoryOperation, inventoryOperationInputPrefix, type InventoryOperation } from "../runtime/input/inventory-operation";

/**
 * An agent's view of one game, built straight from runtime events (no UI).
 *
 * It follows the protocol's input waits: the game is "settled" when it waits
 * for input and nothing else is happening. act() sends one action against
 * the open wait and resolves once the game has settled again, with what the
 * action caused.
 *
 * Everything here is what the hero can know; it comes from the core's
 * knowledge frame, glances, structured inventory and the displayed map.
 * The one exception is reveal(), which only works in debug (wizard) mode.
 *
 * Cores that send "command_ready" (cmd.c parse()) tell a command prompt
 * apart from any other key the game reads; older cores are treated as if
 * every key request outside a prompt were a command prompt.
 */

/**
 * How a session reaches its game: the headless runtime in Node, or the
 * worker bridge behind the page (src/plus/agent).
 */
export interface AgentRuntimePort {
  /**
   * Send the inputs of one action targeted at the input request. Returns the
   * command id that the runtime's input_consumed and command_result events
   * carry, or null when nothing was sent.
   */
  send(inputs: string[], requestId: number, prompt: AgentPrompt): number | null;
  /** Fallback for cores whose menu questions do not say whether they take several selections. */
  isMultiSelectMenuActive?(): boolean;
}

/** The next macrotask, in Node and in browsers alike. */
const nextTask = (run: () => void) => { setTimeout(run, 0); };

export type AgentDirection = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw" | "up" | "down" | "self";
export const agentDirections: readonly AgentDirection[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw", "up", "down", "self"];

/** Exactly one field is used. */
export type AgentAction =
  | { keys: string[] }
  | { move: AgentDirection; count?: number }
  | { extended: string }
  | { answer: string }
  | { select: Array<{ index: number; count?: number }> }
  | { text: string }
  | { dismiss: true }
  /** Move the cursor of a position prompt to x, y and pick it. */
  | { position: { x: number; y: number } }
  /** A whole inventory action by letter or object id, answered by the core itself (wear, wield, pickup, drop, loot ...). */
  | { inventory: AgentInventoryOperation }
  /** Debug mode only: publish the level as it really is; takes no time. */
  | { reveal: true };

export type AgentInventoryOperation = Exclude<InventoryOperation, { op: "checkpoint" } | { op: "reveal" }>;

export interface AgentMenuItem {
  index: number;
  text: string;
  accelerator: string | null;
  isCategory: boolean;
  isSelectable: boolean;
}

export type AgentPrompt =
  | { kind: "command" }
  /** The game reads one key outside a prompt (after a prefix key, inside a count, a "--More--" without a window). */
  | { kind: "key"; text: string | null }
  | { kind: "more"; text: string | null }
  | { kind: "yn"; text: string; choices: string; default: string }
  | { kind: "direction"; text: string }
  | { kind: "menu"; text: string; multi: boolean; items: AgentMenuItem[] }
  | { kind: "text"; text: string }
  | { kind: "info"; title: string; lines: string[] }
  | { kind: "position"; text: string; cursor: { x: number; y: number } | null }
  | { kind: "game_over" }
  | { kind: "none" };

/** A message; `dealt` and `taken` are the damage it stands for (dealt by the hero, taken by the hero), when any. */
export interface AgentMessage { seq: number; turn: number | null; text: string; dealt?: number; taken?: number }

export interface AgentMonster {
  x: number; y: number; name: string | null; sense: string;
  pet: boolean; peaceful: boolean; health: string | null;
}

export interface AgentObservation {
  turn: number | null;
  prompt: AgentPrompt;
  hero: (Pick<KnowledgeHero, "x" | "y"> & { flags: string[] }) | null;
  level: (Pick<KnowledgeLevel, "dnum" | "dlevel" | "depth"> & { flags: string[] }) | null;
  status: Record<string, string>;
  messages: AgentMessage[];
  monsters: AgentMonster[];
  here: unknown;
  map?: AgentMap;
  gameOver: AgentGameOver | null;
}

export interface AgentMap { x0: number; y0: number; ruler: string; rows: string[] }
/** over from the first death question; complete once the tombstone is out and the game has ended. */
export interface AgentGameOver { over: boolean; complete: boolean; score: number | null; deathMessage: string | null; lines: string[] }

export interface AgentActResult {
  settled: boolean;
  turnsElapsed: number | null;
  messages: AgentMessage[];
  prompt: AgentPrompt;
  hero: AgentObservation["hero"];
  statusChanges: Record<string, { from: string | null; to: string }>;
  gameOver: AgentGameOver | null;
}

interface OpenWait { id: number; purpose: RuntimeInputPurpose; callback: string }

const MENU_SELECT_PREFIX = "__MENU_SELECT__:";
const TEXT_INPUT_PREFIX = "__TEXT_INPUT__:";
const promptEventTypes = new Set(["question", "direction_question", "info_menu", "text_request", "position_request"]);
// Numpad names: the runtime turns them into the core's number pad digits.
const directionKeys: Record<AgentDirection, string> = {
  n: "Numpad8", ne: "Numpad9", e: "Numpad6", se: "Numpad3",
  s: "Numpad2", sw: "Numpad1", w: "Numpad4", nw: "Numpad7",
  up: "<", down: ">", self: ".",
};
const ignoredStatusFields = new Set(["BL_FLUSH", "BL_RESET", "BL_CHARACTERISTICS"]);

/** "Enter", "Escape", one character, "^x" (Ctrl) or "M-x" (Meta), as the runtime takes them. */
export function toRuntimeKey(key: string): string {
  if (key === "Enter" || key === "Escape") return key;
  if (key === "Space") return " ";
  const ctrl = /^\^([A-Za-z])$/.exec(key) ?? /^C-([A-Za-z])$/.exec(key);
  if (ctrl) return `__CTRL__:${ctrl[1].toLowerCase()}`;
  const meta = /^M-([A-Za-z])$/.exec(key);
  if (meta) return `__META__:${meta[1].toLowerCase()}`;
  if (key.length === 1 && key >= " " && key <= "~") return key;
  throw new Error(`Unsupported key "${key}": use one printable character, Enter, Escape, ^x or M-x`);
}

export class AgentSession {
  readonly sessionId = `headless-${Math.random().toString(36).slice(2, 10)}`;
  private port: AgentRuntimePort | null = null;
  private eventCount = 0;
  private readonly waits = new Map<number, OpenWait>();
  private readonly promptByWait = new Map<number, RuntimeEvent>();
  private positionActive = false;
  private positionCursor: { x: number; y: number } | null = null;
  private lastMessageText: string | null = null;
  private readonly messages: AgentMessage[] = [];
  /** The newest game message (message window or raw print), which damage numbers go on. */
  private latestTextMessage: AgentMessage | null = null;
  private nextMessageSeq = 0;
  private readSeq = 0;
  private status: Record<string, string> = {};
  private frame: Pick<KnowledgeFrame, "turn" | "hero" | "level" | "monsters"> | null = null;
  private glance: Array<{ x: number; y: number; name: string; health: string | null; tame: boolean; peaceful: boolean }> = [];
  private here: unknown = null;
  private inventory: InventoryState | null = null;
  private readonly chars = new Map<number, string>();
  private levelKey: string | null = null;
  private gameOver: AgentGameOver | null = null;
  private terminated = false;
  private readonly rejected = new Set<number>();
  private readonly consumed = new Map<number, number>();
  private consumedTokens(commandId: number): number { return this.consumed.get(commandId) ?? 0; }
  private readonly settleWaiters: Array<() => void> = [];
  /** The core sends command_ready (newer cores); then only waits it marks are command prompts. */
  private coreMarksCommands = false;
  private commandReadyPending = false;
  private readonly commandWaits = new Set<number>();
  private coreTurn: number | null = null;
  private lastReveal: unknown = undefined;
  /** The core sends getpos begin/end (newer cores); then that, not the runtime's guess, says a position is being chosen. */
  private coreMarksPositions = false;
  private corePositionActive = false;
  private positionPromptText: string | null = null;
  private movingCursor = false;

  attach(port: AgentRuntimePort): void { this.port = port; }

  /** Stop accepting actions; the runtime behind it has been shut down. */
  close(): void { this.port = null; this.terminated = true; }

  /** Feed every runtime event, in order. */
  handle(event: RuntimeEvent): void {
    this.eventCount++;
    switch (event.type) {
      case "input_wait": {
        const id = event.requestId as number;
        if (event.state === "waiting") {
          this.waits.set(id, { id, purpose: event.purpose as RuntimeInputPurpose, callback: String(event.callback) });
          if (this.commandReadyPending && event.purpose === "command-or-position") {
            this.commandWaits.add(id);
            this.commandReadyPending = false;
          }
        } else {
          this.waits.delete(id);
          this.promptByWait.delete(id);
          this.commandWaits.delete(id);
        }
        break;
      }
      case "command_ready":
        this.coreMarksCommands = true;
        this.commandReadyPending = true;
        if (Number.isSafeInteger(event.turn)) this.coreTurn = event.turn as number;
        break;
      case "reveal":
        this.lastReveal = event.reveal ?? null;
        break;
      case "getpos":
        this.coreMarksPositions = true;
        this.corePositionActive = event.active === true;
        this.positionPromptText = this.corePositionActive ? this.lastMessageText : null;
        if (Number.isSafeInteger(event.x) && Number.isSafeInteger(event.y)) this.positionCursor = { x: event.x as number, y: event.y as number };
        break;
      case "command_result":
        if (event.status === "rejected") this.rejected.add(event.commandId as number);
        break;
      case "input_consumed":
        if (typeof event.commandId === "number") this.consumed.set(event.commandId, (this.consumed.get(event.commandId) ?? 0) + 1);
        break;
      case "position_input_state":
        this.positionActive = event.active === true;
        if (!this.positionActive) this.positionCursor = null;
        break;
      case "map_cursor":
        // getpos() puts the cursor on the square it describes before each key.
        if (this.corePositionActive && Number.isSafeInteger(event.x) && Number.isSafeInteger(event.y)) {
          this.positionCursor = { x: event.x as number, y: event.y as number };
        }
        break;
      case "position_cursor":
        if (!this.coreMarksPositions && Number.isSafeInteger(event.x) && Number.isSafeInteger(event.y)) this.positionCursor = { x: event.x as number, y: event.y as number };
        break;
      case "text":
      case "raw_print":
      {
        const message = this.addMessage(event.text);
        this.latestTextMessage = event.bold ? null : message; // bold raw prints are not game messages
        break;
      }
      case "message_damage":
        this.addMessageDamage(event.kind, event.amount);
        break;
      case "status_update":
        this.observeStatus(event);
        break;
      case "knowledge_frame":
        this.observeFrame(event.frame as KnowledgeFrame);
        break;
      case "monster_glance":
        this.glance = Array.isArray(event.monsters) ? event.monsters as typeof this.glance : [];
        break;
      case "floor_here":
        this.here = event.floorHere ?? null;
        break;
      case "inventory_state":
        this.inventory = (event.inventory as InventoryState) ?? null;
        break;
      case "clear_scene":
        this.chars.clear();
        break;
      case "map_glyph":
        this.observeGlyph(event);
        break;
      case "map_glyph_batch":
        if (Array.isArray(event.tiles)) for (const tile of event.tiles) this.observeGlyph(tile as RuntimeEvent);
        break;
      case "game_over_started":
        this.gameOver = { ...this.gameOverBase(), over: true };
        break;
      case "game_over_score":
        this.gameOver = { ...this.gameOverBase(), over: true, score: typeof event.points === "number" ? event.points : null };
        break;
      case "outrip":
        if (Array.isArray(event.lines)) this.gameOver = { ...this.gameOverBase(), over: true, lines: event.lines.map(String) };
        break;
      case "game_over_complete":
        // The core asks nothing more after this: the game has ended.
        this.gameOver = {
          ...this.gameOverBase(), over: true, complete: true,
          deathMessage: typeof event.deathMessage === "string" ? event.deathMessage : null,
          ...(Array.isArray(event.tombstoneLines) ? { lines: event.tombstoneLines.map(String) } : {}),
        };
        break;
      case "runtime_terminated":
        this.terminated = true;
        break;
    }
    if (promptEventTypes.has(event.type)) {
      const waitId = event.inputRequestId;
      if (typeof waitId === "number") this.promptByWait.set(waitId, event);
      else if (event.type === "info_menu") {
        // Not blocking: the game shows it and carries on. Keep the text.
        if (typeof event.title === "string" && event.title) this.addMessage(event.title);
        if (Array.isArray(event.lines)) for (const line of event.lines) this.addMessage(line);
      }
    }
    if (this.settleWaiters.length) this.scheduleSettleCheck();
  }

  private gameOverBase(): AgentGameOver {
    return this.gameOver ?? { over: false, complete: false, score: null, deathMessage: null, lines: [] };
  }

  private addMessage(text: unknown): AgentMessage | null {
    if (typeof text !== "string") return null;
    // While a position action moves the cursor, the game describes each
    // square it passes (autodescribe); those are not news.
    if (this.movingCursor && this.corePositionActive) return null;
    const trimmed = text.replace(/\s+$/, "");
    if (!trimmed) return null;
    this.lastMessageText = trimmed;
    const message: AgentMessage = { seq: ++this.nextMessageSeq, turn: this.currentTurn(), text: trimmed };
    this.messages.push(message);
    if (this.messages.length > 500) this.messages.shift();
    return message;
  }

  private addMessageDamage(kind: unknown, amount: unknown): void {
    const message = this.latestTextMessage;
    if (!message || (kind !== "dealt" && kind !== "taken") || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return;
    message[kind] = (message[kind] ?? 0) + Math.trunc(amount);
  }

  /** The status line's turn counter (the time option is always on); the knowledge frame only arrives when the map changes. */
  private currentTurn(): number | null {
    const time = Number.parseInt(this.status.time ?? "", 10);
    return Number.isSafeInteger(time) ? time : this.coreTurn ?? this.frame?.turn ?? null;
  }

  private observeStatus(event: RuntimeEvent): void {
    const name = typeof event.fieldName === "string" ? event.fieldName : null;
    if (!name || ignoredStatusFields.has(name)) return;
    const key = name.replace(/^BL_/, "").toLowerCase();
    let value = event.value === null || event.value === undefined ? "" : String(event.value).trim();
    if (key === "condition") value = conditionNames(Number(value)).join(" ");
    // Symbols drawn as tiles arrive as \GXXXXXXXX glyph escapes ("\G0BC30F2E:0" for gold).
    else value = value.replace(/\\G[0-9A-Fa-f]{8}:?/g, "");
    if (value === "" && !(key in this.status)) return;
    this.status = { ...this.status, [key]: value };
  }

  private observeFrame(frame: KnowledgeFrame | undefined): void {
    if (!frame || !frame.hero || !frame.level) return;
    const key = `${frame.level.dnum}:${frame.level.dlevel}`;
    if (this.levelKey !== null && key !== this.levelKey) this.chars.clear();
    this.levelKey = key;
    this.frame = { turn: frame.turn, hero: frame.hero, level: frame.level, monsters: frame.monsters ?? [] };
  }

  private observeGlyph(tile: RuntimeEvent): void {
    const x = tile.x, y = tile.y;
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return;
    const key = (y as number) * 256 + (x as number);
    if (tile.isRuntimeUndiscoveredClear === true) { this.chars.delete(key); return; }
    const char = typeof tile.char === "string" && tile.char.length ? tile.char : null;
    if (char === null || char === " ") this.chars.delete(key);
    else this.chars.set(key, char);
  }

  private openWait(): OpenWait | null {
    let latest: OpenWait | null = null;
    for (const wait of this.waits.values()) if (!latest || wait.id > latest.id) latest = wait;
    return latest;
  }

  private get ended(): boolean { return this.terminated || this.gameOver?.complete === true; }

  get isSettled(): boolean { return this.ended || this.openWait() !== null; }

  /** Resolves when the game waits for input and two event-loop turns pass without new events. */
  settle(timeoutMs = 15_000): Promise<boolean> {
    return new Promise(resolve => {
      let finished = false;
      const timer = setTimeout(() => { finished = true; resolve(this.isSettled); }, timeoutMs);
      const check = () => {
        if (finished) return;
        if (!this.isSettled) { this.settleWaiters.push(check); return; }
        const seen = this.eventCount;
        nextTask(() => nextTask(() => {
          if (finished) return;
          if (this.eventCount === seen && this.isSettled) { finished = true; clearTimeout(timer); resolve(true); }
          else check();
        }));
      };
      check();
    });
  }

  private scheduleSettleCheck(): void {
    const waiters = this.settleWaiters.splice(0);
    queueMicrotask(() => { for (const waiter of waiters) waiter(); });
  }

  prompt(): AgentPrompt {
    const wait = this.openWait();
    if (!wait) return this.ended && this.gameOver?.over ? { kind: "game_over" } : { kind: "none" };
    const event = this.promptByWait.get(wait.id);
    if (event) {
      const text = String(event.text ?? "");
      switch (event.type) {
        case "question": {
          const items = Array.isArray(event.menuItems) ? event.menuItems as Array<Record<string, unknown>> : [];
          if (items.length === 0) return { kind: "yn", text, choices: String(event.choices ?? ""), default: defaultChoice(event.default) };
          return {
            kind: "menu", text,
            multi: typeof event.multiSelect === "boolean" ? event.multiSelect : this.port?.isMultiSelectMenuActive?.() ?? false,
            items: items.map((item, index) => ({
              index,
              text: typeof item.text === "string" ? item.text : "",
              accelerator: typeof item.accelerator === "string" && item.accelerator ? item.accelerator : null,
              isCategory: item.isCategory === true,
              isSelectable: isSelectableMenuItem(item),
            })),
          };
        }
        case "direction_question": return { kind: "direction", text };
        case "text_request": return { kind: "text", text };
        case "info_menu": return { kind: "info", title: String(event.title ?? ""), lines: Array.isArray(event.lines) ? event.lines.map(String) : [] };
        case "position_request": return { kind: "position", text, cursor: this.positionCursor };
      }
    }
    if (wait.purpose === "command-or-position") {
      const choosing = this.coreMarksPositions ? this.corePositionActive : this.positionActive;
      if (choosing) return { kind: "position", text: this.positionPromptText ?? "", cursor: this.positionCursor };
      if (!this.coreMarksCommands || this.commandWaits.has(wait.id)) return { kind: "command" };
      return { kind: "key", text: this.lastMessageText };
    }
    if (wait.purpose === "text") return { kind: "text", text: "" };
    return { kind: "more", text: this.lastMessageText };
  }

  private heroView(): AgentObservation["hero"] {
    const hero = this.frame?.hero;
    if (!hero) return null;
    const flagNames = ["blind", "hallucinating", "underwater", "swallowed", "buried", "levitating", "flying", "riding", "unseenSelf", "polymorphed"] as const;
    return { x: hero.x, y: hero.y, flags: flagNames.filter(name => hero[name]) };
  }

  /** Messages after the last call that returned messages (observe or act). */
  private unreadMessages(): AgentMessage[] {
    const unread = this.messages.filter(message => message.seq > this.readSeq);
    this.readSeq = this.nextMessageSeq;
    return unread;
  }

  /** The state without reading the messages. */
  peek(): Pick<AgentObservation, "turn" | "prompt" | "hero" | "level" | "status"> {
    const level = this.frame?.level;
    const levelFlags = level ? (["mines", "sokoban", "gehennom", "quest", "endgame", "inShop", "inTemple"] as const).filter(name => level[name]) : [];
    return {
      turn: this.currentTurn(),
      prompt: this.prompt(),
      hero: this.heroView(),
      level: level ? { dnum: level.dnum, dlevel: level.dlevel, depth: level.depth, flags: [...levelFlags] } : null,
      status: { ...this.status },
    };
  }

  /** The whole observation with the last messages, read or not, and without marking any read (for advice). */
  snapshot(recentMessages = 20): AgentObservation {
    return {
      ...this.peek(),
      messages: this.messages.slice(-recentMessages),
      monsters: this.monsterView(),
      here: this.here,
      map: this.mapView(),
      gameOver: this.gameOver,
    };
  }

  observe(options: { map?: boolean } = {}): AgentObservation {
    return {
      ...this.peek(),
      messages: this.unreadMessages(),
      monsters: this.monsterView(),
      here: this.here,
      ...(options.map === false ? {} : { map: this.mapView() }),
      gameOver: this.gameOver,
    };
  }

  private monsterView(): AgentMonster[] {
    const monsters: readonly KnowledgeMonster[] = this.frame?.monsters ?? [];
    return monsters.filter(monster => !monster.hero).map(monster => {
      const seen = this.glance.find(entry => entry.x === monster.x && entry.y === monster.y);
      return {
        x: monster.x, y: monster.y, name: seen?.name ?? null, sense: monster.sense,
        pet: monster.pet, peaceful: monster.peaceful, health: seen?.health ?? null,
      };
    });
  }

  /** The displayed map, trimmed to what has been seen. Row labels are y; the ruler gives x mod 10. */
  mapView(): AgentMap {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const key of this.chars.keys()) {
      const x = key % 256, y = Math.floor(key / 256);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (!Number.isFinite(x0)) return { x0: 0, y0: 0, ruler: "", rows: [] };
    let ruler = "";
    for (let x = x0; x <= x1; x++) ruler += String(x % 10);
    const rows: string[] = [];
    for (let y = y0; y <= y1; y++) {
      let row = "";
      for (let x = x0; x <= x1; x++) row += this.chars.get(y * 256 + x) ?? " ";
      rows.push(`${String(y).padStart(2, "0")}|${row.replace(/\s+$/, "")}`);
    }
    return { x0, y0, ruler: `  |${ruler}`, rows };
  }

  inventoryView(): { available: boolean; weight?: number; capacity?: number; encumbrance?: number; items: unknown[]; floor: unknown[] } {
    const inventory = this.inventory;
    if (!inventory) return { available: false, items: [], floor: [] };
    return {
      available: true, weight: inventory.weight, capacity: inventory.capacity, encumbrance: inventory.encumbrance,
      items: inventory.objects.map(compactObject), floor: inventory.floor.map(compactObject),
    };
  }

  /** Send one action against the open wait, then wait for the game to settle. */
  async act(action: AgentAction, timeoutMs = 15_000): Promise<AgentActResult> {
    if (!this.port) throw new Error("Session is not attached to a runtime");
    if (this.ended) throw new Error("The game has ended");
    if (!(await this.settle(timeoutMs))) throw new Error("The game is still busy; observe and try again");
    const wait = this.openWait()!;
    const prompt = this.prompt();
    const inputs = this.inputsFor(action, prompt);
    const turnBefore = this.currentTurn();
    const statusBefore = { ...this.status };
    this.movingCursor = "position" in action;
    const commandId = this.port.send(inputs, wait.id, prompt);
    if (commandId === null) {
      this.movingCursor = false;
      throw new Error("The game did not take the input; observe and try again");
    }
    const rejectedError = () => new Error("The input request closed before the action arrived (someone else answered it); observe and try again");
    if (this.rejected.has(commandId)) {
      this.movingCursor = false;
      throw rejectedError();
    }
    // Done once the wait we answered closes, or once the game has read every
    // key we sent and gone quiet (a key that only toggles a menu entry leaves
    // the menu, and its wait, open). The quiet fallback covers keys the
    // runtime handles without reporting them.
    const settled = await new Promise<boolean>(resolve => {
      let expired = false;
      let lastCount = this.eventCount;
      let quietSince = performance.now();
      const deadline = setTimeout(() => { expired = true; resolve(false); }, timeoutMs);
      const poll = () => {
        if (expired) return;
        if (this.eventCount !== lastCount) { lastCount = this.eventCount; quietSince = performance.now(); }
        const answered = this.rejected.has(commandId) || !this.waits.has(wait.id) || this.ended
          || (this.consumedTokens(commandId) >= inputs.length && this.eventCount === lastCount && performance.now() - quietSince > 5)
          || performance.now() - quietSince > 250;
        if (!answered) { setTimeout(poll, 1); return; }
        clearTimeout(deadline);
        this.settle(timeoutMs).then(resolve);
      };
      poll();
    });
    this.consumed.delete(commandId);
    this.movingCursor = false;
    if (this.rejected.delete(commandId)) throw rejectedError();
    const statusChanges: AgentActResult["statusChanges"] = {};
    for (const [key, value] of Object.entries(this.status)) {
      if (statusBefore[key] !== value) statusChanges[key] = { from: statusBefore[key] ?? null, to: value };
    }
    const turnAfter = this.currentTurn();
    return {
      settled,
      turnsElapsed: turnBefore !== null && turnAfter !== null ? turnAfter - turnBefore : null,
      messages: this.unreadMessages(),
      prompt: this.prompt(),
      hero: this.heroView(),
      statusChanges,
      gameOver: this.gameOver,
    };
  }

  private inputsFor(action: AgentAction, prompt: AgentPrompt): string[] {
    const fields = Object.keys(action);
    if (fields.length === 0 || (fields.length > 1 && !("move" in action && fields.every(f => f === "move" || f === "count")))) {
      throw new Error("Give exactly one of keys, move, extended, answer, select, text, dismiss, position, inventory or reveal");
    }
    if ("position" in action) {
      if (prompt.kind !== "position") throw new Error(`No position prompt is open (prompt: ${prompt.kind})`);
      return this.cursorKeysTo(action.position);
    }
    if ("inventory" in action) {
      if (prompt.kind !== "command") throw new Error(`The game is not waiting for a command (prompt: ${prompt.kind})`);
      const operation = action.inventory as InventoryOperation;
      if (!operation || operation.op === "checkpoint" || operation.op === "reveal") throw new Error("Unknown inventory operation");
      const request = encodeInventoryOperation(operation);
      if (!request) throw new Error("The inventory operation is not valid (letters a-zA-Z$, object ids from inventory())");
      return [`${inventoryOperationInputPrefix}${request}`];
    }
    if ("reveal" in action) {
      if (prompt.kind !== "command") throw new Error(`The game is not waiting for a command (prompt: ${prompt.kind})`);
      return [`${inventoryOperationInputPrefix}reveal`];
    }
    if ("keys" in action) {
      if (!Array.isArray(action.keys) || action.keys.length === 0 || action.keys.length > 64) throw new Error("keys must list 1 to 64 keys");
      return action.keys.map(toRuntimeKey);
    }
    if ("move" in action) {
      const key = directionKeys[action.move];
      if (!key) throw new Error(`move must be one of ${agentDirections.join(", ")}`);
      if (prompt.kind === "direction" || prompt.kind === "position") {
        if (action.count !== undefined) throw new Error("count is only for commands");
        return [key];
      }
      if (prompt.kind !== "command") throw new Error(`The game is not waiting for a command (prompt: ${prompt.kind})`);
      if (action.count === undefined) return [key];
      if (!Number.isSafeInteger(action.count) || action.count < 1 || action.count > 999) throw new Error("count must be 1 to 999");
      // The core uses the number pad layout, where 'n' starts a count.
      return ["n", ...String(action.count), key];
    }
    if ("extended" in action) {
      if (prompt.kind !== "command") throw new Error(`The game is not waiting for a command (prompt: ${prompt.kind})`);
      if (!/^[A-Za-z0-9_?-]{1,80}$/.test(action.extended)) throw new Error("Invalid extended command name");
      return ["#", ...action.extended, "Enter"];
    }
    if ("answer" in action) {
      if (prompt.kind !== "yn" && prompt.kind !== "direction" && prompt.kind !== "position") throw new Error(`No question is open (prompt: ${prompt.kind})`);
      return [toRuntimeKey(action.answer)];
    }
    if ("select" in action) {
      if (prompt.kind !== "menu") throw new Error(`No menu is open (prompt: ${prompt.kind})`);
      if (!Array.isArray(action.select)) throw new Error("select must be a list");
      if (!prompt.multi && action.select.length !== 1) throw new Error("This menu takes exactly one selection");
      const menuItems = this.menuItemsForWait();
      const inputs: string[] = [];
      const seen = new Set<number>();
      for (const choice of action.select) {
        const item = menuItems[choice.index];
        if (!item || !isSelectableMenuItem(item) || seen.has(choice.index)) throw new Error(`Menu item ${choice.index} cannot be selected`);
        seen.add(choice.index);
        if (!Number.isInteger(item.menuIndex)) throw new Error(`Menu item ${choice.index} has no menu index`);
        if (choice.count !== undefined && (!Number.isSafeInteger(choice.count) || choice.count < 1 || choice.count > 0x7fffffff)) throw new Error("count must be 1 to 2147483647");
        inputs.push(`${MENU_SELECT_PREFIX}${item.menuIndex}${choice.count !== undefined ? `:${choice.count}` : ""}`);
      }
      if (prompt.multi) inputs.push("Enter");
      return inputs;
    }
    if ("text" in action) {
      if (prompt.kind !== "text") throw new Error(`No text prompt is open (prompt: ${prompt.kind})`);
      if (typeof action.text !== "string" || action.text.length > 255 || action.text.includes("\0")) throw new Error("text must be at most 255 characters");
      return [`${TEXT_INPUT_PREFIX}${action.text}`];
    }
    if ("dismiss" in action) {
      switch (prompt.kind) {
        case "text": return [`${TEXT_INPUT_PREFIX}\x1b`];
        case "info": case "more": return ["Enter"];
        case "yn": case "direction": case "menu": case "position": return ["Escape"];
        default: throw new Error(`Nothing to dismiss (prompt: ${prompt.kind})`);
      }
    }
    throw new Error("Unknown action");
  }

  /**
   * Keys that move a position prompt's cursor to the target and pick it:
   * number pad digits, one square each (the layout has no single key for an
   * eight-square jump), from where getpos() last put the cursor.
   */
  private cursorKeysTo(target: { x: number; y: number }): string[] {
    if (!target || !Number.isSafeInteger(target.x) || !Number.isSafeInteger(target.y) || target.x < 1 || target.x > 79 || target.y < 0 || target.y > 20) {
      throw new Error("position needs x from 1 to 79 and y from 0 to 20");
    }
    // The cursor as getpos() last placed it (it starts where the core said).
    // Not '@' (to the hero): farlook treats it as picking the spot.
    const hero = this.frame?.hero;
    const from = this.positionCursor ?? (hero ? { x: hero.x, y: hero.y } : null);
    if (!from) throw new Error("The cursor position is unknown");
    const keys: string[] = [];
    let dx = target.x - from.x, dy = target.y - from.y;
    const step: Record<string, string> = { "-1,-1": "7", "0,-1": "8", "1,-1": "9", "-1,0": "4", "1,0": "6", "-1,1": "1", "0,1": "2", "1,1": "3" };
    while (dx !== 0 || dy !== 0) {
      const sx = Math.sign(dx), sy = Math.sign(dy);
      keys.push(step[`${sx},${sy}`]);
      dx -= sx; dy -= sy;
    }
    keys.push(".");
    return keys;
  }

  /** What the last reveal action published; null when the core refused (not debug mode). */
  takeReveal(): unknown {
    const reveal = this.lastReveal;
    this.lastReveal = undefined;
    return reveal === undefined ? null : reveal;
  }

  private menuItemsForWait(): Array<Record<string, unknown>> {
    const wait = this.openWait();
    const event = wait ? this.promptByWait.get(wait.id) : undefined;
    return Array.isArray(event?.menuItems) ? event!.menuItems as Array<Record<string, unknown>> : [];
  }
}

/** yn_function passes its default as a character code. */
function defaultChoice(value: unknown): string {
  if (typeof value === "number" && value >= 32 && value < 127) return String.fromCharCode(value);
  if (typeof value === "string" && /^\d{2,3}$/.test(value) && Number(value) >= 32 && Number(value) < 127) return String.fromCharCode(Number(value));
  return typeof value === "string" ? value : "";
}

// BL_MASK_* bits of BL_CONDITION, in bit order (include/botl.h).
const conditionBits = [
  "barehanded", "blind", "busy", "conf", "deaf", "iron", "fly", "foodpois", "glowhands", "grab",
  "hallu", "held", "icy", "inlava", "lev", "parlyz", "ride", "sleeping", "slime", "slippery",
  "stone", "strngl", "stun", "submerged", "termill", "tethered", "trapped", "unconsc", "woundedl", "holding",
];

export function conditionNames(mask: number): string[] {
  if (!Number.isSafeInteger(mask) || mask <= 0) return [];
  return conditionBits.filter((_, bit) => (mask & (1 << bit)) !== 0);
}

function isSelectableMenuItem(item: Record<string, unknown>): boolean {
  if (!item || item.isCategory === true) return false;
  if (typeof item.isSelectable === "boolean") return item.isSelectable;
  if (typeof item.identifier === "number") return item.identifier !== 0;
  if (Number.isInteger(item.menuIndex)) return true;
  return typeof item.accelerator === "string" && item.accelerator.trim() !== "";
}

function compactObject(object: InventoryObject): Record<string, unknown> {
  const out: Record<string, unknown> = { id: object.id, letter: object.letter, name: object.name, class: object.objectClass, quantity: object.quantity };
  if (object.buc) out.buc = object.buc;
  if (object.enchantment !== null) out.enchantment = object.enchantment;
  if (object.charges !== null) out.charges = object.charges;
  if (object.wornMask) out.worn = true;
  if (object.weight !== null) out.weight = object.weight;
  if (object.container) out.container = object.container;
  return out;
}
