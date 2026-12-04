import * as THREE from "three";
import { TILE_SIZE } from "../../constants";
import { currentLevelNotes, type AtlasNote } from "../../../plus/hud/level-atlas";
import { glancedMonsters } from "../../../plus/monster-glance/store";
import type { KnowledgeMonster } from "../../../runtime/knowledge";
import type { GlancedMonster } from "../../../runtime/monster-glance";
import type { Camera } from "../camera/camera";
import type { MovementInput } from "../input/movement-input";
import type { EngineState } from "../runtime/engine-state";
import { NH3D_LUCIDE_HEART_PATH, NH3D_PET_HEART_COLOR } from "../shared/constants";
import type { TravelStop } from "../ui/travel-stop";
import type { PlayerKnowledge } from "../world/player-knowledge";
import type { PlayerMovement } from "../world/player-movement";
import type { EntityGrounding } from "./entity-grounding";
import type { RenderPipeline } from "./render-pipeline";
import type { TerminalRendering } from "./terminal-rendering";

/**
 * Polypiled: every marker over a monster, in one layer (UI/UX phase 2,
 * docs/uiux-phase2-plan.md 3-2):
 * - a pet's heart, over every monster the map draws as a pet, seen or
 *   sensed (Options: hilite_pet);
 * - what one can tell by looking at a monster the hero sees (the monster
 *   glance): running away, peaceful, faster than the hero (Options:
 *   monster moods);
 * - the "!" where a click-travel stopped (travel-stop.ts);
 * - the notes pinned on the level's squares (tile menu "Pin a note").
 *
 * Each frame the markers are hung over the head of the sprite that shows
 * the monster now (EntityGrounding.spriteTop: its move animation, floating
 * and bobbing, the camera's tilt), drawn above billboards, walls and damage
 * numbers at a size that stays the same on screen. Several markers stand
 * in a row along the screen's horizontal, the "!" one row above them, pins
 * above that. A pin with nobody on its square points at the floor.
 */
export interface WorldMarkersDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene" | "renderer">;
  readonly camera: Pick<Camera, "getActiveCamera">;
  readonly engineState: Pick<EngineState, "clientOptions">;
  readonly terminalRendering: Pick<TerminalRendering, "isTerminalDisplayMode" | "terminalRenderOptionStates">;
  readonly entityGrounding: Pick<EntityGrounding, "spriteAt" | "spriteTop" | "spriteAxes">;
  readonly playerKnowledge: Pick<PlayerKnowledge, "monsters">;
  readonly travelStop: Pick<TravelStop, "stopMarker">;
  readonly movementInput: Pick<MovementInput, "isFpsMode">;
  readonly playerMovement: Pick<PlayerMovement, "playerPos" | "hasSeenPlayerPosition">;
}

export type MarkerIcon = "heart" | "flee" | "peaceful" | "fast";

/** Draw order: over billboards (910-916), damage numbers (940), effects (975) and the held weapon (980); under the position cursor (1000). */
export const WORLD_MARKER_RENDER_ORDER = 990;

/** Marker height on screen, CSS pixels, before clamping to the screen. */
const ICON_SHARE_OF_SCREEN = 0.032;
const MIN_ICON_PX = 18;
const MAX_ICON_PX = 30;
/** Space between the top of a head and the first row. */
const HEAD_GAP_PX = 3;
const ROW_SPACING = 1.08;
const FLOOR_Z = 0.03;
/** Closer to the eye than this (world units), a marker is not drawn. */
const NEAREST_DEPTH = 0.05;

/**
 * Whether a monster on the map wears the pet's heart: drawn as a pet, seen
 * or sensed. Not the steed being ridden: its square shows the hero on top,
 * and a heart there would sit over the hero's head.
 */
export function wearsPetHeart(monster: KnowledgeMonster): boolean {
  return monster.pet && !monster.hero;
}

/** What one can tell by looking at a monster the hero sees (a pet needs no peaceful or fast). */
export function moodIconsOf(monster: GlancedMonster): MarkerIcon[] {
  const icons: MarkerIcon[] = [];
  if (monster.flee) icons.push("flee");
  if (monster.peaceful && !monster.tame) icons.push("peaceful");
  if (monster.fast && !monster.tame) icons.push("fast");
  return icons;
}

export interface MarkerStack {
  readonly icons: readonly MarkerIcon[];
  readonly bang: boolean;
  /** Width over height of each pin's picture, bottom pin first. */
  readonly pins: readonly number[];
}

