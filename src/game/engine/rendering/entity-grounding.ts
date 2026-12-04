import * as THREE from "three";
import { getGlyphCatalogEntry } from "../../glyphs/registry";
import type { Camera } from "../camera/camera";
import type { WaterSplash } from "../effects/water-splash";
import type { MovementInput } from "../input/movement-input";
import type { EngineState } from "../runtime/engine-state";
import type { PlayerMovement } from "../world/player-movement";
import type { EntityMovement } from "../world/entity-movement";
import type { RuntimeEntityTracking } from "../world/runtime-entity-tracking";
import { TILE_SIZE } from "../../constants";
import type { EntityBillboards } from "./entity-billboards";
import {
  FEET_PROFILE,
  HOVER_BOB_PERIOD_MS,
  WATER_FALL_HOLD_MS,
  WATER_FALL_SINK_MS,
  WATER_FALL_TOTAL_MS,
  isWaterFallUnder,
  resolveGroundingProfile,
  resolveHeroPose,
  sampleWaterFallDepth,
  type GroundingProfile,
} from "./grounding-profiles";
import type { Lighting } from "./lighting";
import type { RenderPipeline } from "./render-pipeline";
import {
  EMPTY_SPRITE_ALPHA_METRICS,
  measureSpriteAlpha,
  type SpriteAlphaMetrics,
} from "./sprite-alpha-metrics";
import type { TilesetAssets } from "./tileset-assets";

export interface EntityGroundingDependencies {
  readonly camera: Pick<Camera, "getActiveCamera">;
  readonly engineState: Pick<EngineState, "clientOptions">;
  readonly entityBillboards: Pick<
    EntityBillboards,
    | "monsterBillboards"
    | "entityBlobShadows"
    | "ensureEntityBlobShadowTexture"
    | "acquireMonsterBillboardTexture"
    | "acquireGlyphBillboardTexture"
    | "releaseMonsterBillboardTexture"
  >;
  readonly lighting: Pick<Lighting, "patchMaterialForVignette">;
  readonly movementInput: Pick<MovementInput, "isFpsMode">;
  readonly playerMovement: Pick<PlayerMovement, "hasSeenPlayerPosition" | "playerPos">;
  readonly renderPipeline: Pick<RenderPipeline, "scene" | "renderer">;
  readonly entityMovement: Pick<EntityMovement, "finishEntityMoveTransition" | "activeEntityMoveTransitions">;
  readonly runtimeEntityTracking: Pick<RuntimeEntityTracking, "ridingSteedId" | "getTrackedEntityMoveTransitionId">;
  readonly tilesetAssets: Pick<TilesetAssets, "isHiResTilesActive" | "shouldUseVultureTiles">;
  readonly waterSplash: Pick<WaterSplash, "splash" | "drip">;
  /**
   * Polypiled: the right and up a sprite at a world position is drawn
   * along when that is not the camera's (in VR, sprites face the eye and
   * stand upright: scaled-camera-sprites.ts); false otherwise.
   */
  readonly spriteAxesAt?: (position: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3) => boolean;
  /** Status condition bits (BL_MASK_*). */
  readonly readConditionMask: () => number;
  /** Name of the trap under the hero, from the floor report. */
  readonly readTrapHere: () => string | null;
  /**
   * How the hero looks by themself, from the core: shown on top of the
   * steed while riding, since the hero's square shows only the steed.
   */
  readonly readHeroSelfLook: () => HeroSelfLook | null;
}

export interface HeroSelfLook {
  readonly glyph: number;
  readonly tileIndex: number | null;
}

/** A sprite to seat on the ground this frame: standing on its square, or moving between squares. */
interface GroundedSprite {
  readonly sprite: THREE.Sprite;
  readonly isHero: boolean;
  readonly shadow: THREE.Mesh | null;
}

interface AppliedPose {
  readonly baseCenterX: number;
  readonly baseCenterY: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly tint: readonly [number, number, number] | null;
}

/** Legacy blob shadow look (entity-billboards ensureEntityBlobShadow). */
const LEGACY_SHADOW_OPACITY = 0.58;
const SHADOW_PLANE_SIZE = 0.8;
/** How high a rider sits on the steed, in rider heights. */
const RIDER_RISE = 0.18;
/** How far past the steed's centre, away from the viewer, the rider's head may reach (in squares). */
const RIDER_SQUARE_REACH = 0.4;
/** Never pull the rider closer than this share of its distance to the camera. */
const MIN_RIDER_PULL = 0.5;
const STUMBLE_MS = 320;
const EASE_RATE = 7;
/** Where feet stand: this far from the square's centre towards the viewer. */
const FEET_SPOT_TOWARD_VIEWER = 0.25;
/** Largest anchor correction, in world units, before it is not trusted. */
const MAX_ANCHOR_SHIFT = 1.5;

/** Where a sprite meets the floor, worked out for the current camera. */
interface GroundAnchor {
  /** Slide the picture this far along the camera's right and up (world units). */
  readonly shiftRight: number;
  readonly shiftUp: number;
  /** The floor point the anchor lands on (world). */
  readonly groundX: number;
  readonly groundY: number;
  /** Floor displacement per world unit moved along the camera's right / up. */
  readonly floorPerRight: THREE.Vector2;
  readonly floorPerUp: THREE.Vector2;
  /** Picture size in world units. */
  readonly width: number;
  readonly height: number;
  /** The anchor inside the picture (u right, v up). */
  readonly anchorU: number;
  readonly anchorV: number;
}

/**
 * Seats every entity sprite on the ground each frame: floating sprites bob
 * above a shadow on the floor, the hero rises while levitating and sinks into
 * pits, lava and water, a rider sits on its steed, and in high-resolution
 * tile mode each kind of thing casts the shadow its profile asks for.
 *
 * Poses move only the sprite's anchor (center), never its position, so
 * movement transitions and tile updates keep working on the true position.
 */
export class EntityGrounding {
  constructor(private readonly dependencies: EntityGroundingDependencies) {}

  private readonly applied = new Map<THREE.Sprite, AppliedPose>();

  private readonly groundedShadows = new Set<THREE.Mesh>();

