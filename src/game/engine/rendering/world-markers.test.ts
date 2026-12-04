import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TILE_SIZE } from "../../constants";
import { setGlancedMonsters } from "../../../plus/monster-glance/store";
import type { KnowledgeMonster } from "../../../runtime/knowledge";
import type { GlancedMonster } from "../../../runtime/monster-glance";
import { EntityGrounding } from "./entity-grounding";
import { WorldMarkers, layoutMarkerStack, moodIconsOf, wearsPetHeart } from "./world-markers";

const monster = (fields: Partial<GlancedMonster>): GlancedMonster => ({
  x: 3,
  y: 4,
  name: "jackal",
  health: "uninjured",
  tame: false,
  peaceful: false,
  flee: false,
  fast: false,
  ...fields,
});

describe("world markers", () => {
  it("gives a pet drawn on the map its heart, and a pet no peaceful or fast", () => {
    const known = (fields: Partial<KnowledgeMonster>): KnowledgeMonster => ({
      x: 1, y: 1, sense: "sensed", id: 7, tileIndex: null, glyph: null, warningLevel: 0,
      pet: false, peaceful: false, steed: false, hero: false, ...fields,
    });
    expect(wearsPetHeart(known({ pet: true }))).toBe(true); // sensed, not seen
    expect(wearsPetHeart(known({ hero: true, steed: true }))).toBe(false); // would sit over the rider
    expect(wearsPetHeart(known({ hero: true }))).toBe(false);
    expect(wearsPetHeart(known({ peaceful: true }))).toBe(false);
    expect(moodIconsOf(monster({ tame: true, peaceful: true, fast: true }))).toEqual([]);
    expect(moodIconsOf(monster({ tame: true, flee: true }))).toEqual(["flee"]);
    expect(moodIconsOf(monster({ peaceful: true, fast: true }))).toEqual(["peaceful", "fast"]);
  });

  it("puts icons in a row across the screen, the \"!\" above them and pins above that", () => {
    const placed = layoutMarkerStack({ icons: ["heart", "flee"], bang: true, pins: [3] }, 20, true);
    const [heart, flee, bang, pin] = placed;
    expect(heart.rightPx).toBeCloseTo(-flee.rightPx);
    expect(heart.rightPx).toBeLessThan(0);
    expect(heart.upPx).toBe(flee.upPx);
    expect(heart.upPx - heart.heightPx / 2).toBeGreaterThan(0); // clear of the head
    expect(bang.rightPx).toBe(0);
    expect(bang.upPx - bang.heightPx / 2).toBeGreaterThanOrEqual(heart.upPx + heart.heightPx / 2);
    expect(pin.bottom).toBe(true);
    expect(pin.upPx).toBeGreaterThanOrEqual(bang.upPx + bang.heightPx / 2);
    expect(pin.widthPx).toBeCloseTo(pin.heightPx * 3);
  });

  it("points a pin with nobody on its square at the floor", () => {
    const [pin] = layoutMarkerStack({ icons: [], bang: false, pins: [2] }, 20, false);
    expect(pin).toMatchObject({ slot: "pin0", rightPx: 0, upPx: 0, bottom: true });
  });
});

