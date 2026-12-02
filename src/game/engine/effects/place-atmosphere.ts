import * as THREE from "three";
import { TILE_SIZE, WALL_HEIGHT } from "../../constants";
import type { KnowledgeLevel } from "../../../runtime/knowledge";
import type { EngineState } from "../runtime/engine-state";
import type { PlayerKnowledge } from "../world/player-knowledge";
import type { PlayerMovement } from "../world/player-movement";
import type { RenderPipeline } from "../rendering/render-pipeline";
import type { TerminalRendering } from "../rendering/terminal-rendering";

/**
 * Polypiled: the feel of a place. Each region gets a color grade in the
 * tone pass (warm torchlight in the Mines, red heat in Gehennom, a cold blue
 * in Sokoban) and a drift of particles around the hero (dust, embers,
 * drips, motes). Grades blend over a second or two when the region changes.
 */
export interface PlaceAtmosphereDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene" | "toneAdjustPass">;
  readonly engineState: Pick<EngineState, "clientOptions">;
  readonly playerKnowledge: Pick<PlayerKnowledge, "level">;
  readonly playerMovement: Pick<PlayerMovement, "playerPos">;
  readonly terminalRendering: Pick<TerminalRendering, "isTerminalDisplayMode">;
}

type ParticleKind = "dust" | "embers" | "drips" | "motes" | "none";

interface PlaceLook {
  readonly tint: readonly [number, number, number];
  readonly lift: readonly [number, number, number];
  readonly saturation: number;
  readonly particles: ParticleKind;
  readonly density: number;
}

const neutral: PlaceLook = { tint: [1, 1, 1], lift: [0, 0, 0], saturation: 1, particles: "dust", density: 0.35 };

const looks: Readonly<Record<string, PlaceLook>> = {
  dungeon: neutral,
  mines: { tint: [1.07, 1.0, 0.86], lift: [0.03, 0.015, 0], saturation: 1.05, particles: "dust", density: 1 },
  sokoban: { tint: [0.9, 0.98, 1.1], lift: [0, 0.01, 0.035], saturation: 0.88, particles: "motes", density: 0.7 },
  gehennom: { tint: [1.16, 0.9, 0.78], lift: [0.05, 0.005, 0], saturation: 1.1, particles: "embers", density: 1 },
  sanctum: { tint: [1.22, 0.84, 0.8], lift: [0.07, 0, 0], saturation: 1.15, particles: "embers", density: 1.3 },
  water: { tint: [0.92, 1.02, 1.08], lift: [0, 0.015, 0.03], saturation: 0.95, particles: "drips", density: 1 },
  quest: { tint: [1.02, 0.98, 1.06], lift: [0.01, 0, 0.02], saturation: 1.02, particles: "motes", density: 0.5 },
  endgame: { tint: [1.05, 1.05, 1.1], lift: [0.02, 0.02, 0.04], saturation: 1.05, particles: "motes", density: 1 },
  fire: { tint: [1.2, 0.92, 0.75], lift: [0.06, 0.01, 0], saturation: 1.1, particles: "embers", density: 1.6 },
};

function resolvePlace(level: KnowledgeLevel | null): string {
  if (!level) return "dungeon";
  switch (level.specialLevel) {
    case "medusa":
    case "castle":
    case "water":
    case "juiblex":
      return "water";
    case "sanctum":
      return "sanctum";
    case "fire":
      return "fire";
    case "earth":
    case "air":
    case "astral":
      return "endgame";
    default:
      break;
  }
  if (level.endgame) return "endgame";
  if (level.gehennom) return "gehennom";
  if (level.sokoban) return "sokoban";
  if (level.mines) return "mines";
  if (level.quest) return "quest";
  return "dungeon";
}

const PARTICLE_COUNT = 260;
const SPREAD_TILES = 9;

export class PlaceAtmosphere {
  constructor(private readonly dependencies: PlaceAtmosphereDependencies) {}

  private readonly tint = new THREE.Vector3(1, 1, 1);
  private readonly lift = new THREE.Vector3(0, 0, 0);
  private saturation = 1;
  private points: THREE.Points | null = null;
  private velocities: Float32Array | null = null;
  private kind: ParticleKind = "none";
  private targetPlace = "dungeon";

  update(deltaSeconds: number, timeMs: number): void {
    const enabled = this.dependencies.engineState.clientOptions.hudPlaceAtmosphere;
    const place = enabled ? resolvePlace(this.dependencies.playerKnowledge.level) : "off";
    const look = enabled ? looks[place] ?? neutral : { ...neutral, particles: "none" as const, density: 0 };
    this.targetPlace = place;
    this.blendGrade(look, deltaSeconds);
    const showParticles = enabled && !this.dependencies.terminalRendering.isTerminalDisplayMode();
    this.updateParticles(showParticles ? look : { ...look, particles: "none" }, deltaSeconds, timeMs);
  }

  private blendGrade(look: PlaceLook, deltaSeconds: number): void {
    const k = 1 - Math.exp(-deltaSeconds * 1.6);
    this.tint.x += (look.tint[0] - this.tint.x) * k;
    this.tint.y += (look.tint[1] - this.tint.y) * k;
    this.tint.z += (look.tint[2] - this.tint.z) * k;
    this.lift.x += (look.lift[0] - this.lift.x) * k;
    this.lift.y += (look.lift[1] - this.lift.y) * k;
    this.lift.z += (look.lift[2] - this.lift.z) * k;
    this.saturation += (look.saturation - this.saturation) * k;
    const pass = this.dependencies.renderPipeline.toneAdjustPass;
    if (!pass) return;
    const uniforms = pass.uniforms as Record<string, { value: unknown }>;
    if (!uniforms["gradeTint"]) return;
    (uniforms["gradeTint"].value as THREE.Vector3).copy(this.tint);
    (uniforms["gradeLift"].value as THREE.Vector3).copy(this.lift);
    uniforms["gradeSaturation"].value = this.saturation;
  }