  /**
   * Shadows of sprites in a move animation, by transition id. A moving
   * sprite leaves its square's billboard (and that shadow) behind.
   */
  private readonly movingShadows = new Map<string, THREE.Mesh>();

  private readonly metricsCache = new WeakMap<THREE.Texture, SpriteAlphaMetrics>();

  private readonly silhouetteCache = new WeakMap<THREE.Texture, THREE.CanvasTexture>();

  private contactTexture: THREE.CanvasTexture | null = null;

  private heroLift = 0;

  private heroSink = 0;

  private heroWaterFallAtMs: number | null = null;

  private heroDripped = true;

  private stumble: { x: number; y: number; startMs: number } | null = null;

  private lastNowMs: number | null = null;

  /** The rider's picture and its shared-texture key. */
  private riderTexture: { key: string; texture: THREE.Texture } | null = null;

  private rider: THREE.Sprite | null = null;

  private riding = false;

  private readonly cameraRight = new THREE.Vector3();

  /** Masks the hero below the floor line while it is in a pit, lava or water. */
  private readonly waterlinePlane = new THREE.Plane();

  private waterlineMaterial: THREE.SpriteMaterial | null = null;

  private readonly standInPlane = new THREE.Plane();

  private standIn: { sprite: THREE.Sprite; textureKey: string; startMs: number } | null = null;

  private readonly cameraRight3 = new THREE.Vector3();

  private readonly cameraUp3 = new THREE.Vector3();

  private readonly cameraPosition = new THREE.Vector3();

  private readonly scratch = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  private measureCanvas: HTMLCanvasElement | null = null;

  /** The sprite that shows the hero: the rider while mounted, the moving sprite while it moves. */
  heroSprite(): THREE.Sprite | null {
    if (this.riding && this.rider?.visible) return this.rider;
    return this.findHeroSprite();
  }

  /**
   * Polypiled: the sprite that shows whoever stands on (x, y) this frame:
   * the hero's (see heroSprite), a monster's move animation heading there
   * (as its last step), or the billboard on the square (which may be an
   * object's).
   */
  spriteAt(x: number, y: number): THREE.Sprite | null {
    const { playerMovement, entityMovement, entityBillboards } = this.dependencies;
    if (playerMovement.hasSeenPlayerPosition && playerMovement.playerPos.x === x && playerMovement.playerPos.y === y) {
      return this.heroSprite();
    }
    const key = `${x},${y}`;
    for (const transition of entityMovement.activeEntityMoveTransitions.values()) {
      // The core has it on its last square already; the walk may be a step or two behind.
      const waypoints = transition.queuedWaypoints;
      const lastKey = waypoints.length > 0 ? waypoints[waypoints.length - 1].destinationKey : transition.destinationKey;
      if (transition.object instanceof THREE.Sprite && lastKey === key && !this.isHeroTransition(transition.id)) {
        return transition.object;
      }
    }
    return entityBillboards.monsterBillboards.get(key) ?? null;
  }

  /**
   * Polypiled: the top middle of what `sprite` shows this frame, in world
   * space: its true position (a move animation's included), its size, the
   * top of its picture, and the pose this class gave it (floating, bobbing,
   * sinking), seen from the active camera. Read it after update(). False
   * when nothing of it is drawn.
   */
  spriteTop(sprite: THREE.Sprite, out: THREE.Vector3): boolean {
    const parent = sprite.parent;
    if (!sprite.visible) {
      // First person: a stand-up plane drawn in the sprite's place.
      const proxy = sprite.userData.fpsPitchLockedProxyMesh as THREE.Object3D | undefined;
      if (!proxy?.visible || !proxy.parent) return false;
      proxy.getWorldPosition(out);
      out.z += Math.abs(proxy.scale.y) * 0.5;
      return true;
    }
    if (!parent) return false;
    out.copy(sprite.position).applyMatrix4(parent.matrixWorld);
    const right = this.scratchRight;
    const up = this.scratchUp;
    this.spriteAxes(out, right, up);
    const parentScaleX = this.scratchColumn.setFromMatrixColumn(parent.matrixWorld, 0).length() || 1;
    const parentScaleY = this.scratchColumn.setFromMatrixColumn(parent.matrixWorld, 1).length() || 1;
    const width = Math.abs(sprite.scale.x) * parentScaleX;
    const height = Math.abs(sprite.scale.y) * parentScaleY;
    const texture = sprite.material.map;
    const metrics = texture && typeof document !== "undefined" ? this.metricsFor(texture) : EMPTY_SPRITE_ALPHA_METRICS;
    const shows = metrics.maxU > metrics.minU;
    const topV = shows ? 1 - metrics.topV : 1;
    const middleU = shows ? (metrics.minU + metrics.maxU) / 2 : 0.5;
    out
      .addScaledVector(right, (middleU - sprite.center.x) * width)
      .addScaledVector(up, (topV - sprite.center.y) * height);
    return true;
  }

  /**
   * Polypiled: the world directions a sprite at `position` is drawn along,
   * its picture's right and up: the active camera's, or in VR the way the
   * sprite shader turns it.
   */
  spriteAxes(position: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3): void {
    if (this.dependencies.spriteAxesAt?.(position, right, up)) return;
    const camera = this.dependencies.camera.getActiveCamera();
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  }

  private readonly scratchUp = new THREE.Vector3();

  private readonly scratchRight = new THREE.Vector3();

  private readonly scratchColumn = new THREE.Vector3();

  /**
   * The sprite on the map that stands for the hero: the hero's (or, while
   * riding, the steed's) move animation if one is running, else the
   * billboard on the hero's square.
   */
  private findHeroSprite(): THREE.Sprite | null {
    for (const transition of this.dependencies.entityMovement.activeEntityMoveTransitions.values()) {
      if (transition.object instanceof THREE.Sprite && this.isHeroTransition(transition.id)) {
        return transition.object;
      }
    }
    if (!this.dependencies.playerMovement.hasSeenPlayerPosition) return null;
    const { x, y } = this.dependencies.playerMovement.playerPos;
    return this.dependencies.entityBillboards.monsterBillboards.get(`${x},${y}`) ?? null;
  }

