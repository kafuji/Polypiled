/**
 * Polypiled: what the dungeon atlas and the adventure log are kept under in
 * localStorage. The hero's name alone mixed up two games of the same name;
 * the game's start time (the core's ubirthday, inventory-state.ts gameId)
 * tells them apart.
 */

/** "<name>#<gameId>", or null until both are known. */
export function gameOwnerKey(name: string, gameId: number | null): string | null {
  const trimmed = name.trim();
  return trimmed && gameId !== null ? `${trimmed}#${gameId}` : null;
}

/**
 * The stored text for `owner` under `prefix`. Data kept under the name
 * alone (before game IDs) is moved to the first game that asks for it, so
 * it is not handed to another game of the same name.
 */
export function readOwnedStorage(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">, prefix: string, owner: string): string | null {
  const raw = storage.getItem(prefix + owner);
  if (raw) return raw;
  const hash = owner.lastIndexOf("#");
  if (hash <= 0) return null;
  const legacyKey = prefix + owner.slice(0, hash);
  const legacy = storage.getItem(legacyKey);
  if (!legacy) return null;
  try {
    storage.setItem(prefix + owner, legacy);
    storage.removeItem(legacyKey);
  } catch {
    // Storage full or blocked: the data is still used this time.
  }
  return legacy;
}