export interface PlacedMarker {
  readonly slot: string;
  /** Centre's offset along the screen's right, pixels. */
  readonly rightPx: number;
  /** Offset up the screen from the anchor: the centre, or the bottom for pins. */
  readonly upPx: number;
  readonly widthPx: number;
  readonly heightPx: number;
  /** Anchored at its bottom middle (a pin's point), else at its centre. */
  readonly bottom: boolean;
}

/**
 * Lays one square's markers out in screen pixels from its anchor: the
 * icons in a row centred over it, the "!" one row above, the pins above
 * that. Over a head the column starts a little higher; on the floor a pin's
 * point touches the anchor.
 */
export function layoutMarkerStack(stack: MarkerStack, iconPx: number, overHead: boolean, bangBobPx = 0): PlacedMarker[] {
  const placed: PlacedMarker[] = [];
  let up = overHead ? HEAD_GAP_PX : 0;
  if (stack.icons.length > 0) {
    const step = iconPx * ROW_SPACING;
    stack.icons.forEach((icon, index) => {
      placed.push({
        slot: icon,
        rightPx: (index - (stack.icons.length - 1) / 2) * step,
        upPx: up + iconPx / 2,
        widthPx: iconPx,
        heightPx: iconPx,
        bottom: false,
      });
    });
    up += step;
  }
  if (stack.bang) {
    const size = Math.round(iconPx * 1.15);
    placed.push({ slot: "bang", rightPx: 0, upPx: up + size / 2 + bangBobPx, widthPx: size, heightPx: size, bottom: false });
    up += size * ROW_SPACING;
  }
  stack.pins.forEach((aspect, index) => {
    const height = Math.round(iconPx * 1.2);
    placed.push({ slot: `pin${index}`, rightPx: 0, upPx: up, widthPx: height * aspect, heightPx: height, bottom: true });
    up += height * ROW_SPACING;
  });
  return placed;
}

interface Square {
  readonly x: number;
  readonly y: number;
  icons: readonly MarkerIcon[];
  bang: { readonly color: number; readonly opacity: number } | null;
  readonly notes: AtlasNote[];
}

export class WorldMarkers {
  constructor(private readonly dependencies: WorldMarkersDependencies) {}

  private group: THREE.Group | null = null;
  /** Live sprites by "x,y:slot"; the ones not placed this frame go. */
  private readonly sprites = new Map<string, THREE.Sprite>();
  private readonly iconMaterials = new Map<MarkerIcon, THREE.SpriteMaterial | null>();
  private readonly bangMaterials = new Map<number, THREE.SpriteMaterial | null>();
  private readonly pinMaterials = new Map<string, { material: THREE.SpriteMaterial; aspect: number } | null>();
  private pinNotes: readonly AtlasNote[] | null = null;

  private readonly cameraPosition = new THREE.Vector3();
  private readonly cameraForward = new THREE.Vector3();
  private readonly anchor = new THREE.Vector3();
  /** Screen right and up at the square being laid out. */
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly column = new THREE.Vector3();