  /** The hero's own move animation, or the steed's while riding. */
  private isHeroTransition(transitionId: string): boolean {
    if (transitionId === "player") return true;
    const tracking = this.dependencies.runtimeEntityTracking;
    const steedId = tracking.ridingSteedId;
    return steedId !== null && transitionId === tracking.getTrackedEntityMoveTransitionId(steedId);
  }

  /** Every sprite to seat this frame, each with the shadow that goes with it. */
  private collectGroundedSprites(): GroundedSprite[] {
    const entries: GroundedSprite[] = [];
    const movingIds = new Set<string>();
    let movingHero = false;
    for (const transition of this.dependencies.entityMovement.activeEntityMoveTransitions.values()) {
      const sprite = transition.object;
      if (!(sprite instanceof THREE.Sprite)) continue; // flat glyph planes lie on the floor
      const isHero: boolean = !movingHero && this.isHeroTransition(transition.id);
      movingHero ||= isHero;
      movingIds.add(transition.id);
      entries.push({ sprite, isHero, shadow: this.ensureMovingShadow(transition.id, sprite) });
    }
    this.removeMovingShadows(movingIds);
    const { x, y } = this.dependencies.playerMovement.playerPos;
    const heroKey = this.dependencies.playerMovement.hasSeenPlayerPosition && !movingHero ? `${x},${y}` : null;
    const shadows = this.dependencies.entityBillboards.entityBlobShadows;
    for (const [key, sprite] of this.dependencies.entityBillboards.monsterBillboards) {
      entries.push({ sprite, isHero: key === heroKey, shadow: shadows.get(key) ?? null });
    }
    return entries;
  }

  private ensureMovingShadow(transitionId: string, sprite: THREE.Sprite): THREE.Mesh {
    let shadow = this.movingShadows.get(transitionId);
    if (!shadow) {
      const material = new THREE.MeshBasicMaterial({
        map: this.dependencies.entityBillboards.ensureEntityBlobShadowTexture(),
        transparent: true,
        opacity: LEGACY_SHADOW_OPACITY,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
      });
      this.dependencies.lighting.patchMaterialForVignette(material, { entity: true });
      const size = TILE_SIZE * SHADOW_PLANE_SIZE;
      shadow = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
      shadow.name = `moving-shadow:${transitionId}`;
      shadow.renderOrder = 905;
      shadow.frustumCulled = false;
      this.dependencies.renderPipeline.scene.add(shadow);
      this.movingShadows.set(transitionId, shadow);
    }
    shadow.position.z = typeof sprite.userData.floorZ === "number" ? sprite.userData.floorZ : 0.028;
    return shadow;
  }

  /** Drop the shadows of move animations that have ended (all of them without `keep`). */
  private removeMovingShadows(keep: ReadonlySet<string> = new Set()): void {
    for (const [transitionId, shadow] of this.movingShadows) {
      if (keep.has(transitionId)) continue;
      this.movingShadows.delete(transitionId);
      this.groundedShadows.delete(shadow);
      this.dependencies.renderPipeline.scene.remove(shadow);
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
    }
  }

  /**
   * The hero (monsterId null) or a seen monster fell into water at (x, y).
   * The game has already moved the hero out onto the bank, so a stand-in
   * goes under at (x, y) while the hero waits hidden on the bank.
   */
  noteWaterFall(monsterId: number | null, x: number, y: number, nowMs: number = performance.now()): void {
    if (this.dependencies.engineState.clientOptions.tilesetMode === "terminal") return;
    if (monsterId !== null) {
      this.dependencies.waterSplash.splash(x, y, 0.8);
      return;
    }
    this.heroWaterFallAtMs = nowMs;
    this.heroDripped = false;
    this.dependencies.waterSplash.splash(x, y, 1);
    this.startStandIn(x, y, nowMs);
    // The walk into the water would carry a copy of the hero on to the bank.
    this.dependencies.entityMovement.finishEntityMoveTransition("player", true);
  }

  /** A missed blow carries the hero a little towards (x, y) on screen. */
  noteHeroStumble(screenDirection: { x: number; y: number }, nowMs: number = performance.now()): void {
    this.stumble = { x: screenDirection.x, y: screenDirection.y, startMs: nowMs };
  }

