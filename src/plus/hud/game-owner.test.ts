import { describe, expect, it } from "vitest";
import { gameOwnerKey, readOwnedStorage } from "./game-owner";

function memoryStorage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

describe("game owner keys", () => {
  it("waits for both the name and the game", () => {
    expect(gameOwnerKey(" Agnes ", 1234)).toBe("Agnes#1234");
    expect(gameOwnerKey("Agnes", null)).toBeNull();
    expect(gameOwnerKey("  ", 1234)).toBeNull();
  });

  it("moves data kept under the name alone to the first game that asks, once", () => {
    const storage = memoryStorage({ "p:Agnes": "old" });
    expect(readOwnedStorage(storage, "p:", "Agnes#1")).toBe("old");
    expect(storage.map.get("p:Agnes#1")).toBe("old");
    expect(storage.map.has("p:Agnes")).toBe(false);
    expect(readOwnedStorage(storage, "p:", "Agnes#2")).toBeNull(); // another game of the same name
    expect(readOwnedStorage(storage, "p:", "Agnes#1")).toBe("old");
  });
});
