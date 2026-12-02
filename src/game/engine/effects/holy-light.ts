import * as THREE from "three";
import { TILE_SIZE, WALL_HEIGHT } from "../../constants";
import { onHudMessage } from "../../../plus/hud/hud-bus";
import type { EngineState } from "../runtime/engine-state";
import type { PlayerMovement } from "../world/player-movement";
import type { RenderPipeline } from "../rendering/render-pipeline";
import type { TerminalRendering } from "../rendering/terminal-rendering";

/**
 * Polypiled: light for the moments at an altar and in prayer (3-c), and a
 * puff of dust where something is dropped (3-f). Everything is driven by
 * the game's own messages, so it shows only what the hero sees happen:
 * the black or amber flash of an object on an altar, the shimmering light
 * of an answered prayer, a consumed sacrifice, a god's anger.
 */
export interface HolyLightDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene">;
  readonly engineState: Pick<EngineState, "clientOptions">;
  readonly playerMovement: Pick<PlayerMovement, "playerPos">;
  readonly terminalRendering: Pick<TerminalRendering, "isTerminalDisplayMode">;
}

type Effect = "pillar" | "flash" | "dust";

interface Rule {
  readonly pattern: RegExp;
  readonly effect: Effect;
  readonly color: number;
  readonly strength: number;
}

const rules: readonly Rule[] = [
  { pattern: /^there is a black flash as /i, effect: "flash", color: 0x7a3cff, strength: 1 },
  { pattern: /^there is an amber flash as /i, effect: "flash", color: 0xffc24a, strength: 1 },
  { pattern: /^you begin praying to /i, effect: "pillar", color: 0xbfd8ff, strength: 0.45 },
  { pattern: /^you are surrounded by a shimmering light/i, effect: "pillar", color: 0xffe38a, strength: 1.2 },
  { pattern: /^you feel a hopeful feeling|^you feel that .* is (?:well-pleased|ticked off|pleased)/i, effect: "pillar", color: 0xfff0b8, strength: 0.7 },
  { pattern: /^you feel (?:much )?better\.?$/i, effect: "pillar", color: 0xa8ffb0, strength: 0.6 },
  { pattern: /^your sacrifice is consumed in a (?:flash|burst) of (?:light|flame)/i, effect: "pillar", color: 0xffd25a, strength: 1 },
  { pattern: /^you have a (?:hopeful|feeling of reconciliation)|^you glimpse a four-leaf clover/i, effect: "flash", color: 0x8cffb0, strength: 0.7 },
  { pattern: /^an object appears at your feet|^you feel a feeling of hopefulness/i, effect: "pillar", color: 0xffe38a, strength: 1 },
  { pattern: /^you feel that .* is displeased|^you feel guilty|^thou hast angered me/i, effect: "pillar", color: 0xff4a3a, strength: 0.7 },
  { pattern: /^suddenly, a bolt of lightning|^a wide-angle disintegration beam/i, effect: "flash", color: 0xffffff, strength: 1.6 },
  { pattern: /^you drop |^you put .* (?:down|on the floor)|^dropped /i, effect: "dust", color: 0xd8c8a8, strength: 1 },
];

interface Live {
  readonly object: THREE.Object3D;
  readonly materials: THREE.Material[];
  readonly kind: Effect;
  readonly lifeMs: number;
  readonly strength: number;
  ageMs: number;
}

export class HolyLight {
  private readonly live: Live[] = [];
  private readonly unsubscribe: () => void;
  private readonly cylinder = new THREE.CylinderGeometry(TILE_SIZE * 0.32, TILE_SIZE * 0.42, WALL_HEIGHT * 3, 24, 1, true);
  private readonly ring = new THREE.RingGeometry(TILE_SIZE * 0.1, TILE_SIZE * 0.5, 32);
  private readonly disc = new THREE.CircleGeometry(TILE_SIZE * 0.5, 32);

  constructor(private readonly dependencies: HolyLightDependencies) {
    this.unsubscribe = onHudMessage((text) => this.onMessage(text));
  }

