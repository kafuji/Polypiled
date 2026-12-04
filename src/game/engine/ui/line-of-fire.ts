import * as THREE from "three";
import { TILE_SIZE } from "../../constants";
import { KnowledgeTerrain } from "../../../runtime/knowledge";
import type { DirectionPromptOverlayButtonId } from "../../DirectionPromptOverlay";
import type { DirectionPrompts } from "./direction-prompts";
import type { EngineState } from "../runtime/engine-state";
import type { InputCommands } from "../input/input-commands";
import type { PlayerKnowledge } from "../world/player-knowledge";
import type { PlayerMovement } from "../world/player-movement";
import type { RenderPipeline } from "../rendering/render-pipeline";
import {
  traceLineOfFire,
  type LineOfFireKind,
  type LineOfFireMap,
  type LineOfFireTrace,
} from "./line-of-fire-path";

/**
 * Polypiled: while the hero picks a direction to throw, fire, zap or cast,
 * the floor shows where it would go: a thrown object's reach up to the first
 * monster, a ray's path with its bounces. The chosen (hovered or previewed)
 * direction is drawn strongly, the others faintly. A pet, a peaceful monster
 * or the hero in the way turns the line red.
 */
export interface LineOfFireDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene">;
  readonly engineState: Pick<EngineState, "clientOptions">;
  readonly playerKnowledge: Pick<PlayerKnowledge, "available" | "terrain" | "monsters" | "revision">;
  readonly playerMovement: Pick<PlayerMovement, "playerPos">;
  readonly inputCommands: Pick<InputCommands, "lastCommandInput">;
  readonly directionPrompts: Pick<
    DirectionPrompts,
    | "isInDirectionQuestion"
    | "directionPromptHoveredButtonId"
    | "getDirectionPromptOverlayPreviewInput"
    | "resolveDirectionPromptOverlayButtonFromInput"
  >;
  /** Draw order of marks on the floor: over shadows, under billboards (aim-highlights.ts). */
  readonly floorMarkRenderOrder: () => number;
}

const DIRECTIONS: ReadonlyArray<[DirectionPromptOverlayButtonId, number, number]> = [
  ["northwest", -1, -1],
  ["north", 0, -1],
  ["northeast", 1, -1],
  ["west", -1, 0],
  ["east", 1, 0],
  ["southwest", -1, 1],
  ["south", 0, 1],
  ["southeast", 1, 1],
];

const FLOOR_Z = 0.035;

export function lineOfFireKindForCommand(input: string | null): LineOfFireKind | null {
  switch (input) {
    case "t":
    case "f":
      return "throw";
    case "z":
    case "Z":
      return "ray";
    default:
      return null;
  }
}

export class LineOfFire {
  constructor(private readonly dependencies: LineOfFireDependencies) {}

  private group: THREE.Group | null = null;
  private signature = "";
  private readonly materials = new Map<string, THREE.MeshBasicMaterial>();
  private readonly geometry = new THREE.PlaneGeometry(TILE_SIZE * 0.42, TILE_SIZE * 0.42);
  private readonly bounceGeometry = new THREE.RingGeometry(TILE_SIZE * 0.18, TILE_SIZE * 0.3, 20);

  update(timeMs: number): void {
    const prompts = this.dependencies.directionPrompts;
    const kind = lineOfFireKindForCommand(this.dependencies.inputCommands.lastCommandInput);
    const active =
      this.dependencies.engineState.clientOptions.hudLineOfFire &&
      prompts.isInDirectionQuestion &&
      kind !== null &&
      this.dependencies.playerKnowledge.available;
    if (!active || !kind) {
      this.hide();
      return;
    }
    const chosen =
      prompts.directionPromptHoveredButtonId ??
      prompts.resolveDirectionPromptOverlayButtonFromInput(prompts.getDirectionPromptOverlayPreviewInput());
    const { x, y } = this.dependencies.playerMovement.playerPos;
    const signature = `${kind}:${x},${y}:${chosen ?? ""}:${this.dependencies.playerKnowledge.revision}`;
    if (signature !== this.signature) {
      this.signature = signature;
      this.rebuild(kind, x, y, chosen);
    }
    if (this.group) {
      const pulse = 0.75 + 0.25 * Math.sin(timeMs * 0.008);
      for (const child of this.group.children) {
        const strong = child.userData.strong === true;
        const material = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        material.opacity = (child.userData.baseOpacity as number) * (strong ? pulse : 1);
      }
    }
  }