  private updateParticles(look: PlaceLook, deltaSeconds: number, timeMs: number): void {
    if (look.particles !== this.kind) {
      this.disposeParticles();
      this.kind = look.particles;
      if (this.kind !== "none") this.createParticles(this.kind, look.density);
    }
    const points = this.points;
    const velocities = this.velocities;
    if (!points || !velocities) return;
    const { x: heroX, y: heroY } = this.dependencies.playerMovement.playerPos;
    const centerX = heroX * TILE_SIZE;
    const centerY = -heroY * TILE_SIZE;
    const half = SPREAD_TILES * TILE_SIZE;
    const positions = points.geometry.getAttribute("position") as THREE.BufferAttribute;
    const array = positions.array as Float32Array;
    const top = WALL_HEIGHT * 1.6;
    const sway = Math.sin(timeMs * 0.0007);
    for (let i = 0; i < array.length; i += 3) {
      array[i] += (velocities[i] + sway * velocities[i + 1] * 0.3) * deltaSeconds;
      array[i + 1] += velocities[i + 1] * deltaSeconds;
      array[i + 2] += velocities[i + 2] * deltaSeconds;
      // Wrap around the hero so the drift always surrounds them.
      if (array[i] < centerX - half) array[i] += half * 2;
      else if (array[i] > centerX + half) array[i] -= half * 2;
      if (array[i + 1] < centerY - half) array[i + 1] += half * 2;
      else if (array[i + 1] > centerY + half) array[i + 1] -= half * 2;
      if (array[i + 2] > top) array[i + 2] = 0.02;
      else if (array[i + 2] < 0.01) array[i + 2] = top;
    }
    positions.needsUpdate = true;
    const material = points.material as THREE.PointsMaterial;
    if (this.kind === "embers") material.opacity = 0.75 + 0.2 * Math.sin(timeMs * 0.006);
  }

  private createParticles(kind: ParticleKind, density: number): void {
    const count = Math.max(24, Math.round(PARTICLE_COUNT * density));
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const { x: heroX, y: heroY } = this.dependencies.playerMovement.playerPos;
    const half = SPREAD_TILES * TILE_SIZE;
    for (let i = 0; i < count; i++) {
      positions[i * 3] = heroX * TILE_SIZE + (Math.random() * 2 - 1) * half;
      positions[i * 3 + 1] = -heroY * TILE_SIZE + (Math.random() * 2 - 1) * half;
      positions[i * 3 + 2] = Math.random() * WALL_HEIGHT * 1.6;
      const [vx, vy, vz] = particleVelocity(kind);
      velocities[i * 3] = vx;
      velocities[i * 3 + 1] = vy;
      velocities[i * 3 + 2] = vz;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const style = particleStyle(kind);
    const material = new THREE.PointsMaterial({
      color: style.color,
      size: style.size,
      sizeAttenuation: true,
      transparent: true,
      opacity: style.opacity,
      depthWrite: false,
      blending: style.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      map: getSoftDotTexture(),
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 50;
    points.name = "nh3d-place-atmosphere";
    this.dependencies.renderPipeline.scene.add(points);
    this.points = points;
    this.velocities = velocities;
  }

  private disposeParticles(): void {
    if (!this.points) return;
    this.dependencies.renderPipeline.scene.remove(this.points);
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    this.points = null;
    this.velocities = null;
  }

  /** Scene clear: particles are rebuilt on the next frame. */
  clear(): void {
    this.disposeParticles();
    this.kind = "none";
  }

  dispose(): void {
    this.clear();
    softDotTexture?.dispose();
    softDotTexture = null;
  }

  /** For diagnostics. */
  get place(): string {
    return this.targetPlace;
  }
}

function particleVelocity(kind: ParticleKind): [number, number, number] {
  const r = () => Math.random() * 2 - 1;
  switch (kind) {
    case "embers":
      return [r() * 0.12, r() * 0.12, 0.25 + Math.random() * 0.45];
    case "drips":
      return [0, 0, -(1.6 + Math.random() * 1.4)];
    case "motes":
      return [r() * 0.08, r() * 0.08, r() * 0.06];
    case "dust":
    default:
      return [r() * 0.06, r() * 0.06, -0.02 + r() * 0.03];
  }
}

function particleStyle(kind: ParticleKind): { color: number; size: number; opacity: number; additive: boolean } {
  switch (kind) {
    case "embers":
      return { color: 0xff8a3a, size: 0.09, opacity: 0.85, additive: true };
    case "drips":
      return { color: 0x9fd4ff, size: 0.05, opacity: 0.6, additive: false };
    case "motes":
      return { color: 0xcfe6ff, size: 0.06, opacity: 0.55, additive: true };
    case "dust":
    default:
      return { color: 0xe8d8b8, size: 0.045, opacity: 0.4, additive: false };
  }
}

let softDotTexture: THREE.CanvasTexture | null = null;

function getSoftDotTexture(): THREE.CanvasTexture | null {
  if (softDotTexture) return softDotTexture;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.4, "rgba(255,255,255,0.6)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 32, 32);
  softDotTexture = new THREE.CanvasTexture(canvas);
  return softDotTexture;
}
