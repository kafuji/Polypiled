import * as THREE from "three";
import { TILE_SIZE } from "../../constants";
import { KnowledgeTerrain, isWallTerrain, type KnowledgeMonster } from "../../../runtime/knowledge";
import { onHudMessage, useHudStore, type HudStopReason } from "../../../plus/hud/hud-bus";
import { useGameStore } from "../../../state/gameStore";
import type { PlayerKnowledge } from "../world/player-knowledge";
import type { PlayerMovement } from "../world/player-movement";
import type { RenderPipeline } from "../rendering/render-pipeline";
import type { QuestionMenus } from "./question-menus";
import type { DirectionPrompts } from "./direction-prompts";

/**
 * Polypiled: when a click-travel stops short of where it was going, mark
 * why on the map: the monster that came into view, the objects stepped on,
 * or the message that interrupted it. The HUD shows the reason as text.
 * The ring lies on the floor here; the "!" over it is drawn by the world
 * markers (world-markers.ts, from stopMarker()), above the head of whoever
 * stands there.
 *
 * Only a click on open ground the hero cannot reach in one step is watched:
 * a click on a wall, unseen rock or a monster ends next to it on purpose.
 * A key pressed on the way takes over, and the reason is the last message
 * before the stop.
 */
export interface TravelStopDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene">;
  readonly playerMovement: Pick<PlayerMovement, "playerPos">;
  readonly playerKnowledge: Pick<PlayerKnowledge, "monsters" | "terrain">;
  readonly questionMenus: Pick<QuestionMenus, "isInQuestion">;
  readonly directionPrompts: Pick<DirectionPrompts, "isInDirectionQuestion">;
  /** Draw order of marks on the floor: over shadows, under billboards (aim-highlights.ts). */
  readonly floorMarkRenderOrder: () => number;
}

/** The "!" the world markers show while a stop is marked. */
export interface TravelStopMarker {
  readonly x: number;
  readonly y: number;
  readonly color: number;
  /** 0..1, fading out at the end. */
  readonly opacity: number;
}

/** The hero has not moved for this long: travel is over. */
const SETTLE_MS = 420;
/** Give up watching a travel that never started. */
const START_TIMEOUT_MS = 1500;
const MARKER_MS = 2600;

interface Travel {
  readonly targetX: number;
  readonly targetY: number;
  readonly startedAt: number;
  readonly monstersAtStart: Set<string>;
  lastX: number;
  lastY: number;
  lastMoveAt: number;
  moved: boolean;
  message: string | null;
}

function monsterKey(monster: KnowledgeMonster): string {
  return monster.id !== null ? `id:${monster.id}` : `at:${monster.x},${monster.y}`;
}

function isWatchedMonster(monster: KnowledgeMonster): boolean {
  return !monster.hero && !monster.pet && !monster.peaceful && !monster.steed && monster.sense !== "remembered-invisible";
}

export class TravelStop {
  constructor(private readonly dependencies: TravelStopDependencies) {}

  private travel: Travel | null = null;
  private unsubscribe: (() => void) | null = null;
  private marker: THREE.Mesh | null = null;
  private markerMaterial: THREE.MeshBasicMaterial | null = null;
  private markerReason: { x: number; y: number; color: number } | null = null;
  private markerUntil = 0;

