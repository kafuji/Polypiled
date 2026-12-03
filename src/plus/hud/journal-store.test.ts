import { describe, expect, it } from "vitest";
import type { InventoryObject } from "../../runtime/inventory-state";
import { mergePriceNote, parseCoreJournal, resolveIntrinsicClue, summarizeClues, type IntrinsicClue } from "./journal-store";
import { resolveMessageHint } from "./first-hints";
import { collectRecapLines, RECAP_TURNS } from "./death-recap";

describe("intrinsic clues", () => {
  it("reads gains from eating and from levels", () => {
    expect(resolveIntrinsicClue("You feel full of hot air.")).toEqual({ key: "cold", change: "gained" });
    expect(resolveIntrinsicClue("You feel a momentary chill.")).toEqual({ key: "fire", change: "gained" });
    expect(resolveIntrinsicClue("You feel cool!")).toEqual({ key: "fire", change: "gained" });
    expect(resolveIntrinsicClue("You feel in touch with the cosmos.")).toEqual({ key: "telepathy", change: "gained" });
    expect(resolveIntrinsicClue("Your health currently feels amplified!")).toEqual({ key: "shock", change: "gained" });
  });

  it("reads losses, and ignores other messages", () => {
    expect(resolveIntrinsicClue("You feel warmer.")).toEqual({ key: "fire", change: "lost" });
    expect(resolveIntrinsicClue("Your senses fail!")).toEqual({ key: "telepathy", change: "lost" });
    expect(resolveIntrinsicClue("You feel hungry.")).toBeNull();
    expect(resolveIntrinsicClue("You hit the jackal.")).toBeNull();
  });

  it("lets the latest clue of each intrinsic win", () => {
    const clues: IntrinsicClue[] = [
      { key: "fire", change: "gained", turn: 10, message: "" },
      { key: "cold", change: "gained", turn: 20, message: "" },
      { key: "fire", change: "lost", turn: 30, message: "" },
    ];
    expect(summarizeClues(clues)).toEqual([
      { key: "cold", likely: true, turn: 20 },
      { key: "fire", likely: false, turn: 30 },
    ]);
  });
});

function pricedScroll(unit: number, candidates: string[]): InventoryObject {
  return {
    objectClass: 9,
    priceId: { look: "ZELGO MER", unit, candidates, bases: [] },
  } as unknown as InventoryObject;
}

describe("price notes", () => {
  it("keeps only the types every price seen fits", () => {
    const first = mergePriceNote(undefined, pricedScroll(80, ["enchant armor", "remove curse", "teleportation"]), 100)!;
    expect(first.key).toBe("9:ZELGO MER");
    expect(first.units).toEqual([80]);
    const second = mergePriceNote(first, pricedScroll(107, ["remove curse", "fire"]), 200)!;
    expect(second.candidates).toEqual(["remove curse"]);
    expect(second.units).toEqual([80, 107]);
  });

  it("does nothing for objects without a price identification", () => {
    expect(mergePriceNote(undefined, { objectClass: 9, priceId: null } as unknown as InventoryObject, 1)).toBeNull();
  });
});

describe("core journal", () => {
  it("parses the shim's JSON", () => {
    const journal = parseCoreJournal(
      JSON.stringify({
        turn: 120,
        achievements: [{ id: 15 }, { id: 23, rank: "Stripling" }],
        conduct: { food: 0, killer: 3, blind: false },
        events: [{ turn: 1, flags: 0x4000, text: "Agent the lawful human Valkyrie entered the dungeon" }],
      }),
    )!;
    expect(journal.achievements).toEqual([{ id: 15, rank: null }, { id: 23, rank: "Stripling" }]);
    expect(journal.conduct.killer).toBe(3);
    expect(journal.conduct.food).toBe(0);
    expect(journal.events[0].turn).toBe(1);
  });

  it("refuses malformed input", () => {
    expect(parseCoreJournal("{")).toBeNull();
    expect(parseCoreJournal({ achievements: [] })).toBeNull();
  });
});

describe("first-time hints", () => {
  it("knows shops, locked doors and stoning", () => {
    expect(resolveMessageHint("Hello, Agent!  Welcome to Asidonhopo's general store!")?.id).toBe("shop");
    expect(resolveMessageHint("This door is locked.")?.id).toBe("locked-door");
    expect(resolveMessageHint("You are slowing down.")?.id).toBe("stoning");
    expect(resolveMessageHint("You kill the newt!")).toBeNull();
  });
});

describe("death recap", () => {
  it("takes the last turns' messages, oldest first, with their damage", () => {
    // The log is newest first.
    const messages = ["You die...", "The soldier ant bites!", "You hit the soldier ant.", "Long ago."];
    const turns = [500, 499, 498, 500 - RECAP_TURNS - 5];
    const damage = [null, { dealt: 0, taken: 7 }, { dealt: 4, taken: 0 }, null];
    const lines = collectRecapLines(messages, turns, damage);
    expect(lines.map((line) => line.text)).toEqual(["You hit the soldier ant.", "The soldier ant bites!", "You die..."]);
    expect(lines[1].taken).toBe(7);
    expect(lines[0].dealt).toBe(4);
  });
});
