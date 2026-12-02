import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { GlyphKind } from "../../glyphs/types";
import { CONDITION_MASK } from "./grounding-profiles";

const kinds = new Map<number, GlyphKind>([
  [1, "mon"], // the hero's own glyph
  [2, "mon"], // a monster walking about
  [3, "ridden"], // the pony with the hero on it
]);
vi.mock("../../glyphs/registry", () => ({
  getGlyphCatalogEntry: (glyph: number) => (kinds.has(glyph) ? { glyph, kind: kinds.get(glyph) } : null),
}));

const { EntityGrounding } = await import("./entity-grounding");

function sprite(glyph: number, x: number, y: number): THREE.Sprite {
  const result = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.Texture() }));
  result.userData.sourceGlyph = glyph;
  result.position.set(x, -y, 0.5);
  return result;
}

/** A step animation as EntityMovement keeps it: the sprite left its square's billboard map. */
function transition(id: string, object: THREE.Object3D) {
  return { id, object, holdAtDestinationUntilConfirmation: false };
}

function fixture() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(5, -10, 12);
  camera.lookAt(5, -5, 0);
  const transitions = new Map<string, ReturnType<typeof transition>>();
  const tracking = {
    ridingSteedId: null as number | null,
    getTrackedEntityMoveTransitionId: (id: number) => (id === 0 ? "player" : `monster:${id}`),
  };
  const state = { conditionMask: 0 };
  const grounding = new EntityGrounding({
    camera: { getActiveCamera: () => camera },
    engineState: { clientOptions: { tilesetMode: "tiles" } },
    entityBillboards: {
      monsterBillboards: new Map(),
      entityBlobShadows: new Map(),
      ensureEntityBlobShadowTexture: () => new THREE.Texture(),
      acquireGlyphBillboardTexture: (glyph: number) => ({ key: `glyph:${glyph}`, texture: new THREE.Texture() }),
      releaseMonsterBillboardTexture: () => {},
    },
    lighting: { patchMaterialForVignette: () => {} },
    movementInput: { isFpsMode: () => false },
    playerMovement: { hasSeenPlayerPosition: true, playerPos: { x: 6, y: 5 } },
    renderPipeline: { scene, renderer: { localClippingEnabled: false } },
    entityMovement: { activeEntityMoveTransitions: transitions, finishEntityMoveTransition: () => {} },
    runtimeEntityTracking: tracking,
    // Vulture tiles stand on their own anchor, so only the pose moves the picture.
    tilesetAssets: { isHiResTilesActive: () => false, shouldUseVultureTiles: () => true },
    waterSplash: { splash: () => {}, drip: () => {} },
    readConditionMask: () => state.conditionMask,
    readTrapHere: () => null,
    readHeroSelfLook: () => ({ glyph: 1, tileIndex: 40 }),
  } as never);
  /** Run a few frames so eased poses settle. */
  const frames = (count = 4) => {
    for (let i = 1; i <= count; i++) grounding.update(i * 250);
  };
  const shadows = () => scene.children.filter((child) => child.name.startsWith("moving-shadow:"));
  return { grounding, transitions, tracking, state, frames, shadows, camera };
}

describe("poses while a step is animated", () => {
  it("keeps a levitating hero up in the air during the step", () => {
    const { grounding, transitions, state, frames } = fixture();
    const moving = sprite(1, 5.5, 5);
    transitions.set("player", transition("player", moving));
    state.conditionMask = CONDITION_MASK.levitation;
    frames();
    expect(grounding.heroSprite()).toBe(moving);
    // Lowering the anchor raises the picture.
    expect(moving.center.y).toBeLessThan(0.5 - 0.1);
  });

  it("keeps the rider on the steed while the steed's step is animated", () => {
    const { grounding, transitions, tracking, frames, camera } = fixture();
    tracking.ridingSteedId = 35;
    const steed = sprite(3, 5.5, 5);
    transitions.set("monster:35", transition("monster:35", steed));
    frames(1);
    const rider = grounding.heroSprite();
    expect(rider?.name).toBe("player-rider");
    expect(rider?.visible).toBe(true);
    // On the line of sight through the moving steed.
    const toSteed = steed.position.clone().sub(camera.position).normalize();
    const toRider = rider!.position.clone().sub(camera.position).normalize();
    expect(toRider.distanceTo(toSteed)).toBeLessThan(1e-6);
  });

  it("pulls the rider towards the camera so its head stays over the steed's square, looking the same", () => {
    const { grounding, transitions, tracking, frames, camera } = fixture();
    tracking.ridingSteedId = 35;
    const steed = sprite(3, 5, 5);
    transitions.set("monster:35", transition("monster:35", steed));
    frames(1);
    const rider = grounding.heroSprite()!;
    expect(rider.scale.y).toBeLessThan(steed.scale.y);

    // Where the corners of the picture would be without the pull: on the
    // steed's position at the steed's size, raised up the screen.
    camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    const corner = (position: THREE.Vector3, center: THREE.Vector2, scale: THREE.Vector3, u: number, v: number) =>
      position.clone().addScaledVector(right, (u - center.x) * scale.x).addScaledVector(up, (v - center.y) * scale.y);
    const unpulledCenter = new THREE.Vector2(steed.center.x, steed.center.y - 0.18);
    for (const [u, v] of [[0, 0], [1, 1]]) {
      const pulled = corner(rider.position, rider.center, rider.scale, u, v).project(camera);
      const unpulled = corner(steed.position, unpulledCenter, steed.scale, u, v).project(camera);
      expect(pulled.x).toBeCloseTo(unpulled.x, 5);
      expect(pulled.y).toBeCloseTo(unpulled.y, 5);
    }
    // The top of the picture no longer reaches into the square behind (+y here).
    expect(corner(rider.position, rider.center, rider.scale, 0.5, 1).y).toBeLessThanOrEqual(-5 + 0.4 + 1e-6);
  });

  it("does not take another monster's step for the hero's", () => {
    const { grounding, transitions, state, frames } = fixture();
    const monster = sprite(2, 3.5, 3);
    transitions.set("monster:9", transition("monster:9", monster));
    state.conditionMask = CONDITION_MASK.levitation;
    frames();
    expect(grounding.heroSprite()).toBeNull();
    expect(monster.center.y).toBeCloseTo(0.5);
  });

  it("gives each moving sprite a shadow and drops it when the step ends", () => {
    const { transitions, frames, shadows } = fixture();
    transitions.set("player", transition("player", sprite(1, 5.5, 5)));
    transitions.set("monster:9", transition("monster:9", sprite(2, 3.5, 3)));
    frames(1);
    expect(shadows().map((shadow) => shadow.name).sort()).toEqual(["moving-shadow:monster:9", "moving-shadow:player"]);
    expect(shadows().every((shadow) => shadow.visible)).toBe(true);
    transitions.delete("monster:9");
    frames(1);
    expect(shadows().map((shadow) => shadow.name)).toEqual(["moving-shadow:player"]);
  });
});