describe("world markers in a scene", () => {
  const fakeContext = new Proxy(
    { measureText: (text: string) => ({ width: text.length * 10 }) },
    { get: (target, key) => (key in target ? target[key as keyof typeof target] : () => undefined), set: () => true },
  );
  beforeEach(() => {
    vi.stubGlobal("document", { createElement: () => ({ width: 64, height: 64, getContext: () => fakeContext }) });
    vi.stubGlobal("Path2D", class {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setGlancedMonsters([]);
  });

  function setUp(cameraDistance: number) {
    const scene = new THREE.Scene();
    scene.scale.x = 1.5; // world tile scale, as render-pipeline sets it
    const pet = new THREE.Sprite(new THREE.SpriteMaterial());
    pet.position.set(3 * TILE_SIZE, -4 * TILE_SIZE, 0.5);
    pet.scale.set(1, 1, 1);
    pet.center.set(0.5, 0.3); // a pose: lifted a little
    pet.userData.entityType = "monster";
    scene.add(pet);
    scene.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(50, 1280 / 760, 0.1, 100);
    const target = new THREE.Vector3(3 * TILE_SIZE * 1.5, -4 * TILE_SIZE, 0.5);
    camera.position.copy(target).add(new THREE.Vector3(0, -0.6, 1).normalize().multiplyScalar(cameraDistance));
    camera.up.set(0, 0, 1);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    const renderPipeline = { scene, renderer: { domElement: { clientHeight: 760, clientWidth: 1280 } } } as never;
    const cameraDeps = { getActiveCamera: () => camera };
    const grounding = new EntityGrounding({
      camera: cameraDeps,
      playerMovement: { hasSeenPlayerPosition: true, playerPos: { x: 9, y: 9 } },
      entityMovement: { activeEntityMoveTransitions: new Map() },
      entityBillboards: { monsterBillboards: new Map([["3,4", pet]]) },
      runtimeEntityTracking: { ridingSteedId: null, getTrackedEntityMoveTransitionId: () => "" },
    } as never);
    const markers = new WorldMarkers({
      renderPipeline,
      camera: cameraDeps,
      engineState: { clientOptions: { hudMonsterMoods: true } },
      terminalRendering: { isTerminalDisplayMode: () => false, terminalRenderOptionStates: { hilitePet: true } },
      entityGrounding: grounding,
      playerKnowledge: { monsters: [{ x: 3, y: 4, sense: "sight", id: 5, tileIndex: null, glyph: null, warningLevel: 0, pet: true, peaceful: false, steed: false, hero: false }] },
      travelStop: { stopMarker: () => ({ x: 3, y: 4, color: 0xff5a3c, opacity: 1 }) },
      movementInput: { isFpsMode: () => false },
      playerMovement: { hasSeenPlayerPosition: true, playerPos: { x: 9, y: 9 } },
    } as never);
    return { scene, camera, pet, grounding, markers };
  }

  const toScreen = (point: THREE.Vector3, camera: THREE.Camera) => {
    const p = point.clone().project(camera);
    return { x: ((p.x + 1) / 2) * 1280, y: ((1 - p.y) / 2) * 760 };
  };

  it("hangs a pet's heart and moods over the sprite's head, the \"!\" above, at one size on screen", () => {
    setGlancedMonsters([monster({ x: 3, y: 4, tame: true, flee: true })]);
    const sizes: number[] = [];
    for (const distance of [6, 12]) {
      const { camera, pet, grounding, markers } = setUp(distance);
      markers.update(0);
      const head = new THREE.Vector3();
      expect(grounding.spriteTop(pet, head)).toBe(true);
      const headOnScreen = toScreen(head, camera);
      const state = markers.debugState();
      expect(state.map((entry) => entry.key).sort()).toEqual(["3,4:bang", "3,4:flee", "3,4:heart"]);
      const heart = state.find((entry) => entry.key.endsWith("heart"))!;
      const flee = state.find((entry) => entry.key.endsWith("flee"))!;
      const bang = state.find((entry) => entry.key.endsWith("bang"))!;
      expect(heart.renderOrder).toBeGreaterThan(940);
      expect(heart.y + heart.height / 2).toBeLessThan(headOnScreen.y); // above the head
      expect(heart.y).toBeCloseTo(flee.y, 0); // one row
      expect(heart.x).toBeLessThan(headOnScreen.x);
      expect(flee.x).toBeGreaterThan(headOnScreen.x);
      expect(bang.y + bang.height / 2).toBeLessThanOrEqual(heart.y - heart.height / 2 + 1); // a row above
      sizes.push(heart.height);
      markers.dispose();
    }
    expect(sizes[0]).toBeCloseTo(sizes[1], 0);
  });

  it("follows the sprite's pose: a raised picture lifts its markers", () => {
    setGlancedMonsters([monster({ x: 3, y: 4, tame: true })]);
    const { pet, markers } = setUp(8);
    markers.update(0);
    const before = markers.debugState().find((entry) => entry.key.endsWith("heart"))!.y;
    pet.center.y -= 0.2; // bobbing up
    markers.update(16);
    const after = markers.debugState().find((entry) => entry.key.endsWith("heart"))!.y;
    expect(after).toBeLessThan(before);
    markers.dispose();
  });

  it("waits for the sprite instead of drawing icons ahead of it", () => {
    setGlancedMonsters([monster({ x: 3, y: 4, flee: true })]);
    const { pet, markers } = setUp(8);
    pet.removeFromParent(); // the move animation has not picked it up yet
    markers.update(0);
    expect(markers.debugState()).toEqual([]);
    markers.dispose();
  });
});