  update(nowMs: number = performance.now()): void {
    const deltaSeconds =
      this.lastNowMs === null ? 1 / 60 : Math.min(0.25, Math.max(0, (nowMs - this.lastNowMs) / 1000));
    this.lastNowMs = nowMs;
    this.restorePoses();
    const options = this.dependencies.engineState.clientOptions;
    if (options.tilesetMode === "terminal" || this.dependencies.movementInput.isFpsMode()) {
      this.restoreAllShadows();
      this.removeMovingShadows();
      this.hideRider();
      return;
    }
    const hiRes = this.dependencies.tilesetAssets.isHiResTilesActive();
    this.updateCameraAxes();
    const { x: px, y: py } = this.dependencies.playerMovement.playerPos;
    const heroPose = resolveHeroPose({
      conditionMask: this.dependencies.readConditionMask(),
      trapHere: this.dependencies.readTrapHere(),
      waterFallAtMs: this.heroWaterFallAtMs,
      nowMs,
    });
    const waterFallElapsed = this.heroWaterFallAtMs === null ? Infinity : nowMs - this.heroWaterFallAtMs;
    if (!this.heroDripped && waterFallElapsed >= WATER_FALL_SINK_MS + WATER_FALL_HOLD_MS) {
      this.heroDripped = true;
      this.dependencies.waterSplash.drip(px, py);
    }
    if (waterFallElapsed >= WATER_FALL_TOTAL_MS) this.heroWaterFallAtMs = null;
    const ease = Math.min(1, deltaSeconds * EASE_RATE);
    if (waterFallElapsed < WATER_FALL_TOTAL_MS) {
      // The hop out of the water follows its own curve.
      this.heroLift = heroPose.lift;
      this.heroSink = heroPose.sink;
    } else {
      this.heroLift += (heroPose.lift - this.heroLift) * ease;
      this.heroSink += (heroPose.sink - this.heroSink) * ease;
    }

    if (heroPose.hidden) {
      // No copy of the hero walks out of the water to the bank meanwhile;
      // its square still gets the update the walk was holding back.
      this.dependencies.entityMovement.finishEntityMoveTransition("player", true);
    }
    // Vulture tiles stand on their own bottom-centre anchor.
    const anchoring = !this.dependencies.tilesetAssets.shouldUseVultureTiles();
    let heroSprite: THREE.Sprite | null = null;
    // Moving sprites too: a hero levitating, riding or sinking keeps that
    // look while a step is animated, and everything keeps its shadow.
    for (const { sprite, isHero, shadow } of this.collectGroundedSprites()) {
      if (isHero) heroSprite = sprite;
      const profile = this.profileFor(sprite);
      if (isHero && heroPose.hidden) {
        // Shown going under where it fell in; weapons and shadow hide too.
        sprite.visible = false;
        if (shadow) {
          this.groundedShadows.add(shadow);
          shadow.visible = false;
        }
        continue;
      }
      let lift = 0;
      let bob = 0;
      let sink = 0;
      let sway = 0;
      let tint: AppliedPose["tint"] = null;
      let shadowVisible = true;
      if (isHero) {
        lift = this.heroLift;
        bob = heroPose.bob * (heroPose.lift > 0 ? this.heroLift / heroPose.lift : 0);
        sink = this.heroSink;
        sway = heroPose.sway;
        tint = heroPose.tint;
        shadowVisible = heroPose.shadowVisible;
      } else if (hiRes && profile.kind === "hover") {
        lift = profile.lift;
        bob = profile.bob;
      }
      const texture = sprite.material instanceof THREE.SpriteMaterial ? sprite.material.map : null;
      const metrics = texture ? this.metricsFor(texture) : EMPTY_SPRITE_ALPHA_METRICS;
      const anchor = anchoring && sprite.visible ? this.solveGroundAnchor(sprite, metrics, profile) : null;
      const phase = (sprite.id * 0.618) % 1;
      const bobOffset = bob * Math.sin(((nowMs / HOVER_BOB_PERIOD_MS) + phase) * Math.PI * 2);
      const height = lift + bobOffset - sink;
      let shiftX = sway * Math.sin(nowMs * 0.004);
      let shiftY = height;
      if (anchor) {
        shiftX += anchor.shiftRight / anchor.width;
        shiftY += anchor.shiftUp / anchor.height;
      }
      if (isHero && this.stumble) {
        const t = (nowMs - this.stumble.startMs) / STUMBLE_MS;
        if (t >= 1) {
          this.stumble = null;
        } else if (t > 0) {
          const envelope = Math.sin(Math.PI * t);
          shiftX += this.stumble.x * 0.07 * envelope;
          shiftY += this.stumble.y * 0.04 * envelope;
        }
      }
      this.applyPose(sprite, shiftX, shiftY, tint);
      if (isHero) {
        // Below the floor line the picture is masked: it goes into the pit,
        // the lava or the water rather than sliding down the screen.
        this.setWaterline(sprite, anchor && sink > 0.002 ? anchor : null, sprite.userData.floorZ);
      }
      if (shadow) {
        this.placeShadow(shadow, sprite, metrics, anchor, hiRes ? profile : null, Math.max(0, lift + bobOffset), shadowVisible);
      }
    }
    if (!heroSprite || heroPose.hidden) this.setWaterline(null, null, 0);
    this.syncRider(heroSprite);
    this.updateStandIn(nowMs);
  }

  dispose(): void {
    this.restorePoses();
    this.restoreAllShadows();
    this.removeMovingShadows();
    this.setWaterline(null, null, 0);
    this.removeStandIn();
    if (this.rider) {
      this.dependencies.renderPipeline.scene.remove(this.rider);
      this.rider.material.dispose();
      this.rider = null;
    }
    this.releaseRiderTexture();
    this.contactTexture?.dispose();
    this.contactTexture = null;
  }

  /**
   * Mask `sprite` below the floor line under its anchor (null: no mask).
   * One sprite at a time carries the hero's waterline.
   */
  private setWaterline(sprite: THREE.Sprite | null, anchor: GroundAnchor | null, floorZ: unknown): void {
    const material = sprite?.material instanceof THREE.SpriteMaterial ? sprite.material : null;
    const target = material && anchor ? material : null;
    if (this.waterlineMaterial && this.waterlineMaterial !== target) {
      this.waterlineMaterial.clippingPlanes = null;
      this.waterlineMaterial.needsUpdate = true;
      this.waterlineMaterial = null;
    }
    if (!target || !anchor) return;
    this.placeWaterline(this.waterlinePlane, anchor, floorZ);
    if (this.waterlineMaterial !== target) {
      this.dependencies.renderPipeline.renderer.localClippingEnabled = true;
      target.clippingPlanes = [this.waterlinePlane];
      target.needsUpdate = true;
      this.waterlineMaterial = target;
    }
  }

  /** A plane along the screen's horizontal through the anchor's floor point; above it is kept. */
  private placeWaterline(plane: THREE.Plane, anchor: GroundAnchor, floorZ: unknown): void {
    const z = typeof floorZ === "number" ? floorZ : 0.028;
    plane.setFromNormalAndCoplanarPoint(this.cameraUp3, this.scratch[0].set(anchor.groundX, anchor.groundY, z));
  }

  /** A copy of the hero that goes under where the hero fell in. */
  private startStandIn(x: number, y: number, nowMs: number): void {
    this.removeStandIn();
    const hero = this.heroSprite();
    const heroMaterial = hero?.material;
    const textureKey = typeof hero?.userData.textureKey === "string" ? hero.userData.textureKey : "";
    if (!hero || !(heroMaterial instanceof THREE.SpriteMaterial) || !heroMaterial.map || !textureKey) return;
    const map = heroMaterial.map;
    // Keep the picture alive while the stand-in shows it.
    this.dependencies.entityBillboards.acquireMonsterBillboardTexture(textureKey, () => map as THREE.CanvasTexture);
    const material = new THREE.SpriteMaterial({
      map,
      transparent: true,
      depthWrite: false,
      depthTest: heroMaterial.depthTest,
      alphaTest: heroMaterial.alphaTest,
      toneMapped: false,
    });
    this.dependencies.lighting.patchMaterialForVignette(material, { entity: true });
    material.color.setRGB(0.55, 0.74, 1);
    this.dependencies.renderPipeline.renderer.localClippingEnabled = true;
    material.clippingPlanes = [this.standInPlane];
    const sprite = new THREE.Sprite(material);
    sprite.name = "player-water-stand-in";
    sprite.scale.copy(hero.scale);
    sprite.renderOrder = hero.renderOrder;
    const floorZ = typeof hero.userData.floorZ === "number" ? hero.userData.floorZ : 0.028;
    const elevatedZ = typeof hero.userData.elevatedZ === "number" ? hero.userData.elevatedZ : hero.position.z;
    sprite.position.set(x * TILE_SIZE, -y * TILE_SIZE, elevatedZ);
    sprite.userData.floorZ = floorZ;
    this.dependencies.renderPipeline.scene.add(sprite);
    this.standIn = { sprite, textureKey, startMs: nowMs };
  }

