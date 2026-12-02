import * as THREE from "three";
import { TILE_SIZE } from "../../constants";
import { glancedMonsters } from "../../../plus/monster-glance/store";
import type { GlancedMonster } from "../../../runtime/monster-glance";
import type { EngineState } from "../runtime/engine-state";
import type { RenderPipeline } from "./render-pipeline";
import type { TerminalRendering } from "./terminal-rendering";

/**
 * Polypiled: small icons over the monsters the hero sees, telling what one
 * can tell by looking: running away, peaceful, faster than the hero. Pets
 * already wear the billboard heart, so they get no peaceful icon. Only what
 * the core's monster glance lists (never sensed-only monsters).
 */
export interface MonsterMoodsDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene">;
  readonly engineState: Pick<EngineState, "clientOptions">;
  readonly terminalRendering: Pick<TerminalRendering, "isTerminalDisplayMode">;
}

type Mood = "flee" | "peaceful" | "fast";

const moodStyle: Record<Mood, { glyph: string; color: string }> = {
  flee: { glyph: "💨", color: "#9fd8ff" },
  peaceful: { glyph: "☮", color: "#8ee08e" },
  fast: { glyph: "≫", color: "#ffb36b" },
};

const ICON_SIZE = TILE_SIZE * 0.3;
const ICON_Z = TILE_SIZE * 1.12;

function moodsOf(monster: GlancedMonster): Mood[] {
  const moods: Mood[] = [];
  if (monster.flee) moods.push("flee");
  if (monster.peaceful && !monster.tame) moods.push("peaceful");
  if (monster.fast && !monster.tame) moods.push("fast");
  return moods;
}

export class MonsterMoods {
  constructor(private readonly dependencies: MonsterMoodsDependencies) {}

  private group: THREE.Group | null = null;
  private shown: readonly GlancedMonster[] | null = null;
  private readonly materials = new Map<Mood, THREE.SpriteMaterial>();

  update(timeMs: number): void {
    const enabled =
      this.dependencies.engineState.clientOptions.hudMonsterMoods &&
      !this.dependencies.terminalRendering.isTerminalDisplayMode();
    const monsters = enabled ? glancedMonsters() : null;
    if (monsters !== this.shown) {
      this.shown = monsters;
      this.rebuild(monsters ?? []);
    }
    if (this.group) {
      const bob = 0.012 * Math.sin(timeMs * 0.004);
      for (const child of this.group.children) child.position.z = ICON_Z + bob;
    }
  }

  private rebuild(monsters: readonly GlancedMonster[]): void {
    this.clear();
    const group = new THREE.Group();
    group.name = "nh3d-monster-moods";
    for (const monster of monsters) {
      const moods = moodsOf(monster);
      moods.forEach((mood, index) => {
        const material = this.material(mood);
        if (!material) return;
        const sprite = new THREE.Sprite(material);
        sprite.scale.set(ICON_SIZE, ICON_SIZE, 1);
        const offset = (index - (moods.length - 1) / 2) * ICON_SIZE * 1.05;
        sprite.position.set(monster.x * TILE_SIZE + offset, -monster.y * TILE_SIZE, ICON_Z);
        sprite.renderOrder = 64;
        group.add(sprite);
      });
    }
    if (group.children.length === 0) return;
    this.dependencies.renderPipeline.scene.add(group);
    this.group = group;
  }

  private material(mood: Mood): THREE.SpriteMaterial | null {
    let material = this.materials.get(mood);
    if (material) return material;
    const texture = moodTexture(mood);
    if (!texture) return null;
    material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false });
    this.materials.set(mood, material);
    return material;
  }

  /** Scene clear: the icons are rebuilt on the next frame. */
  clear(): void {
    if (this.group) {
      this.dependencies.renderPipeline.scene.remove(this.group);
      this.group = null;
    }
  }

  /** Forces a rebuild (after the scene was cleared). */
  invalidate(): void {
    this.clear();
    this.shown = null;
  }

  dispose(): void {
    this.invalidate();
    this.materials.forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
    this.materials.clear();
  }
}

function moodTexture(mood: Mood): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const { glyph, color } = moodStyle[mood];
  context.fillStyle = "rgba(0,0,0,0.6)";
  context.beginPath();
  context.arc(32, 32, 28, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = color;
  context.lineWidth = 4;
  context.stroke();
  context.fillStyle = color;
  context.font = mood === "flee" ? "34px sans-serif" : "bold 38px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(glyph, 32, 35);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