  /** Call after EntityGrounding.update() and anything else that moves sprites this frame. */
  update(timeMs: number): void {
    const squares = this.collectSquares();
    this.syncPinMaterials();
    const used = new Set<string>();
    if (squares.size > 0) {
      const group = this.ensureGroup();
      const camera = this.dependencies.camera.getActiveCamera();
      camera.updateMatrixWorld();
      this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);
      this.cameraForward.setFromMatrixColumn(camera.matrixWorld, 2).normalize().negate();
      group.updateWorldMatrix(true, false);
      const parentScaleX = this.column.setFromMatrixColumn(group.matrixWorld, 0).length() || 1;
      const parentScaleY = this.column.setFromMatrixColumn(group.matrixWorld, 1).length() || 1;
      const screenHeight = this.screenHeight();
      const iconPx = Math.round(THREE.MathUtils.clamp(screenHeight * ICON_SHARE_OF_SCREEN, MIN_ICON_PX, MAX_ICON_PX));
      const bangBobPx = 3 * Math.abs(Math.sin(timeMs * 0.01));
      for (const square of squares.values()) {
        const overHead = this.findAnchor(square);
        if (overHead === null) continue;
        const worldPerPixel = this.worldPerPixel(camera, screenHeight);
        if (worldPerPixel === null) continue;
        // The way the sprites there face (in VR, towards the eye and upright).
        this.dependencies.entityGrounding.spriteAxes(this.anchor, this.right, this.up);
        const pins = square.notes.map((note) => this.pinMaterials.get(note.text)?.aspect ?? 0).filter((aspect) => aspect > 0);
        // Icons and the "!" belong over a head; on the floor only a note's pin is drawn.
        const placed = layoutMarkerStack(
          { icons: overHead ? square.icons : [], bang: overHead && square.bang !== null, pins },
          iconPx,
          overHead,
          bangBobPx,
        );
        const pinTexts = square.notes.filter((note) => (this.pinMaterials.get(note.text)?.aspect ?? 0) > 0).map((note) => note.text);
        for (const marker of placed) {
          const material = this.materialFor(marker.slot, square, pinTexts);
          if (!material) continue;
          const key = `${square.x},${square.y}:${marker.slot}`;
          const sprite = this.ensureSprite(key, group);
          sprite.material = material;
          sprite.center.set(0.5, marker.bottom ? 0 : 0.5);
          this.point
            .copy(this.anchor)
            .addScaledVector(this.right, marker.rightPx * worldPerPixel)
            .addScaledVector(this.up, marker.upPx * worldPerPixel);
          group.worldToLocal(sprite.position.copy(this.point));
          sprite.scale.set((marker.widthPx * worldPerPixel) / parentScaleX, (marker.heightPx * worldPerPixel) / parentScaleY, 1);
          sprite.renderOrder = WORLD_MARKER_RENDER_ORDER + (marker.slot === "bang" ? 1 : marker.bottom ? 2 : 0);
          sprite.visible = true;
          used.add(key);
        }
      }
    }
    for (const [key, sprite] of this.sprites) {
      if (used.has(key)) continue;
      sprite.removeFromParent();
      this.sprites.delete(key);
    }
  }

  /** What each square shows this frame, by "x,y". */
  private collectSquares(): Map<string, Square> {
    const squares = new Map<string, Square>();
    const square = (x: number, y: number): Square => {
      const key = `${x},${y}`;
      let entry = squares.get(key);
      if (!entry) {
        entry = { x, y, icons: [], bang: null, notes: [] };
        squares.set(key, entry);
      }
      return entry;
    };
    if (!this.dependencies.terminalRendering.isTerminalDisplayMode()) {
      // Polypiled: the client's own option, on by default; not the game's hilite_pet,
      // which is off unless set and only meant for the terminal's highlight.
      if (this.dependencies.engineState.clientOptions.hudPetHearts) {
        for (const monster of this.dependencies.playerKnowledge.monsters) {
          if (wearsPetHeart(monster)) square(monster.x, monster.y).icons = ["heart"];
        }
      }
      if (this.dependencies.engineState.clientOptions.hudMonsterMoods) {
        const hero = this.dependencies.playerMovement;
        for (const monster of glancedMonsters()) {
          // The steed being ridden: its square shows the hero on top.
          if (hero.hasSeenPlayerPosition && monster.x === hero.playerPos.x && monster.y === hero.playerPos.y) continue;
          const moods = moodIconsOf(monster);
          if (moods.length === 0) continue;
          const entry = square(monster.x, monster.y);
          entry.icons = [...entry.icons, ...moods];
        }
      }
      const stop = this.dependencies.travelStop.stopMarker();
      if (stop) square(stop.x, stop.y).bang = { color: stop.color, opacity: stop.opacity };
    }
    for (const note of currentLevelNotes()) square(note.x, note.y).notes.push(note);
    // In first person the hero's own square is where the eye is.
    if (this.dependencies.movementInput.isFpsMode() && this.dependencies.playerMovement.hasSeenPlayerPosition) {
      const { x, y } = this.dependencies.playerMovement.playerPos;
      squares.delete(`${x},${y}`);
    }
    return squares;
  }

  /**
   * Sets this.anchor to where the square's markers hang from: the top of
   * the head of whoever stands there, else (a note) the floor. Returns
   * whether it is over a head, or null when it is not to be drawn: icons
   * and the "!" with nobody drawn there yet (the core's word that a monster
   * moved comes a frame or so before its move animation starts) wait for
   * the sprite rather than jump ahead of it.
   */
  private findAnchor(square: Square): boolean | null {
    const grounding = this.dependencies.entityGrounding;
    const sprite = this.dependencies.terminalRendering.isTerminalDisplayMode() ? null : grounding.spriteAt(square.x, square.y);
    let overHead = false;
    if (sprite && sprite.userData.entityType !== "loot" && grounding.spriteTop(sprite, this.anchor)) {
      overHead = true;
    } else if (square.notes.length === 0) {
      return null;
    } else {
      this.anchor.set(square.x * TILE_SIZE, -square.y * TILE_SIZE, FLOOR_Z);
      this.group?.parent?.localToWorld(this.anchor);
    }
    const depth = this.point.copy(this.anchor).sub(this.cameraPosition).dot(this.cameraForward);
    return depth > NEAREST_DEPTH || !this.isPerspective() ? overHead : null;
  }

  private isPerspective(): boolean {
    return (this.dependencies.camera.getActiveCamera() as THREE.PerspectiveCamera).isPerspectiveCamera === true;
  }

  /** World length of one screen pixel at this.anchor's depth. */
  private worldPerPixel(camera: THREE.Camera, screenHeight: number): number | null {
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const perspective = camera as THREE.PerspectiveCamera;
      const depth = this.point.copy(this.anchor).sub(this.cameraPosition).dot(this.cameraForward);
      if (!(depth > NEAREST_DEPTH)) return null;
      const viewHeight = 2 * depth * Math.tan(THREE.MathUtils.degToRad(perspective.fov) / 2) / (perspective.zoom || 1);
      return viewHeight / screenHeight;
    }
    if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
      const ortho = camera as THREE.OrthographicCamera;
      return (ortho.top - ortho.bottom) / (ortho.zoom || 1) / screenHeight;
    }
    return null;
  }

  private screenHeight(): number {
    const canvas = this.dependencies.renderPipeline.renderer?.domElement;
    const height = canvas?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 0);
    return height > 0 ? height : 720;
  }

  private ensureGroup(): THREE.Group {
    const scene = this.dependencies.renderPipeline.scene;
    if (this.group && this.group.parent === scene) return this.group;
    this.group ??= new THREE.Group();
    this.group.name = "nh3d-world-markers";
    scene.add(this.group);
    return this.group;
  }

  private ensureSprite(key: string, group: THREE.Group): THREE.Sprite {
    let sprite = this.sprites.get(key);
    if (!sprite) {
      sprite = new THREE.Sprite();
      sprite.userData.nh3dIgnoreWorldRay = true;
      this.sprites.set(key, sprite);
    }
    if (sprite.parent !== group) group.add(sprite);
    return sprite;
  }

  private materialFor(slot: string, square: Square, pinTexts: readonly string[]): THREE.SpriteMaterial | null {
    if (slot === "bang") {
      if (!square.bang) return null;
      const material = this.bangMaterial(square.bang.color);
      if (material) material.opacity = square.bang.opacity;
      return material;
    }
    if (slot.startsWith("pin")) {
      const text = pinTexts[Number(slot.slice(3))];
      return text === undefined ? null : this.pinMaterials.get(text)?.material ?? null;
    }
    return this.iconMaterial(slot as MarkerIcon);
  }

  private iconMaterial(icon: MarkerIcon): THREE.SpriteMaterial | null {
    if (!this.iconMaterials.has(icon)) this.iconMaterials.set(icon, spriteMaterial(iconTexture(icon)));
    return this.iconMaterials.get(icon) ?? null;
  }

  private bangMaterial(color: number): THREE.SpriteMaterial | null {
    if (!this.bangMaterials.has(color)) this.bangMaterials.set(color, spriteMaterial(exclamationTexture(color)));
    return this.bangMaterials.get(color) ?? null;
  }

  /** Pictures for the notes on this level; the ones no longer pinned are let go. */
  private syncPinMaterials(): void {
    const notes = currentLevelNotes();
    if (notes === this.pinNotes) return;
    this.pinNotes = notes;
    const texts = new Set(notes.map((note) => note.text));
    for (const [text, entry] of this.pinMaterials) {
      if (texts.has(text)) continue;
      disposeMaterial(entry?.material ?? null);
      this.pinMaterials.delete(text);
    }
    for (const text of texts) {
      if (this.pinMaterials.has(text)) continue;
      const picture = pinTexture(text);
      const material = spriteMaterial(picture?.texture ?? null);
      this.pinMaterials.set(text, material && picture ? { material, aspect: picture.aspect } : null);
    }
  }

  /** Devtools (__nh3dWorldMarkers.state()): each marker drawn, with where it is on screen (CSS pixels). */
  debugState(): Array<{ key: string; x: number; y: number; height: number; renderOrder: number }> {
    const camera = this.dependencies.camera.getActiveCamera();
    const canvas = this.dependencies.renderPipeline.renderer?.domElement;
    const width = canvas?.clientWidth || 1;
    const height = canvas?.clientHeight || 1;
    const project = (point: THREE.Vector3) => {
      point.project(camera);
      return { x: Math.round(((point.x + 1) / 2) * width), y: Math.round(((1 - point.y) / 2) * height) };
    };
    return [...this.sprites].map(([key, sprite]) => {
      sprite.updateWorldMatrix(true, false);
      const centre = project(sprite.getWorldPosition(new THREE.Vector3()));
      const top = project(
        sprite.getWorldPosition(new THREE.Vector3()).addScaledVector(this.up, sprite.scale.y * (1 - sprite.center.y)),
      );
      const bottom = project(sprite.getWorldPosition(new THREE.Vector3()).addScaledVector(this.up, -sprite.scale.y * sprite.center.y));
      return { key, x: centre.x, y: centre.y, height: bottom.y - top.y, renderOrder: sprite.renderOrder };
    });
  }

  /** Scene clear: nothing stays over squares of the old scene. */
  clear(): void {
    for (const sprite of this.sprites.values()) sprite.removeFromParent();
    this.sprites.clear();
  }

  dispose(): void {
    this.clear();
    this.group?.removeFromParent();
    this.group = null;
    for (const material of this.iconMaterials.values()) disposeMaterial(material);
    for (const material of this.bangMaterials.values()) disposeMaterial(material);
    for (const entry of this.pinMaterials.values()) disposeMaterial(entry?.material ?? null);
    this.iconMaterials.clear();
    this.bangMaterials.clear();
    this.pinMaterials.clear();
    this.pinNotes = null;
  }
}

