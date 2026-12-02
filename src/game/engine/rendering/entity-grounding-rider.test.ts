import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { GlyphKind } from "../../glyphs/types";
import type { HeroSelfLook } from "./entity-grounding";

const kinds = new Map<number, GlyphKind>([
  [1, "mon"], // the hero's own glyph
  [2, "pet"], // the tame pony
  [3, "ridden"], // the pony with the hero on it
]);
vi.mock("../../glyphs/registry", () => ({
  getGlyphCatalogEntry: (glyph: number) => (kinds.has(glyph) ? { glyph, kind: kinds.get(glyph) } : null),
}));

const { EntityGrounding } = await import("./entity-grounding");

function sprite(glyph: number): THREE.Sprite {
  const result = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.Texture() }));
  result.userData.sourceGlyph = glyph;
  result.scale.set(1, 1, 1);
  return result;
}

function fixture() {
  const shares = new Map<string, number>();
  const textures = new Map<string, THREE.Texture>();
  let look: HeroSelfLook | null = { glyph: 1, tileIndex: 40 };
  const grounding = new EntityGrounding({
    entityBillboards: {
      monsterBillboards: new Map(),
      entityBlobShadows: new Map(),
      acquireGlyphBillboardTexture: (glyph: number, tileIndex: number | null) => {
        const key = `glyph:${glyph}|tile:${tileIndex}`;
        if (!textures.has(key)) {
          const texture = new THREE.Texture();
          texture.name = key;
          textures.set(key, texture);
        }
        shares.set(key, (shares.get(key) ?? 0) + 1);
        return { key, texture: textures.get(key)! };
      },
      releaseMonsterBillboardTexture: (key: string) => shares.set(key, (shares.get(key) ?? 0) - 1),
    },
    lighting: { patchMaterialForVignette: () => {} },
    playerMovement: { hasSeenPlayerPosition: true, playerPos: { x: 5, y: 5 } },
    renderPipeline: { scene: new THREE.Scene() },
    entityMovement: { activeEntityMoveTransitions: new Map() },
    runtimeEntityTracking: { ridingSteedId: null, getTrackedEntityMoveTransitionId: (id: number) => `monster:${id}` },
    tilesetAssets: { shouldUseVultureTiles: () => false },
    readHeroSelfLook: () => look,
  } as never);
  const syncRider = (steed: THREE.Sprite | null) =>
    (grounding as unknown as { syncRider(s: THREE.Sprite | null): void }).syncRider(steed);
  const riderMap = () => (grounding.heroSprite()?.material as THREE.SpriteMaterial | undefined)?.map?.name;
  return { grounding, syncRider, riderMap, shares, setLook: (next: HeroSelfLook | null) => (look = next) };
}

describe("rider seated on a steed", () => {
  it("draws the hero from the core's report of how they look, not from the map", () => {
    const { grounding, syncRider, riderMap } = fixture();
    // Mounting: the hero's square still shows the pet pony for a moment.
    syncRider(sprite(2));
    expect(grounding.heroSprite()?.name).not.toBe("player-rider");

    syncRider(sprite(3));
    expect(grounding.heroSprite()?.name).toBe("player-rider");
    expect(riderMap()).toBe("glyph:1|tile:40");
  });

  it("follows a change of look while riding, keeping one share of the picture", () => {
    const { syncRider, riderMap, shares, setLook } = fixture();
    syncRider(sprite(3));
    syncRider(sprite(3));
    expect(shares.get("glyph:1|tile:40")).toBe(1);
    setLook({ glyph: 7, tileIndex: 77 }); // polymorphed in the saddle
    syncRider(sprite(3));
    expect(riderMap()).toBe("glyph:7|tile:77");
    expect(shares.get("glyph:1|tile:40")).toBe(0);
    expect(shares.get("glyph:7|tile:77")).toBe(1);
  });

  it("seats no one when the hero cannot see themself, and gives the picture back on dismount", () => {
    const { grounding, syncRider, shares, setLook } = fixture();
    syncRider(sprite(3));
    syncRider(sprite(1)); // dismounted: the square shows the hero again
    expect(grounding.heroSprite()?.name).not.toBe("player-rider");
    expect(shares.get("glyph:1|tile:40")).toBe(0);
    setLook(null);
    syncRider(sprite(3));
    expect(grounding.heroSprite()?.name).not.toBe("player-rider");
  });
});