  private updateStandIn(nowMs: number): void {
    const standIn = this.standIn;
    if (!standIn) return;
    const elapsed = nowMs - standIn.startMs;
    if (!isWaterFallUnder(elapsed) || this.dependencies.movementInput.isFpsMode()) {
      this.removeStandIn();
      return;
    }
    const { sprite } = standIn;
    const texture = sprite.material.map;
    const metrics = texture ? this.metricsFor(texture) : EMPTY_SPRITE_ALPHA_METRICS;
    sprite.center.set(0.5, 0.5);
    const anchor = this.solveGroundAnchor(sprite, metrics, FEET_PROFILE);
    const depth = sampleWaterFallDepth(elapsed) * (metrics.bottomV - metrics.topV);
    sprite.center.set(
      0.5 - (anchor ? anchor.shiftRight / anchor.width : 0),
      0.5 - (anchor ? anchor.shiftUp / anchor.height : 0) + depth,
    );
    if (anchor) this.placeWaterline(this.standInPlane, anchor, sprite.userData.floorZ);
    sprite.visible = true;
  }

  private removeStandIn(): void {
    const standIn = this.standIn;
    if (!standIn) return;
    this.standIn = null;
    this.dependencies.renderPipeline.scene.remove(standIn.sprite);
    standIn.sprite.material.dispose();
    this.dependencies.entityBillboards.releaseMonsterBillboardTexture(standIn.textureKey);
  }

  private profileFor(sprite: THREE.Sprite): GroundingProfile {
    const glyph = typeof sprite.userData.sourceGlyph === "number" ? sprite.userData.sourceGlyph : null;
    if (sprite.userData.groundingGlyph !== glyph || !sprite.userData.groundingProfile) {
      sprite.userData.groundingGlyph = glyph;
      sprite.userData.groundingProfile = resolveGroundingProfile(glyph);
    }
    return sprite.userData.groundingProfile as GroundingProfile;
  }

  private restorePoses(): void {
    for (const [sprite, pose] of this.applied) {
      if (sprite.center.x === pose.centerX && sprite.center.y === pose.centerY) {
        sprite.center.set(pose.baseCenterX, pose.baseCenterY);
      }
      if (pose.tint) {
        const material = sprite.material;
        if (
          material instanceof THREE.SpriteMaterial &&
          material.color.r === pose.tint[0] &&
          material.color.g === pose.tint[1] &&
          material.color.b === pose.tint[2]
        ) {
          material.color.setRGB(1, 1, 1);
        }
      }
    }
    this.applied.clear();
  }

  private applyPose(
    sprite: THREE.Sprite,
    shiftX: number,
    shiftY: number,
    tint: AppliedPose["tint"],
  ): void {
    const hasShift = Math.abs(shiftX) > 1e-4 || Math.abs(shiftY) > 1e-4;
    let appliedTint: AppliedPose["tint"] = null;
    if (tint) {
      const material = sprite.material;
      // Leave the colour alone while a damage flash owns it.
      if (
        material instanceof THREE.SpriteMaterial &&
        material.color.r === 1 &&
        material.color.g === 1 &&
        material.color.b === 1
      ) {
        material.color.setRGB(tint[0], tint[1], tint[2]);
        appliedTint = [material.color.r, material.color.g, material.color.b];
      }
    }
    if (!hasShift && !appliedTint) return;
    const baseCenterX = sprite.center.x;
    const baseCenterY = sprite.center.y;
    // Lowering the anchor raises the picture; offsets are in sprite sizes.
    sprite.center.set(baseCenterX - shiftX, baseCenterY - shiftY);
    this.applied.set(sprite, {
      baseCenterX,
      baseCenterY,
      centerX: sprite.center.x,
      centerY: sprite.center.y,
      tint: appliedTint,
    });
  }

