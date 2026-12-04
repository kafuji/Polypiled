import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Nh3dClientOptions, PlayerStatsSnapshot } from "../../game/ui-types";
import type { PlayerStatusBadge } from "../../ui/app/status/conditions";
import { useGameStore } from "../../state/gameStore";
import { useI18n } from "../../i18n";
import { presentGameMessage } from "../../i18n/message-presentation";
import { translateStatusBadgeLabel } from "../../i18n/status-text";
import { onHudDamage, onHudMessage, useHudStore } from "./hud-bus";
import { isKillMessage, playImpact, resolveDamageImpact, resolveKillImpact } from "./impact";
import { isConditionWorthANotice, resolveConditionHelp } from "./condition-help";
import { levelKey, resolveLevelTitle } from "./level-titles";
import { fixedProcedure } from "../../game/engine/ui/inventory-procedures";
import { autopickupOperation, loadAutopickupRules } from "./autopickup-rules";
import { DungeonOverview, DungeonOverviewButton, MapNoteRequestDialog } from "./DungeonOverview";
import { gameOwnerKey } from "./game-owner";
import { featuresOf, setAtlasOwner, setOverviewOpen, useAtlasStore } from "./level-atlas";
import { AchievementNotices, JournalButton, JournalDialog } from "./Journal";
import { recordJournalMessage, setJournalOpen, setJournalOwner, useJournalStore } from "./journal-store";
import { TERRAIN_HINTS, loadSeenHints, resolveMessageHint, saveSeenHints, type FirstHint } from "./first-hints";
import { hudTimeout, setHudPauseReason } from "./hud-clock";
import { clearNotifications, HudLaneView, notify } from "./notification-host";
import { clearCenterFeed, noteConditionNotice } from "./center-feed";
import { CenterFeed } from "./CenterFeed";
import { usePlusModalOpen } from "../../state/plus-modals";
import { CLIENT_ACTIONS, clientActionForKey, runClientAction } from "../ui/client-actions";
import { portraitSnapshot, subscribePortrait } from "../portrait-dialog/store";
import { plusStrings } from "../../ui/app/shared/translations";
import "./hud.css";

const hudText = plusStrings.hud;

/**
 * Polypiled: the screen-space HUD layer. The centre feed (every message
 * once; important ones as banners), level title cards and achievements in
 * the top lane, the low-HP pulse, the level-up burst and the ring shown
 * while searching with `s` held. The right column under the minimap holds
 * the map and log buttons, the skill and altar buttons and condition
 * notices; the bottom lane a first-time hint and why travel stopped. Each
 * of those can be turned off in the options.
 */
export interface PlusHudProps {
  readonly active: boolean;
  readonly hidden: boolean;
  readonly clientOptions: Nh3dClientOptions;
  readonly playerStats: PlayerStatsSnapshot;
  readonly playerStatusBadges: readonly PlayerStatusBadge[];
}

export function PlusHud(props: PlusHudProps) {
  if (!props.active) return null;
  return <PlusHudLayer {...props} />;
}

function PlusHudLayer(props: PlusHudProps) {
  const paused = useHudPause(props.hidden);
  const options = props.clientOptions;
  const gameSerial = useHudStore((state) => state.gameSerial);
  // Each game (and each time the HUD comes back) starts with nothing left over.
  useEffect(() => {
    clearNotifications();
    clearCenterFeed();
    return () => {
      clearNotifications();
      clearCenterFeed();
    };
  }, [gameSerial]);
  return (
    <div className={`nh3d-hud-layer${props.hidden ? " is-hidden" : ""}${paused ? " is-paused" : ""}`}>
      {options.hudLowHpPulse ? <LowHpPulse stats={props.playerStats} /> : null}
      <LevelUpBurst level={props.playerStats.level} />
      {options.hudLevelTitleCards ? <LevelTitleCard dungeon={props.playerStats.dungeon} /> : null}
      <CenterFeed clientOptions={options} />
      {options.hudConditionNotices ? (
        <ConditionNotices badges={props.playerStatusBadges} bannersShown={options.hudMessageBanners} />
      ) : null}
      <HeldSearchRing />
      <AutopickupRulesSync />
      <ClientActionKeys paused={props.hidden} />
      <AtlasOwnerSync name={props.playerStats.name} />
      <DungeonOverview />
      <MapNoteRequestDialog />
      <JournalSync name={props.playerStats.name} />
      <JournalDialog />
      <AchievementNotices shown={options.hudAchievementNotices} />
      <HudLaneView lane="top" live="polite" />
      <div className="nh3d-hud-right-column">
        {options.hudMapJournalButtons ? (
          <div className="nh3d-hud-right-buttons">
            <DungeonOverviewButton />
            <JournalButton />
          </div>
        ) : null}
        <EnhanceNotice shown={options.hudActionButtons} />
        {options.hudActionButtons ? <AltarCheckButton badges={props.playerStatusBadges} /> : null}
        <HudLaneView lane="right" />
      </div>
      <div className="nh3d-hud-bottom-lane">
        {options.hudFirstTimeHints ? <FirstTimeHints /> : null}
        {options.hudStopReason ? <StopReasonNote /> : null}
      </div>
      {options.hudImpactEffects ? <ImpactFeel maxHp={props.playerStats.maxHp} /> : null}
    </div>
  );
}