function spriteMaterial(texture: THREE.Texture | null): THREE.SpriteMaterial | null {
  if (!texture) return null;
  return new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
}

function disposeMaterial(material: THREE.SpriteMaterial | null): void {
  if (!material) return;
  material.map?.dispose();
  material.dispose();
}

const iconStyle: Record<Exclude<MarkerIcon, "heart">, { glyph: string; color: string }> = {
  flee: { glyph: "💨", color: "#9fd8ff" },
  peaceful: { glyph: "☮", color: "#8ee08e" },
  fast: { glyph: "≫", color: "#ffb36b" },
};

function iconCanvas(): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  return context ? { canvas, context } : null;
}

function finishTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function iconTexture(icon: MarkerIcon): THREE.CanvasTexture | null {
  const drawing = iconCanvas();
  if (!drawing) return null;
  const { canvas, context } = drawing;
  const color = icon === "heart" ? NH3D_PET_HEART_COLOR : iconStyle[icon].color;
  context.fillStyle = "rgba(0,0,0,0.6)";
  context.beginPath();
  context.arc(32, 32, 28, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = color;
  context.lineWidth = 4;
  context.stroke();
  if (icon === "heart") {
    if (typeof Path2D === "undefined") return null;
    // Lucide's heart, the one the pet highlight always used.
    const size = 34;
    context.save();
    context.translate(32 - size / 2, 33 - size / 2);
    context.scale(size / 24, size / 24);
    context.lineJoin = "round";
    context.fillStyle = NH3D_PET_HEART_COLOR;
    context.strokeStyle = "rgba(0,0,0,0.9)";
    context.lineWidth = 1.6;
    const heart = new Path2D(NH3D_LUCIDE_HEART_PATH);
    context.stroke(heart);
    context.fill(heart);
    context.restore();
  } else {
    context.fillStyle = color;
    context.font = icon === "flee" ? "34px sans-serif" : "bold 38px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(iconStyle[icon].glyph, 32, 35);
  }
  return finishTexture(canvas);
}

function exclamationTexture(color: number): THREE.CanvasTexture | null {
  const drawing = iconCanvas();
  if (!drawing) return null;
  const { canvas, context } = drawing;
  const css = `#${color.toString(16).padStart(6, "0")}`;
  context.fillStyle = "rgba(0,0,0,0.6)";
  context.beginPath();
  context.arc(32, 32, 28, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = css;
  context.lineWidth = 4;
  context.stroke();
  context.fillStyle = css;
  context.font = "bold 44px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("!", 32, 34);
  return finishTexture(canvas);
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
  // The pin's point, down to the square (or the head).
  context.fillStyle = "#ffd25a";
  context.beginPath();
  context.moveTo(width / 2 - 8, 48);
  context.lineTo(width / 2 + 8, 48);
  context.lineTo(width / 2, 63);
  context.fill();
  context.fillText("📌", 8, 37);
  context.fillStyle = "#fff4d0";
  context.fillText(label, 46, 36);
  return { texture: finishTexture(canvas), aspect: width / 64 };
}
