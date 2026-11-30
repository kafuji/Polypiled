import { describe, expect, it } from "vitest";
import { parseCastSpellMenu } from "./cast-menu";

describe("parseCastSpellMenu", () => {
  it("reads the memory stage in front of the retention", () => {
    const data = parseCastSpellMenu("Choose which spell to cast", [
      { text: "    Name                 Level Category     Fail Retention", isSelectable: false },
      { text: "force bolt             1   attack         0% mastered", isSelectable: true },
      { text: "sleep                  3   enchantment   20% practiced 51%-75%", isSelectable: true },
      { text: "healing                1   healing        5% fresh 100%", isSelectable: true },
      { text: "light                  1   divination    10% seasoned 1%-25%", isSelectable: true },
      { text: "detect monsters        1   divination    10% (gone)", isSelectable: true },
    ]);
    expect(data?.entries.map((entry) => [entry.retentionLabel, entry.retentionBand])).toEqual([
      ["Mastered", "full"],
      ["Practiced 51% - 75%", "stable"],
      ["Fresh 100%", "full"],
      ["Seasoned 1% - 25%", "fading"],
      ["Gone", "gone"],
    ]);
  });
});