/**
 * Holds the HUD clock while the HUD cannot be seen: the pause menu, a client
 * dialog, a conversation page. Returns whether it is held.
 */
function useHudPause(hidden: boolean): boolean {
  const modalOpen = usePlusModalOpen();
  const portraitOpen = useSyncExternalStore(subscribePortrait, () => portraitSnapshot() !== null, () => false);
  useEffect(() => {
    setHudPauseReason("hidden", hidden);
    setHudPauseReason("plus-modal", modalOpen);
    setHudPauseReason("portrait", portraitOpen);
  }, [hidden, modalOpen, portraitOpen]);
  useEffect(
    () => () => {
      setHudPauseReason("hidden", false);
      setHudPauseReason("plus-modal", false);
      setHudPauseReason("portrait", false);
    },
    [],
  );
  return hidden || modalOpen || portraitOpen;
}

// ---------------------------------------------------------------------------

/** A condition that came back this soon after its last notice is not news again. */
const CONDITION_NOTICE_COOLDOWN_MS = 60_000;

/** New conditions go to the right lane of the notification host. */
function ConditionNotices({ badges, bannersShown }: { badges: readonly PlayerStatusBadge[]; bannersShown: boolean }) {
  const { locale } = useI18n();
  const previous = useRef<Set<string> | null>(null);
  const lastShown = useRef(new Map<string, number>());
  useEffect(() => {
    const keys = new Set(badges.map((badge) => badge.key ?? badge.label));
    const before = previous.current;
    previous.current = keys;
    if (!before) return; // the first status of a session is not news
    const now = performance.now();
    for (const badge of badges) {
      const key = badge.key ?? badge.label;
      if (before.has(key) || !isConditionWorthANotice(badge.key, { bannersShown })) continue;
      const last = lastShown.current.get(key);
      if (last !== undefined && now - last < CONDITION_NOTICE_COOLDOWN_MS) continue;
      lastShown.current.set(key, now);
      noteConditionNotice(key); // the centre feed drops its line about the same thing
      const help = resolveConditionHelp(badge.key);
      const text = help ? (locale === "ja" ? help.ja : help.en) : null;
      const label = translateStatusBadgeLabel(badge.label, locale);
      notify({
        lane: "right",
        key: `condition:${key}`,
        ttlMs: 3600,
        className: `nh3d-hud-notice is-${badge.severity}`,
        render: () => (
          <>
            <div className="nh3d-hud-notice-title">
              <span aria-hidden="true">{help?.icon ?? "•"}</span> {label}
            </div>
            {text ? <div className="nh3d-hud-notice-body">{text.what}</div> : null}
          </>
        ),
      });
    }
  }, [badges, locale]);
  return null;
}

// ---------------------------------------------------------------------------