  private rebuild(kind: LineOfFireKind, heroX: number, heroY: number, chosen: DirectionPromptOverlayButtonId | null): void {
    this.hide();
    const group = new THREE.Group();
    group.name = "nh3d-line-of-fire";
    const map = this.buildMap();
    for (const [id, dx, dy] of DIRECTIONS) {
      const strong = chosen === id;
      if (chosen && !strong && chosen !== "self") {
        // With a direction chosen, the rest stay very faint.
        this.addTrace(group, traceLineOfFire(heroX, heroY, dx, dy, kind, map), kind, false, 0.1);
        continue;
      }
      this.addTrace(group, traceLineOfFire(heroX, heroY, dx, dy, kind, map), kind, strong, strong ? 0.75 : 0.22);
    }
    this.dependencies.renderPipeline.scene.add(group);
    this.group = group;
  }

  private addTrace(group: THREE.Group, trace: LineOfFireTrace, kind: LineOfFireKind, strong: boolean, opacity: number): void {
    const danger = trace.endangersFriend;
    for (const step of trace.steps) {
      const fade = 1 - Math.max(0, step.distance - 4) / 14;
      const color = step.friendly ? "friend" : step.hostile ? "target" : danger ? "danger" : kind;
      const mesh = new THREE.Mesh(this.geometry, this.material(color));
      mesh.position.set(step.x * TILE_SIZE, -step.y * TILE_SIZE, FLOOR_Z);
      mesh.rotation.z = Math.PI / 4;
      // Polypiled: over the target's shadow, under its billboard, like the aim highlight.
      const floorOrder = this.dependencies.floorMarkRenderOrder();
      mesh.renderOrder = floorOrder;
      mesh.userData.strong = strong;
      mesh.userData.baseOpacity = opacity * fade;
      group.add(mesh);
      if (step.bounce) {
        const ring = new THREE.Mesh(this.bounceGeometry, this.material(danger ? "danger" : "bounce"));
        ring.position.set(step.x * TILE_SIZE, -step.y * TILE_SIZE, FLOOR_Z + 0.002);
        ring.renderOrder = floorOrder + 0.01;
        ring.userData.strong = strong;
        ring.userData.baseOpacity = opacity;
        group.add(ring);
      }
    }
  }

  private buildMap(): LineOfFireMap {
    const knowledge = this.dependencies.playerKnowledge;
    const monsters = new Map<number, { friendly: boolean }>();
    for (const monster of knowledge.monsters) {
      if (monster.hero || monster.steed) continue;
      if (monster.sense === "remembered-invisible" || monster.sense === "warning") continue;
      monsters.set(monster.y * 256 + monster.x, { friendly: monster.pet || monster.peaceful });
    }
    return {
      passable: (x, y) => knowledge.terrain(x, y) >= KnowledgeTerrain.pool,
      doorway: (x, y) => knowledge.terrain(x, y) === KnowledgeTerrain.door,
      monster: (x, y) => monsters.get(y * 256 + x) ?? null,
    };
  }

  private material(kind: string): THREE.MeshBasicMaterial {
    let material = this.materials.get(kind);
    if (!material) {
      const color =
        kind === "friend" || kind === "danger"
          ? 0xff3b3b
          : kind === "target"
            ? 0xffb02e
            : kind === "bounce"
              ? 0xfff07a
              : kind === "ray"
                ? 0x7fd8ff
                : 0xffe9a8;
      material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.materials.set(kind, material);
    }
    return material.clone();
  }

  hide(): void {
    this.signature = "";
    if (!this.group) return;
    this.dependencies.renderPipeline.scene.remove(this.group);
    for (const child of this.group.children) {
      ((child as THREE.Mesh).material as THREE.Material).dispose();
    }
    this.group = null;
  }

  dispose(): void {
    this.hide();
    this.materials.forEach((material) => material.dispose());
    this.materials.clear();
    this.geometry.dispose();
    this.bounceGeometry.dispose();
  }
}