  /** A map click was sent; it travels when the target is not next to the hero. */
  noteTravel(targetX: number, targetY: number): void {
    const { x, y } = this.dependencies.playerMovement.playerPos;
    this.cancel();
    if (Math.max(Math.abs(targetX - x), Math.abs(targetY - y)) <= 1) return;
    const terrain = this.dependencies.playerKnowledge.terrain(targetX, targetY);
    if (terrain === KnowledgeTerrain.stone || isWallTerrain(terrain)) return;
    if (this.dependencies.playerKnowledge.monsters.some((monster) => !monster.hero && monster.x === targetX && monster.y === targetY)) return;
    const now = performance.now();
    this.travel = {
      targetX,
      targetY,
      startedAt: now,
      monstersAtStart: new Set(this.dependencies.playerKnowledge.monsters.filter(isWatchedMonster).map(monsterKey)),
      lastX: x,
      lastY: y,
      lastMoveAt: now,
      moved: false,
      message: null,
    };
    // The last message before the stop is the one that stopped it.
    const offMessage = onHudMessage((text) => {
      if (this.travel) this.travel.message = text;
    });
    // A key pressed on the way (to stop, or to walk on) takes over from the travel.
    const onKey = (event: KeyboardEvent): void => {
      if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) this.cancel();
    };
    window.addEventListener("keydown", onKey, true);
    this.unsubscribe = () => {
      offMessage();
      window.removeEventListener("keydown", onKey, true);
    };
    this.clearMarker();
  }

  cancel(): void {
    this.travel = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  update(timeMs: number): void {
    this.updateMarker(timeMs);
    const travel = this.travel;
    if (!travel) return;
    const now = performance.now();
    const { x, y } = this.dependencies.playerMovement.playerPos;
    if (x !== travel.lastX || y !== travel.lastY) {
      travel.lastX = x;
      travel.lastY = y;
      travel.lastMoveAt = now;
      travel.moved = true;
      return;
    }
    if (!travel.moved) {
      if (now - travel.startedAt > START_TIMEOUT_MS) this.cancel();
      return;
    }
    if (now - travel.lastMoveAt < SETTLE_MS) return;
    // A prompt that came up on the way (a shopkeeper, a question) explains itself.
    const prompted = this.dependencies.questionMenus.isInQuestion || this.dependencies.directionPrompts.isInDirectionQuestion;
    const arrived = x === travel.targetX && y === travel.targetY;
    const finished = travel;
    this.cancel();
    if (arrived || prompted) return;
    this.explain(finished, x, y);
  }

  private explain(travel: Travel, heroX: number, heroY: number): void {
    const newcomers = this.dependencies.playerKnowledge.monsters
      .filter(isWatchedMonster)
      .filter((monster) => !travel.monstersAtStart.has(monsterKey(monster)));
    let reason: HudStopReason;
    if (newcomers.length > 0) {
      const nearest = newcomers.reduce((best, monster) =>
        Math.max(Math.abs(monster.x - heroX), Math.abs(monster.y - heroY)) <
        Math.max(Math.abs(best.x - heroX), Math.abs(best.y - heroY))
          ? monster
          : best,
      );
      reason = { kind: "monster", x: nearest.x, y: nearest.y, message: null, at: performance.now() };
    } else if (travel.message) {
      reason = { kind: "message", x: heroX, y: heroY, message: travel.message, at: performance.now() };
    } else if ((useGameStore.getState().floorHere?.count ?? 0) > 0) {
      reason = { kind: "objects", x: heroX, y: heroY, message: null, at: performance.now() };
    } else {
      reason = { kind: "other", x: heroX, y: heroY, message: null, at: performance.now() };
    }
    useHudStore.getState().setStopReason(reason);
    this.showMarker(reason);
  }

  private showMarker(reason: HudStopReason): void {
    this.clearMarker();
    const color = reason.kind === "monster" ? 0xff5a3c : reason.kind === "objects" ? 0xffd25a : 0x8fd0ff;
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(TILE_SIZE * 0.34, TILE_SIZE * 0.46, 28), material);
    ring.name = "nh3d-travel-stop";
    ring.position.set(reason.x * TILE_SIZE, -reason.y * TILE_SIZE, 0.04);
    // Polypiled: over the shadows, under the billboards, like the aim highlight.
    ring.renderOrder = this.dependencies.floorMarkRenderOrder();
    this.dependencies.renderPipeline.scene.add(ring);
    this.marker = ring;
    this.markerMaterial = material;
    this.markerReason = { x: reason.x, y: reason.y, color };
    this.markerUntil = performance.now() + MARKER_MS;
  }

  /** The "!" to show over the stop, while it is marked. */
  stopMarker(): TravelStopMarker | null {
    if (!this.markerReason) return null;
    const left = this.markerUntil - performance.now();
    if (left <= 0) return null;
    return { ...this.markerReason, opacity: Math.min(1, left / 500) };
  }

  private updateMarker(timeMs: number): void {
    if (!this.marker || !this.markerMaterial) return;
    const left = this.markerUntil - performance.now();
    if (left <= 0) {
      this.clearMarker();
      return;
    }
    const pulse = 1 + 0.18 * Math.sin(timeMs * 0.012);
    this.marker.scale.set(pulse, pulse, 1);
    this.markerMaterial.opacity = 0.9 * Math.min(1, left / 500);
  }

  private clearMarker(): void {
    this.markerReason = null;
    if (!this.marker) return;
    this.dependencies.renderPipeline.scene.remove(this.marker);
    this.marker.geometry.dispose();
    this.markerMaterial?.dispose();
    this.markerMaterial = null;
    this.marker = null;
  }

  /** A new level or game: nothing marked stays behind. */
  clear(): void {
    this.cancel();
    this.clearMarker();
    useHudStore.getState().setStopReason(null);
  }

  dispose(): void {
    this.cancel();
    this.clearMarker();
  }
}