  private onMessage(text: string): void {
    if (!this.dependencies.engineState.clientOptions.hudImpactEffects) return;
    if (this.dependencies.terminalRendering.isTerminalDisplayMode()) return;
    const trimmed = String(text || "").trim();
    const rule = rules.find((entry) => entry.pattern.test(trimmed));
    if (!rule) return;
    const { x, y } = this.dependencies.playerMovement.playerPos;
    this.spawn(rule.effect, x, y, rule.color, rule.strength);
  }

  spawn(kind: Effect, x: number, y: number, color: number, strength: number): void {
    const group = new THREE.Group();
    group.position.set(x * TILE_SIZE, -y * TILE_SIZE, 0);
    const materials: THREE.Material[] = [];
    const additive = (opacity: number) => {
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      materials.push(material);
      return material;
    };
    if (kind === "pillar") {
      const pillar = new THREE.Mesh(this.cylinder, additive(0));
      pillar.rotation.x = Math.PI / 2;
      pillar.position.z = WALL_HEIGHT * 1.5;
      pillar.renderOrder = 66;
      group.add(pillar);
      const pool = new THREE.Mesh(this.disc, additive(0));
      pool.position.z = 0.03;
      pool.renderOrder = 66;
      group.add(pool);
    } else if (kind === "flash") {
      const pool = new THREE.Mesh(this.disc, additive(0));
      pool.position.z = 0.03;
      pool.renderOrder = 66;
      group.add(pool);
      const ring = new THREE.Mesh(this.ring, additive(0));
      ring.position.z = 0.04;
      ring.renderOrder = 66;
      group.add(ring);
    } else {
      const ring = new THREE.Mesh(
        this.ring,
        (() => {
          const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
          materials.push(material);
          return material;
        })(),
      );
      ring.position.z = 0.03;
      ring.renderOrder = 66;
      group.add(ring);
    }
    this.dependencies.renderPipeline.scene.add(group);
    const lifeMs = kind === "pillar" ? 1900 : kind === "flash" ? 750 : 420;
    this.live.push({ object: group, materials, kind, lifeMs, strength, ageMs: 0 });
  }

  update(deltaSeconds: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const effect = this.live[i];
      effect.ageMs += deltaSeconds * 1000;
      const t = Math.min(1, effect.ageMs / effect.lifeMs);
      if (t >= 1) {
        this.remove(i);
        continue;
      }
      const s = effect.strength;
      if (effect.kind === "pillar") {
        // Rises in quickly, holds, fades.
        const envelope = t < 0.15 ? t / 0.15 : t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
        const [pillar, pool] = effect.object.children as THREE.Mesh[];
        (pillar.material as THREE.MeshBasicMaterial).opacity = 0.32 * s * envelope;
        pillar.scale.set(1 + 0.25 * t, 1 + 0.25 * t, Math.min(1, t / 0.15));
        pillar.rotation.y = t * 2;
        (pool.material as THREE.MeshBasicMaterial).opacity = 0.5 * s * envelope;
        pool.scale.setScalar(0.8 + 0.6 * t);
      } else if (effect.kind === "flash") {
        const envelope = t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9;
        const [pool, ring] = effect.object.children as THREE.Mesh[];
        (pool.material as THREE.MeshBasicMaterial).opacity = 0.7 * s * envelope;
        pool.scale.setScalar(0.6 + 0.8 * t);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.8 * s * envelope;
        ring.scale.setScalar(0.5 + 2.2 * t);
      } else {
        const [ring] = effect.object.children as THREE.Mesh[];
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - t);
        ring.scale.setScalar(0.3 + 1.1 * Math.sqrt(t));
      }
    }
  }

  private remove(index: number): void {
    const [effect] = this.live.splice(index, 1);
    this.dependencies.renderPipeline.scene.remove(effect.object);
    for (const material of effect.materials) material.dispose();
  }

  dispose(): void {
    this.unsubscribe();
    while (this.live.length > 0) this.remove(this.live.length - 1);
    this.cylinder.dispose();
    this.ring.dispose();
    this.disc.dispose();
  }
}