/** Posts the level title card to the top lane, ahead of waiting achievements. */
function LevelTitleCard({ dungeon }: { dungeon: string }) {
  const { locale } = useI18n();
  const knowledge = useHudStore((state) => state.knowledge);
  const gameSerial = useHudStore((state) => state.gameSerial);
  const shown = useRef<{ serial: number; levels: Set<string>; specials: Set<string> }>({
    serial: -1,
    levels: new Set(),
    specials: new Set(),
  });
  const level = knowledge?.level ?? null;
  const key = level ? levelKey(level) : null;
  const special = level?.specialLevel ?? null;
  useEffect(() => {
    if (!level || !key) return;
    const memory = shown.current;
    if (memory.serial !== gameSerial) {
      memory.serial = gameSerial;
      memory.levels.clear();
      memory.specials.clear();
    }
    const newLevel = !memory.levels.has(key);
    const newSpecial = special !== null && !memory.specials.has(`${key}:${special}`);
    // A plain level only gets a card when first arriving; a recognized special level always does.
    if (!newLevel && !newSpecial) return;
    memory.levels.add(key);
    if (special) memory.specials.add(`${key}:${special}`);
    const title = resolveLevelTitle(level, dungeon, locale);
    notify({
      lane: "top",
      key: "level-title",
      group: "level-title",
      priority: true,
      ttlMs: title.special ? 3600 : 2600,
      className: `nh3d-hud-title-card${title.special ? " is-special" : ""}`,
      render: () => (
        <>
          <div className="nh3d-hud-title-card-rule" />
          <div className="nh3d-hud-title-card-title">{title.title}</div>
          {title.subtitle ? <div className="nh3d-hud-title-card-subtitle">{title.subtitle}</div> : null}
          <div className="nh3d-hud-title-card-rule" />
        </>
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, special, gameSerial]);
  return null;
}

// ---------------------------------------------------------------------------

function LowHpPulse({ stats }: { stats: PlayerStatsSnapshot }) {
  const max = Math.max(1, stats.maxHp);
  const fraction = stats.hp / max;
  // NetHack's own "low HP" is below 1/7 of max or under 6; warn a little earlier.
  const critical = stats.hp < 6 || fraction < 1 / 7;
  const low = critical || fraction < 1 / 3;
  if (!low || stats.hp <= 0) return null;
  return <div className={`nh3d-hud-low-hp${critical ? " is-critical" : ""}`} aria-hidden="true" />;
}

// ---------------------------------------------------------------------------

function LevelUpBurst({ level }: { level: number }) {
  const { locale } = useI18n();
  const previous = useRef<number | null>(null);
  const gameSerial = useHudStore((state) => state.gameSerial);
  const serialRef = useRef(gameSerial);
  const [burst, setBurst] = useState<{ id: number; level: number; at: number } | null>(null);
  // The rank title earned with this level (Journal.tsx AchievementNotices), as the subtitle.
  const rankTitle = useHudStore((state) => state.rankTitle);
  useEffect(() => {
    if (serialRef.current !== gameSerial) {
      serialRef.current = gameSerial;
      previous.current = null;
    }
    const before = previous.current;
    previous.current = level;
    if (before === null || level <= before) return;
    const id = Date.now();
    setBurst({ id, level, at: performance.now() });
    return hudTimeout(() => setBurst((current) => (current?.id === id ? null : current)), 2600);
  }, [level, gameSerial]);
  if (!burst) return null;
  const rank = rankTitle && Math.abs(rankTitle.at - burst.at) < 4000 ? rankTitle.text : null;
  return (
    <div className="nh3d-hud-level-up" key={burst.id} role="status">
      <div className="nh3d-hud-level-up-ring" aria-hidden="true" />
      <div className="nh3d-hud-level-up-text">
        {hudText.levelUp(burst.level)}
        {rank ? <div className="nh3d-hud-level-up-rank">{rank}</div> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

const enhanceReady = /\byou feel more confident in your\b/i;
const enhanceDone = /\byou are now (?:more|most) skilled in\b|\byou are now (?:basic|skilled|expert|master|grand master)\b/i;

/** Remembers whether skills can be advanced even while the button is turned off. */
function EnhanceNotice({ shown }: { readonly shown: boolean }) {
  const { locale } = useI18n();
  const controller = useGameStore((state) => state.engineController);
  const gameSerial = useHudStore((state) => state.gameSerial);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(false), [gameSerial]);
  useEffect(() => onHudMessage((text) => {
    if (enhanceReady.test(text)) setReady(true);
    else if (enhanceDone.test(text)) setReady(false);
  }), []);
  if (!ready || !shown) return null;
  return (
    <button
      className="nh3d-hud-enhance"
      type="button"
      onClick={() => {
        setReady(false);
        controller?.runExtendedCommand("enhance");
      }}
      title={hudText.enhance.title}
    >
      <span aria-hidden="true">⚔</span>
      {" "}{hudText.enhance.label}
    </button>
  );
}

// ---------------------------------------------------------------------------

function HeldSearchRing() {
  const heldSearch = useHudStore((state) => state.heldSearch);
  const { locale } = useI18n();
  if (!heldSearch) return null;
  const turn = heldSearch.count % 10;
  const progress = turn === 0 && heldSearch.count > 0 ? 1 : turn / 10;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="nh3d-hud-search-ring" aria-live="polite">
      <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <circle className="nh3d-hud-search-ring-track" cx="32" cy="32" r={radius} />
        <circle
          className="nh3d-hud-search-ring-fill"
          cx="32"
          cy="32"
          r={radius}
          strokeDasharray={`${circumference * progress} ${circumference}`}
        />
      </svg>
      <div className="nh3d-hud-search-ring-count">{heldSearch.count}</div>
      <div className="nh3d-hud-search-ring-label">{hudText.searching}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** How long a kill waits for the damage of its blow. */
const KILL_WEIGH_MS = 80;

function ImpactFeel({ maxHp }: { maxHp: number }) {
  const maxHpRef = useRef(maxHp);
  maxHpRef.current = maxHp;
  useEffect(() => {
    // A kill is weighed by the blow that made it. The damage of a message
    // arrives just after the message (engine-messages.ts), so the kill
    // waits a moment for it, and that blow plays as part of the kill.
    let killBlow: number | null = null;
    let killTimer: number | null = null;
    const offDamage = onHudDamage((kind, amount) => {
      if (kind === "dealt" && killBlow !== null) {
        killBlow = Math.max(killBlow, amount);
        return;
      }
      const strength = resolveDamageImpact(kind, amount, maxHpRef.current);
      if (strength) playImpact(strength);
    });
    const offMessage = onHudMessage((text) => {
      if (!isKillMessage(text) || killBlow !== null) return;
      killBlow = 0;
      killTimer = window.setTimeout(() => {
        playImpact(resolveKillImpact(killBlow ?? 0));
        killBlow = null;
        killTimer = null;
      }, KILL_WEIGH_MS);
    });
    return () => {
      offDamage();
      offMessage();
      if (killTimer !== null) window.clearTimeout(killTimer);
    };
  }, []);
  return null;
}

// ---------------------------------------------------------------------------

/**
 * F4 opens the dungeon overview and F8 the adventure log (client-actions.ts);
 * the same key closes it again. Not while the game asks something or a game
 * window is open, nor while typing.
 */
function ClientActionKeys({ paused }: { readonly paused: boolean }) {
  useEffect(() => {
    if (paused) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = clientActionForKey(event);
      if (!action) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      const overviewOpen = useAtlasStore.getState().overviewOpen;
      const journalOpen = useJournalStore.getState().open;
      const ownOpen = action === CLIENT_ACTIONS.overview ? overviewOpen : journalOpen;
      if (!ownOpen) {
        const store = useGameStore.getState();
        const busy = store.inventory.visible
          || !!store.question
          || !!store.directionQuestion
          || !!store.infoMenu
          || !!store.textInput
          || !!store.positionRequest
          || store.positionInputActive
          || store.gameOver.active
          || store.newGamePrompt.visible
          || store.inventoryScreenOpen;
        if (busy) return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (ownOpen) {
        if (action === CLIENT_ACTIONS.overview) setOverviewOpen(false);
        else setJournalOpen(false);
      } else {
        runClientAction(action);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [paused]);
  return null;
}

// ---------------------------------------------------------------------------

/** This game's key for what the atlas and the log keep (game-owner.ts), once known. */
function useGameOwner(name: string): string | null {
  const gameId = useGameStore((state) => state.inventoryState?.gameId ?? null);
  return gameOwnerKey(name, gameId);
}

/** Keeps the dungeon atlas under this game (localStorage). */
function AtlasOwnerSync({ name }: { readonly name: string }) {
  const owner = useGameOwner(name);
  useEffect(() => {
    if (owner) setAtlasOwner(owner);
  }, [owner]);
  return null;
}

/** The game serial the saved autopickup rules were last sent for. */
let autopickupAppliedSerial = -1;

/** Sends the saved autopickup rules once at the start of every game. */
function AutopickupRulesSync() {
  const controller = useGameStore((state) => state.engineController);
  const serial = useHudStore((state) => state.gameSerial);
  const ready = useHudStore((state) => state.knowledge !== null);
  useEffect(() => {
    if (!controller || !ready || autopickupAppliedSerial === serial) return;
    autopickupAppliedSerial = serial;
    const rules = loadAutopickupRules();
    if (!rules) return;
    controller.runInventoryProcedure(fixedProcedure("Autopickup rules", [autopickupOperation(rules)]));
  }, [controller, ready, serial]);
  return null;
}

// ---------------------------------------------------------------------------

/** Coins, the iron ball and its chain never need an altar check. */
const ALTAR_SKIP_CLASSES = new Set([12, 15, 16]);

/**
 * Conditions under which an altar check tells nothing: blind, nothing
 * flashes; levitating, what is dropped cannot be picked up again.
 */
const ALTAR_USELESS_CONDITIONS = new Set(["cond:2", "cond:16384"]);

function AltarCheckButton({ badges }: { readonly badges: readonly PlayerStatusBadge[] }) {
  const { locale } = useI18n();
  const floorHere = useGameStore((state) => state.floorHere);
  const inventory = useGameStore((state) => state.inventoryState);
  const controller = useGameStore((state) => state.engineController);
  const procedure = useGameStore((state) => state.inventoryProcedure);
  if (!floorHere || floorHere.hidden || !/^altar/i.test(floorHere.feature.trim()) || !inventory) return null;
  if (procedure?.status === "running") return null;
  if (badges.some((badge) => badge.key !== undefined && ALTAR_USELESS_CONDITIONS.has(badge.key))) return null;
  const unknown = inventory.objects.filter(
    (object) => object.buc === null && object.wornMask === 0 && !object.unpaid && !ALTAR_SKIP_CLASSES.has(object.objectClass),
  );
  if (unknown.length === 0) return null;
  const run = (): void => {
    const items = unknown.map((object) => ({ id: object.id }));
    controller?.runInventoryProcedure(
      fixedProcedure(hudText.altar.procedure, [
        { op: "drop", items },
        { op: "pickup", items },
      ]),
    );
  };
  return (
    <button className="nh3d-hud-altar" type="button" onClick={run}>
      <span aria-hidden="true">✨</span>{" "}
      {hudText.altar.button(unknown.length)}
    </button>
  );
}

// ---------------------------------------------------------------------------

function StopReasonNote() {
  const { locale } = useI18n();
  const reason = useHudStore((state) => state.stopReason);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!reason) return;
    setVisible(true);
    return hudTimeout(() => setVisible(false), 2600);
  }, [reason]);
  if (!reason || !visible) return null;
  const ja = locale === "ja";
  let text: string;
  switch (reason.kind) {
    case "monster":
      text = hudText.stopReason.monster;
      break;
    case "objects":
      text = hudText.stopReason.objects;
      break;
    case "message":
      text = hudText.stopReason.message(presentGameMessage(reason.message ?? "", locale).text);
      break;
    default:
      text = hudText.stopReason.other;
      break;
  }
  return (
    <div className={`nh3d-hud-stop-reason is-${reason.kind}`} key={reason.at}>
      <span aria-hidden="true">!</span> {text}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Keeps the adventure log under this game and feeds it messages. */
function JournalSync({ name }: { readonly name: string }) {
  const owner = useGameOwner(name);
  useEffect(() => {
    if (owner) setJournalOwner(owner);
  }, [owner]);
  useEffect(() => onHudMessage((text) => recordJournalMessage(text)), []);
  return null;
}

// ---------------------------------------------------------------------------

/** One-line hints the first time the hero comes across something (first-hints.ts). */
function FirstTimeHints() {
  const { locale } = useI18n();
  const seen = useRef<Set<string> | null>(null);
  const offered = useRef(new Set<string>());
  const [queue, setQueue] = useState<readonly FirstHint[]>([]);
  const levels = useAtlasStore((state) => state.levels);
  const currentKey = useAtlasStore((state) => state.currentKey);

  const offer = (hint: FirstHint): void => {
    const known = seen.current ?? (seen.current = loadSeenHints());
    if (known.has(hint.id) || offered.current.has(hint.id)) return;
    offered.current.add(hint.id);
    setQueue((current) => [...current, hint]);
  };
  // A hint counts as seen once it was on screen for its time or closed by hand.
  const finish = (hint: FirstHint): void => {
    const known = seen.current ?? (seen.current = loadSeenHints());
    if (!known.has(hint.id)) {
      known.add(hint.id);
      saveSeenHints(known);
    }
    setQueue((current) => (current[0]?.id === hint.id ? current.slice(1) : current));
  };

  useEffect(() => onHudMessage((text) => {
    const hint = resolveMessageHint(text);
    if (hint) offer(hint);
  }), []);

  // Terrain the hero has seen on this level.
  const level = currentKey ? levels[currentKey] : undefined;
  useEffect(() => {
    if (!level) return;
    const present = featuresOf(level);
    for (const entry of TERRAIN_HINTS) {
      if (present.includes(entry.terrain)) offer(entry.hint);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level?.terrain]);

  const hint = queue[0];
  useEffect(() => {
    if (!hint) return;
    return hudTimeout(() => finish(hint), 9000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hint]);
  if (!hint) return null;
  const ja = locale === "ja";
  return (
    <div className="nh3d-hud-hint" role="status" key={hint.id}>
      <span className="nh3d-hud-hint-icon" aria-hidden="true">{hint.icon}</span>
      <span className="nh3d-hud-hint-text">
        <span className="nh3d-hud-hint-label">{hudText.hint.label}</span>
        {ja ? hint.ja : hint.en}
      </span>
      <button
        type="button"
        className="nh3d-hud-hint-close"
        title={hudText.hint.close}
        onClick={() => finish(hint)}
      >
        ✕
      </button>
    </div>
  );
}
