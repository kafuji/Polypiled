import { afterEach, describe, expect, it } from "vitest";
import type { GlancedSquare } from "../../runtime/square-glance";
import { monsterGlanceSnapshot, resetMonsterGlance, setGlancePointer, setGlanceSelection, setGlancedSquares } from "./store";

const square = (x: number, y: number): GlancedSquare => ({ x, y, ground: "floor" }) as unknown as GlancedSquare;

describe("monster glance selection", () => {
  afterEach(() => resetMonsterGlance());

  it("prefers a chosen square over the pointer, and marks it", () => {
    setGlancedSquares([square(1, 1), square(2, 2)]);
    setGlancePointer({ tileX: 1, tileY: 1, clientX: 10, clientY: 10 });
    expect(monsterGlanceSnapshot()?.selected).toBeUndefined();
    setGlanceSelection({ tileX: 2, tileY: 2, clientX: 50, clientY: 60 });
    expect(monsterGlanceSnapshot()).toMatchObject({ clientX: 50, clientY: 60, selected: true });
    setGlanceSelection(null);
    expect(monsterGlanceSnapshot()).toMatchObject({ clientX: 10, clientY: 10 });
  });
});
