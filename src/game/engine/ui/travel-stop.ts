import * as THREE from "three";
import { TILE_SIZE } from "../../constants";
import type { KnowledgeMonster } from "../../../runtime/knowledge";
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
 */
export interface TravelStopDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene">;
  readonly playerMovement: Pick<PlayerMovement, "playerPos">;
  readonly playerKnowledge: Pick<PlayerKnowledge, "monsters">;
  readonly questionMenus: Pick<QuestionMenus, "isInQuestion">;
  readonly directionPrompts: Pick<DirectionPrompts, "isInDirectionQuestion">;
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
  private marker: THREE.Group | null = null;
  private markerUntil = 0;
  private markerMaterials: THREE.Material[] = [];

  /** A map click was sent; it travels when the target is not next to the hero. */
  noteTravel(targetX: number, targetY: number): void {
    const { x, y } = this.dependencies.playerMovement.playerPos;
    if (Math.max(Math.abs(targetX - x), Math.abs(targetY - y)) <= 1) {
      this.cancel();
      return;
    }
    this.cancel();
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
    this.unsubscribe = onHudMessage((text) => {
      if (this.travel && !this.travel.message) this.travel.message = text;
    });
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
    const group = new THREE.Group();
    group.name = "nh3d-travel-stop";
    const color = reason.kind === "monster" ? 0xff5a3c : reason.kind === "objects" ? 0xffd25a : 0x8fd0ff;
    const ringMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(TILE_SIZE * 0.34, TILE_SIZE * 0.46, 28), ringMaterial);
    ring.position.z = 0.04;
    ring.renderOrder = 62;
    group.add(ring);
    const bangMaterial = new THREE.SpriteMaterial({ map: exclamationTexture(color), transparent: true, depthWrite: false, depthTest: false });
    const bang = new THREE.Sprite(bangMaterial);
    bang.scale.set(TILE_SIZE * 0.5, TILE_SIZE * 0.5, 1);
    bang.position.z = TILE_SIZE * 1.05;
    bang.renderOrder = 63;
    group.add(bang);
    group.position.set(reason.x * TILE_SIZE, -reason.y * TILE_SIZE, 0);
    this.dependencies.renderPipeline.scene.add(group);
    this.marker = group;
    this.markerMaterials = [ringMaterial, bangMaterial];
    this.markerUntil = performance.now() + MARKER_MS;
  }

  private updateMarker(timeMs: number): void {
    if (!this.marker) return;
    const left = this.markerUntil - performance.now();
    if (left <= 0) {
      this.clearMarker();
      return;
    }
    const pulse = 1 + 0.18 * Math.sin(timeMs * 0.012);
    const ring = this.marker.children[0];
    ring.scale.set(pulse, pulse, 1);
    const bang = this.marker.children[1];
    bang.position.z = TILE_SIZE * (1.05 + 0.08 * Math.abs(Math.sin(timeMs * 0.01)));
    const fade = Math.min(1, left / 500);
    for (const material of this.markerMaterials) material.opacity = 0.9 * fade;
  }

  private clearMarker(): void {
    if (!this.marker) return;
    this.dependencies.renderPipeline.scene.remove(this.marker);
    this.marker.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    for (const material of this.markerMaterials) {
      (material as THREE.SpriteMaterial).map?.dispose();
      material.dispose();
    }
    this.markerMaterials = [];
    this.marker = null;
  }

  dispose(): void {
    this.cancel();
    this.clearMarker();
  }
}

function exclamationTexture(color: number): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "rgba(0,0,0,0.55)";
  context.beginPath();
  context.arc(32, 32, 26, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
  context.font = "bold 44px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("!", 32, 34);
  return new THREE.CanvasTexture(canvas);
}
