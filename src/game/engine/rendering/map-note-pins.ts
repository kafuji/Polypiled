import * as THREE from "three";
import { TILE_SIZE } from "../../constants";
import { currentLevelNotes, type AtlasNote } from "../../../plus/hud/level-atlas";
import type { RenderPipeline } from "./render-pipeline";

/**
 * Polypiled: the notes the player pinned on this level's squares (tile
 * menu "Pin a note"), drawn as small pins with their text over the map.
 */
export interface MapNotePinsDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene">;
}

const PIN_Z = TILE_SIZE * 0.9;

export class MapNotePins {
  constructor(private readonly dependencies: MapNotePinsDependencies) {}

  private group: THREE.Group | null = null;
  private shown: readonly AtlasNote[] | null = null;
  private readonly disposables: Array<{ dispose(): void }> = [];

  update(timeMs: number): void {
    const notes = currentLevelNotes();
    if (notes !== this.shown) {
      this.shown = notes;
      this.rebuild(notes);
    }
    if (this.group) {
      const bob = 0.02 * Math.sin(timeMs * 0.003);
      for (const child of this.group.children) child.position.z = PIN_Z + bob;
    }
  }

  private rebuild(notes: readonly AtlasNote[]): void {
    this.clear();
    if (notes.length === 0) return;
    const group = new THREE.Group();
    group.name = "nh3d-map-note-pins";
    for (const note of notes) {
      const texture = pinTexture(note.text);
      if (!texture) continue;
      const material = new THREE.SpriteMaterial({ map: texture.texture, transparent: true, depthWrite: false, depthTest: false });
      this.disposables.push(texture.texture, material);
      const sprite = new THREE.Sprite(material);
      const height = TILE_SIZE * 0.42;
      sprite.scale.set(height * texture.aspect, height, 1);
      sprite.center.set(0.5, 0);
      sprite.position.set(note.x * TILE_SIZE, -note.y * TILE_SIZE, PIN_Z);
      sprite.renderOrder = 65;
      group.add(sprite);
    }
    this.dependencies.renderPipeline.scene.add(group);
    this.group = group;
  }

  private clear(): void {
    if (this.group) this.dependencies.renderPipeline.scene.remove(this.group);
    this.group = null;
    for (const item of this.disposables.splice(0)) item.dispose();
  }

  dispose(): void {
    this.clear();
    this.shown = null;
  }
}

function pinTexture(text: string): { texture: THREE.CanvasTexture; aspect: number } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  const label = text.length > 24 ? `${text.slice(0, 23)}…` : text;
  const font = "bold 30px sans-serif";
  context.font = font;
  const width = Math.ceil(context.measureText(label).width) + 64;
  canvas.width = width;
  canvas.height = 64;
  context.font = font;
  context.fillStyle = "rgba(30, 24, 8, 0.82)";
  context.strokeStyle = "#ffd25a";
  context.lineWidth = 3;
  context.beginPath();
  context.roundRect(2, 2, width - 4, 46, 10);
  context.fill();
  context.stroke();
  // The pin's point, down to the square.
  context.fillStyle = "#ffd25a";
  context.beginPath();
  context.moveTo(width / 2 - 8, 48);
  context.lineTo(width / 2 + 8, 48);
  context.lineTo(width / 2, 63);
  context.fill();
  context.fillText("📌", 8, 37);
  context.fillStyle = "#fff4d0";
  context.fillText(label, 46, 36);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: width / 64 };
}