  private updateCameraAxes(): void {
    const camera = this.dependencies.camera.getActiveCamera();
    camera.updateMatrixWorld();
    this.cameraRight3.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    this.cameraUp3.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);
    this.cameraRight.copy(this.cameraRight3);
    this.cameraRight.z = 0;
    if (this.cameraRight.lengthSq() < 1e-8) this.cameraRight.set(1, 0, 0);
    this.cameraRight.normalize();
  }

  /** Where the view ray through `point` meets the floor at height `floorZ`. */
  private floorHit(point: THREE.Vector3, floorZ: number, out: THREE.Vector3): boolean {
    const dz = point.z - this.cameraPosition.z;
    if (dz > -1e-6) return false;
    const t = (floorZ - this.cameraPosition.z) / dz;
    if (!(t > 0)) return false;
    out.copy(point).sub(this.cameraPosition).multiplyScalar(t).add(this.cameraPosition);
    return true;
  }

  /**
   * A camera-facing sprite leans back with the camera, so its foot shows on
   * the floor wherever the view ray through it lands, not under the sprite's
   * position. Work out how far to slide the picture along the camera's right
   * and up for its anchor - the feet, or the middle of a lying object - to
   * land on its spot: a little towards the viewer from the square's centre
   * for what stands, the centre itself for what lies. This holds at any
   * camera pitch.
   */
  private solveGroundAnchor(
    sprite: THREE.Sprite,
    metrics: SpriteAlphaMetrics,
    profile: GroundingProfile,
  ): GroundAnchor | null {
    const [world, point, alongRight, alongUp] = this.scratch;
    world.copy(sprite.position);
    let parentScaleX = 1;
    let parentScaleY = 1;
    const parent = sprite.parent;
    if (parent) {
      world.applyMatrix4(parent.matrixWorld);
      parentScaleX = point.setFromMatrixColumn(parent.matrixWorld, 0).length() || 1;
      parentScaleY = point.setFromMatrixColumn(parent.matrixWorld, 1).length() || 1;
    }
    const width = Math.abs(sprite.scale.x) * parentScaleX;
    const height = Math.abs(sprite.scale.y) * parentScaleY;
    if (!(width > 0) || !(height > 0)) return null;
    const lying = profile.kind === "silhouette";
    const anchorU = lying ? (metrics.minU + metrics.maxU) / 2 : (metrics.contactMinU + metrics.contactMaxU) / 2;
    const anchorV = lying ? 1 - (metrics.topV + metrics.bottomV) / 2 : 1 - metrics.bottomV;
    const floorZ = typeof sprite.userData.floorZ === "number" ? sprite.userData.floorZ : 0.028;
    point
      .copy(world)
      .addScaledVector(this.cameraRight3, (anchorU - sprite.center.x) * width)
      .addScaledVector(this.cameraUp3, (anchorV - sprite.center.y) * height);
    const ground = new THREE.Vector3();
    const step = 0.01;
    if (
      !this.floorHit(point, floorZ, ground) ||
      !this.floorHit(alongRight.copy(point).addScaledVector(this.cameraRight3, step), floorZ, alongRight) ||
      !this.floorHit(alongUp.copy(point).addScaledVector(this.cameraUp3, step), floorZ, alongUp)
    ) {
      return null;
    }
    const floorPerRight = new THREE.Vector2((alongRight.x - ground.x) / step, (alongRight.y - ground.y) / step);
    const floorPerUp = new THREE.Vector2((alongUp.x - ground.x) / step, (alongUp.y - ground.y) / step);
    // Towards the viewer along the floor: camera right turned a quarter clockwise.
    const spot = lying ? 0 : FEET_SPOT_TOWARD_VIEWER;
    const groundX = world.x + this.cameraRight.y * spot;
    const groundY = world.y - this.cameraRight.x * spot;
    const dx = groundX - ground.x;
    const dy = groundY - ground.y;
    const det = floorPerRight.x * floorPerUp.y - floorPerUp.x * floorPerRight.y;
    if (Math.abs(det) < 1e-6) return null;
    const shiftRight = (dx * floorPerUp.y - dy * floorPerUp.x) / det;
    const shiftUp = (floorPerRight.x * dy - floorPerRight.y * dx) / det;
    if (Math.abs(shiftRight) > MAX_ANCHOR_SHIFT || Math.abs(shiftUp) > MAX_ANCHOR_SHIFT) return null;
    return { shiftRight, shiftUp, groundX, groundY, floorPerRight, floorPerUp, width, height, anchorU, anchorV };
  }

  /** Put a shadow's centre on a world floor point. */
  private setShadowWorldPosition(shadow: THREE.Mesh, x: number, y: number): void {
    const local = this.scratch[0].set(x, y, 0);
    if (shadow.parent) shadow.parent.worldToLocal(local);
    shadow.position.x = local.x;
    shadow.position.y = local.y;
  }

  private placeShadow(
    shadow: THREE.Mesh,
    sprite: THREE.Sprite,
    metrics: SpriteAlphaMetrics,
    anchor: GroundAnchor | null,
    profile: GroundingProfile | null,
    heightAbove: number,
    visible: boolean,
  ): void {
    const material = shadow.material as THREE.MeshBasicMaterial;
    const rx = this.cameraRight.x;
    const ry = this.cameraRight.y;
    const scaleX = Math.abs(sprite.scale.x);
    const shrink = 1 / (1 + heightAbove * 3);
    this.groundedShadows.add(shadow);
    if (!sprite.visible) {
      // Drawn by a flat stand-in (dungeon features): keep the stock shadow.
      this.restoreShadow(shadow, sprite);
      return;
    }
    if (!visible || profile?.kind === "none") {
      shadow.visible = false;
      return;
    }
    shadow.visible = true;
    const placeAtGround = () => {
      if (anchor) {
        this.setShadowWorldPosition(shadow, anchor.groundX, anchor.groundY);
      } else {
        shadow.position.x = sprite.position.x;
        shadow.position.y = sprite.position.y;
      }
    };

    if (!profile) {
      // Other tile modes keep the round blob, now under the feet.
      const blob = this.dependencies.entityBillboards.ensureEntityBlobShadowTexture();
      if (material.map !== blob) {
        material.map = blob;
        material.needsUpdate = true;
      }
      const contentWidth = typeof sprite.userData.contentWidth === "number" ? sprite.userData.contentWidth : 1;
      const legacy = (scaleX * contentWidth * 1.25) / SHADOW_PLANE_SIZE;
      shadow.rotation.z = 0;
      material.opacity = LEGACY_SHADOW_OPACITY * shrink;
      shadow.scale.set(legacy * shrink, legacy * 0.82 * shrink, 1);
      placeAtGround();
      return;
    }

    const texture = sprite.material instanceof THREE.SpriteMaterial ? sprite.material.map : null;
    shadow.rotation.z = Math.atan2(ry, rx);
    if (profile.kind === "silhouette" && texture) {
      // A lying object: its own outline laid under it, dropped a little down
      // and to the right on screen as if lit from the upper left.
      const map = this.silhouetteFor(texture);
      if (material.map !== map) {
        material.map = map;
        material.needsUpdate = true;
      }
      if (!anchor) {
        shadow.scale.set(scaleX / SHADOW_PLANE_SIZE, (Math.abs(sprite.scale.y) * 0.5) / SHADOW_PLANE_SIZE, 1);
        material.opacity = 0.42;
        placeAtGround();
        return;
      }
      const width = anchor.floorPerRight.length() * anchor.width;
      const depth = anchor.floorPerUp.length() * anchor.height;
      // From the anchor (the middle of the solid part) to the picture's middle.
      const du = (0.5 - anchor.anchorU) * anchor.width;
      const dv = (0.5 - anchor.anchorV) * anchor.height;
      const drop = Math.min(width, depth) * 0.07;
      const x = anchor.groundX + anchor.floorPerRight.x * du + anchor.floorPerUp.x * dv + (rx + ry) * drop;
      const y = anchor.groundY + anchor.floorPerRight.y * du + anchor.floorPerUp.y * dv + (ry - rx) * drop;
      shadow.scale.set(width / SHADOW_PLANE_SIZE, depth / SHADOW_PLANE_SIZE, 1);
      material.opacity = 0.42;
      this.setShadowWorldPosition(shadow, x, y);
      return;
    }
    const map = profile.kind === "hover"
      ? this.dependencies.entityBillboards.ensureEntityBlobShadowTexture()
      : this.ensureContactTexture();
    if (material.map !== map) {
      material.map = map;
      material.needsUpdate = true;
    }
    if (profile.kind === "hover") {
      const width = Math.max(0.2, metrics.maxU - metrics.minU) * scaleX * 0.8 * shrink;
      shadow.scale.set(width / SHADOW_PLANE_SIZE, (width * 0.6) / SHADOW_PLANE_SIZE, 1);
      material.opacity = 0.5 * shrink;
    } else {
      const width = Math.max(0.22, (metrics.contactMaxU - metrics.contactMinU) * 1.2) * scaleX * shrink;
      shadow.scale.set(width / SHADOW_PLANE_SIZE, (width * 0.42) / SHADOW_PLANE_SIZE, 1);
      material.opacity = 0.66 * shrink;
    }
    placeAtGround();
  }

  private restoreShadow(shadow: THREE.Mesh, sprite: THREE.Sprite | null): void {
    this.groundedShadows.delete(shadow);
    const material = shadow.material as THREE.MeshBasicMaterial;
    const blob = this.dependencies.entityBillboards.ensureEntityBlobShadowTexture();
    if (material.map !== blob) {
      material.map = blob;
      material.needsUpdate = true;
    }
    material.opacity = LEGACY_SHADOW_OPACITY;
    shadow.rotation.z = 0;
    shadow.visible = true;
    if (sprite) {
      const contentWidth = typeof sprite.userData.contentWidth === "number" ? sprite.userData.contentWidth : 1;
      const legacy = (Math.abs(sprite.scale.x) * contentWidth * 1.25) / SHADOW_PLANE_SIZE;
      shadow.scale.set(legacy, legacy * 0.82, 1);
      shadow.position.x = sprite.position.x;
      shadow.position.y = sprite.position.y;
    }
  }

  private restoreAllShadows(): void {
    if (this.groundedShadows.size === 0) return;
    const spriteByShadow = new Map<THREE.Mesh, THREE.Sprite>();
    for (const [key, shadow] of this.dependencies.entityBillboards.entityBlobShadows) {
      const sprite = this.dependencies.entityBillboards.monsterBillboards.get(key);
      if (sprite) spriteByShadow.set(shadow, sprite);
    }
    for (const shadow of Array.from(this.groundedShadows)) {
      this.restoreShadow(shadow, spriteByShadow.get(shadow) ?? null);
    }
  }

  /**
   * While the hero's square shows a ridden steed, seat the hero on it. The
   * hero's picture comes from the core's own report of how the hero looks,
   * never from what an earlier square happened to show.
   */
  private syncRider(heroSprite: THREE.Sprite | null): void {
    const glyph = typeof heroSprite?.userData.sourceGlyph === "number" ? heroSprite.userData.sourceGlyph : null;
    const kind = glyph === null ? null : getGlyphCatalogEntry(glyph)?.kind ?? null;
    const look = heroSprite && kind === "ridden" ? this.dependencies.readHeroSelfLook() : null;
    const texture = look ? this.riderTextureFor(look) : null;
    if (!heroSprite || !texture) {
      this.hideRider();
      return;
    }
    let rider = this.rider;
    if (!rider) {
      const material = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false });
      this.dependencies.lighting.patchMaterialForVignette(material, { entity: true });
      rider = new THREE.Sprite(material);
      rider.name = "player-rider";
      this.dependencies.renderPipeline.scene.add(rider);
      this.rider = rider;
    }
    const material = rider.material;
    if (material.map !== texture) {
      material.map = texture;
      material.needsUpdate = true;
    }
    const steedMaterial = heroSprite.material;
    if (steedMaterial instanceof THREE.SpriteMaterial) {
      material.opacity = steedMaterial.opacity;
      material.depthTest = steedMaterial.depthTest;
      material.alphaTest = steedMaterial.alphaTest;
    }
    // Square tiles share one billboard size; Vulture pictures are sized by
    // their pixels, so the hero keeps their own size against the steed's.
    const steedScaleX = Math.abs(heroSprite.scale.x);
    const steedScaleY = Math.abs(heroSprite.scale.y);
    let riderScaleX = steedScaleX;
    let riderScaleY = steedScaleY;
    if (this.dependencies.tilesetAssets.shouldUseVultureTiles()) {
      const steedImage = steedMaterial instanceof THREE.SpriteMaterial ? steedMaterial.map?.image : null;
      const riderImage = texture.image as { width?: number; height?: number } | undefined;
      const steedWidth = Number(steedImage?.width) || 0;
      const steedHeight = Number(steedImage?.height) || 0;
      const riderWidth = Number(riderImage?.width) || 0;
      const riderHeight = Number(riderImage?.height) || 0;
      if (steedWidth > 0 && steedHeight > 0 && riderWidth > 0 && riderHeight > 0) {
        riderScaleX = steedScaleX * (riderWidth / steedWidth);
        riderScaleY = steedScaleY * (riderHeight / steedHeight);
      }
    }
    rider.scale.set(riderScaleX, riderScaleY, 1);
    rider.position.copy(heroSprite.position);
    rider.center.set(
      heroSprite.center.x,
      heroSprite.center.y - (RIDER_RISE * steedScaleY) / Math.max(1e-6, riderScaleY),
    );
    this.keepRiderOverSteedSquare(rider, heroSprite, texture);
    rider.renderOrder = heroSprite.renderOrder + 0.02;
    rider.visible = heroSprite.visible;
    this.riding = true;
  }

  /**
   * A billboard leans back with the camera, so raising the rider up the
   * screen also carries the top of the picture away from the viewer, into
   * the square behind the steed: a wall there hides the hero's head. Move
   * the rider towards the camera along the line of sight and shrink it by
   * the same ratio - it looks exactly the same, but its top now stays over
   * the steed's own square. The weapons follow, being placed from the
   * rider's position and size.
   */
  private keepRiderOverSteedSquare(rider: THREE.Sprite, steed: THREE.Sprite, texture: THREE.Texture): void {
    if (this.cameraUp3.lengthSq() < 1e-8) return; // no frame posed yet
    const [riderWorld, top, steedWorld, away] = this.scratch;
    const parent = rider.parent;
    riderWorld.copy(rider.position);
    steedWorld.copy(steed.position);
    let parentScale = 1;
    if (parent) {
      parent.updateMatrixWorld();
      riderWorld.applyMatrix4(parent.matrixWorld);
      parentScale = top.setFromMatrixColumn(parent.matrixWorld, 1).length() || 1;
    }
    if (steed.parent) steedWorld.applyMatrix4(steed.parent.matrixWorld);
    // Away from the viewer along the floor: the camera's up, laid flat.
    away.set(this.cameraUp3.x, this.cameraUp3.y, 0);
    if (away.lengthSq() < 1e-8) return; // looking straight down
    away.normalize();
    const metrics = this.metricsFor(texture);
    const topV = 1 - metrics.topV; // top of what the picture shows, in sprite v
    top.copy(riderWorld).addScaledVector(this.cameraUp3, (topV - rider.center.y) * rider.scale.y * parentScale);
    const limit = TILE_SIZE * parentScale * RIDER_SQUARE_REACH;
    const camera = this.cameraPosition;
    // Distance away from the steed of a point pulled to C + k (P - C).
    const fromCamera = (camera.x - steedWorld.x) * away.x + (camera.y - steedWorld.y) * away.y;
    const topReach = (top.x - camera.x) * away.x + (top.y - camera.y) * away.y;
    if (!(topReach > 1e-6) || fromCamera + topReach <= limit) return;
    const pull = THREE.MathUtils.clamp((limit - fromCamera) / topReach, MIN_RIDER_PULL, 1);
    riderWorld.sub(camera).multiplyScalar(pull).add(camera);
    if (parent) parent.worldToLocal(riderWorld);
    rider.position.copy(riderWorld);
    rider.scale.set(rider.scale.x * pull, rider.scale.y * pull, 1);
  }

  /**
   * The billboard picture of the hero's own look. Taken afresh each frame
   * (the shared texture is reused) so a tileset change reaches the rider;
   * the new share is taken before the old one is given back.
   */
  private riderTextureFor(look: HeroSelfLook): THREE.Texture | null {
    let acquired: { key: string; texture: THREE.Texture };
    try {
      acquired = this.dependencies.entityBillboards.acquireGlyphBillboardTexture(look.glyph, look.tileIndex);
    } catch (error) {
      console.warn("Failed to draw the hero on their steed", error);
      this.releaseRiderTexture();
      return null;
    }
    this.releaseRiderTexture();
    this.riderTexture = acquired;
    return acquired.texture;
  }

  private releaseRiderTexture(): void {
    if (!this.riderTexture) return;
    this.dependencies.entityBillboards.releaseMonsterBillboardTexture(this.riderTexture.key);
    this.riderTexture = null;
  }

  private hideRider(): void {
    this.riding = false;
    if (this.rider) {
      this.rider.visible = false;
      this.rider.material.map = null;
    }
    this.releaseRiderTexture();
  }

  private metricsFor(texture: THREE.Texture): SpriteAlphaMetrics {
    const cached = this.metricsCache.get(texture);
    if (cached) return cached;
    const image = texture.image as (CanvasImageSource & { width?: number; height?: number }) | undefined;
    let metrics = EMPTY_SPRITE_ALPHA_METRICS;
    const width = Number(image?.width) || 0;
    const height = Number(image?.height) || 0;
    if (image && width > 0 && height > 0) {
      const scale = Math.min(1, 96 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      const canvas = (this.measureCanvas ??= document.createElement("canvas"));
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context) {
        try {
          context.clearRect(0, 0, w, h);
          context.drawImage(image, 0, 0, w, h);
          metrics = measureSpriteAlpha(context.getImageData(0, 0, w, h).data, w, h);
        } catch {
          metrics = EMPTY_SPRITE_ALPHA_METRICS;
        }
      }
    }
    this.metricsCache.set(texture, metrics);
    return metrics;
  }

  private silhouetteFor(texture: THREE.Texture): THREE.CanvasTexture {
    const cached = this.silhouetteCache.get(texture);
    if (cached) return cached;
    const image = texture.image as (CanvasImageSource & { width?: number; height?: number }) | undefined;
    const width = 128;
    const height = 64;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context && image && Number(image.width) > 0) {
      const pad = 4;
      try {
        context.filter = "blur(2px)";
        context.drawImage(image, pad, pad, width - pad * 2, height - pad * 2);
        context.filter = "none";
        context.globalCompositeOperation = "source-in";
        context.fillStyle = "rgba(0, 0, 0, 0.85)";
        context.fillRect(0, 0, width, height);
      } catch {
        context.clearRect(0, 0, width, height);
      }
    }
    const silhouette = new THREE.CanvasTexture(canvas);
    silhouette.magFilter = THREE.LinearFilter;
    silhouette.minFilter = THREE.LinearFilter;
    silhouette.generateMipmaps = false;
    this.silhouetteCache.set(texture, silhouette);
    texture.addEventListener("dispose", () => {
      silhouette.dispose();
      this.silhouetteCache.delete(texture);
      this.metricsCache.delete(texture);
    });
    return silhouette;
  }

  private ensureContactTexture(): THREE.CanvasTexture {
    if (this.contactTexture) return this.contactTexture;
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (context) {
      const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      gradient.addColorStop(0, "rgba(0, 0, 0, 0.8)");
      gradient.addColorStop(0.55, "rgba(0, 0, 0, 0.5)");
      gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, size, size);
    }
    this.contactTexture = new THREE.CanvasTexture(canvas);
    this.contactTexture.magFilter = THREE.LinearFilter;
    this.contactTexture.minFilter = THREE.LinearFilter;
    this.contactTexture.generateMipmaps = false;
    return this.contactTexture;
  }
}
