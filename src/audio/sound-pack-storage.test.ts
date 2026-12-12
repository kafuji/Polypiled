import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";

// Keep records across module reloads, as IndexedDB does across app launches.
// This storage double exercises the public storage API and its ZIP import path;
// it does not model browser transaction scheduling or rollback.
function installPersistentDatabase() {
  const stores = new Map<string, Map<string, unknown>>();
  const keyPaths = new Map<string, string>();
  const request = (result: unknown) => {
    const pending = { result, onsuccess: null as null | (() => void) };
    queueMicrotask(() => pending.onsuccess?.());
    return pending;
  };
  const database = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore(name: string, options: { keyPath: string }) {
      stores.set(name, new Map());
      keyPaths.set(name, options.keyPath);
    },
    close() {},
    transaction() {
      return {
        set oncomplete(callback: () => void) { queueMicrotask(callback); },
        objectStore(name: string) {
          const store = stores.get(name)!;
          return {
            get: (key: string) => request(structuredClone(store.get(key))),
            getAll: () => request(structuredClone([...store.values()])),
            put(value: Record<string, unknown>) {
              const key = String(value[keyPaths.get(name)!]);
              store.set(key, structuredClone(value));
              return request(key);
            },
            delete(key: string) { store.delete(key); return request(undefined); },
          };
        },
      };
    },
  };
  vi.stubGlobal("indexedDB", {
    open() {
      const pending = {
        result: database,
        onupgradeneeded: null as null | (() => void),
        onsuccess: null as null | (() => void),
      };
      queueMicrotask(() => {
        pending.onupgradeneeded?.();
        pending.onsuccess?.();
      });
      return pending;
    },
  });
}

function packArchive(name: string, volume = 0.25): Blob {
  const bytes = zipSync({
    "manifest.json": strToU8(JSON.stringify({
      schema: "nh3d-soundpack",
      version: 2,
      pack: { name, sounds: [{ key: "player-walk", volume, enabled: true }] },
    })),
  });
  return new Blob([new Uint8Array(bytes)], { type: "application/zip" });
}

beforeEach(() => {
  vi.resetModules();
  installPersistentDatabase();
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    blob: async () => packArchive("Default"),
  })));
});

afterEach(() => { vi.unstubAllGlobals(); });

describe("sound pack selection across app restarts", () => {
  it("keeps the selected custom pack while refreshing the bundled default on reload", async () => {
    const firstLaunch = await import("./sound-pack-storage");
    await firstLaunch.loadNh3dSoundPackStateFromIndexedDb();
    const custom = await firstLaunch.createNh3dSoundPack("My sounds");
    await firstLaunch.setActiveNh3dSoundPackId(firstLaunch.nh3dDefaultSoundPackId);
    await firstLaunch.setActiveNh3dSoundPackId(custom.id);

    vi.mocked(fetch).mockResolvedValue({
      ok: true, blob: async () => packArchive("Updated Default", 0.75),
    } as Response);
    vi.resetModules();
    const nextLaunch = await import("./sound-pack-storage");
    const state = await nextLaunch.loadNh3dSoundPackStateFromIndexedDb();
    expect(state.activePackId).toBe(custom.id);
    expect(state.packs.find(pack => pack.id === custom.id)).toEqual(custom);
    expect(state.packs.find(pack => pack.isDefault)?.sounds["player-walk"].volume).toBe(0.75);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("selects the default for first launch and when the selected pack was deleted", async () => {
    const storage = await import("./sound-pack-storage");
    expect((await storage.loadNh3dSoundPackStateFromIndexedDb()).activePackId)
      .toBe(storage.nh3dDefaultSoundPackId);
    const custom = await storage.createNh3dSoundPack("Temporary sounds");
    await storage.deleteNh3dSoundPackFromIndexedDb(custom.id);
    vi.resetModules();
    const nextLaunch = await import("./sound-pack-storage");
    expect((await nextLaunch.loadNh3dSoundPackStateFromIndexedDb()).activePackId)
      .toBe(nextLaunch.nh3dDefaultSoundPackId);
  });

  it("still activates an explicitly imported custom pack", async () => {
    const storage = await import("./sound-pack-storage");
    await storage.loadNh3dSoundPackStateFromIndexedDb();
    const imported = await storage.importNh3dSoundPackFromZip(packArchive("Imported sounds"));
    expect((await storage.loadNh3dSoundPackStateFromIndexedDb()).activePackId).toBe(imported.id);
  });

  it("preserves bundled audio files and variations when saving volume edits on the Default pack", async () => {
    const richZip = zipSync({
      "sounds/hit/base/hit1.mp3": new Uint8Array([1, 2, 3, 4]),
      "sounds/hit/hit-var-2/hit2.mp3": new Uint8Array([5, 6, 7, 8]),
      "manifest.json": strToU8(JSON.stringify({
        schema: "nh3d-soundpack",
        version: 2,
        pack: {
          name: "Default",
          isDefault: true,
          sounds: [{
            key: "hit",
            enabled: true,
            volume: 0.9,
            fileName: "hit1.mp3",
            mimeType: "audio/mpeg",
            source: "user",
            archivePath: "sounds/hit/base/hit1.mp3",
            variations: [{
              id: "hit-var-2",
              enabled: true,
              volume: 0.8,
              fileName: "hit2.mp3",
              mimeType: "audio/mpeg",
              source: "user",
              archivePath: "sounds/hit/hit-var-2/hit2.mp3",
            }],
          }],
        },
      })),
    });
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      blob: async () => new Blob([new Uint8Array(richZip)], { type: "application/zip" }),
    } as Response);

    const storage = await import("./sound-pack-storage");
    const initial = await storage.loadNh3dSoundPackStateFromIndexedDb();
    const defaultPack = initial.packs.find((pack) => pack.isDefault)!;
    expect(defaultPack.sounds.hit.variations).toHaveLength(1);

    const edited = storage.cloneNh3dSoundPack(defaultPack);
    edited.sounds.hit.volume = 0.4;
    edited.sounds.hit.variations[0]!.volume = 0.35;
    const saved = await storage.saveNh3dSoundPackToIndexedDb(edited);

    expect(saved.sounds.hit.volume).toBe(0.4);
    expect(saved.sounds.hit.source).toBe("user");
    expect(saved.sounds.hit.variations).toHaveLength(1);
    expect(saved.sounds.hit.variations[0]!.volume).toBe(0.35);
    expect(await storage.loadStoredNh3dSoundBlob(saved.sounds.hit.path)).not.toBeNull();
    expect(await storage.loadStoredNh3dSoundBlob(saved.sounds.hit.variations[0]!.path)).not.toBeNull();
  });

  it("ships a valid Default.soundpack.zip covering every defined sound key with decodable audio", async () => {
    const zipBytes = fs.readFileSync(
      path.resolve(process.cwd(), "public/soundpacks/Default.soundpack.zip"),
    );
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      blob: async () => new Blob([new Uint8Array(zipBytes)], { type: "application/zip" }),
    } as Response);

    const storage = await import("./sound-pack-storage");
    const state = await storage.loadNh3dSoundPackStateFromIndexedDb();
    const defaultPack = state.packs.find((pack) => pack.isDefault)!;
    expect(defaultPack).toBeDefined();

    for (const definition of storage.nh3dSoundEffectDefinitions) {
      const sound = defaultPack.sounds[definition.key];
      expect(sound, `missing assignment for ${definition.key}`).toBeDefined();
      expect(sound.enabled, `${definition.key} should be enabled`).toBe(true);
      expect(sound.source, `${definition.key} should have bundled audio`).toBe("user");
      const baseBlob = await storage.loadStoredNh3dSoundBlob(sound.path);
      expect(baseBlob?.size ?? 0, `${definition.key} base blob empty`).toBeGreaterThan(1000);
      for (const variation of sound.variations) {
        expect(variation.enabled).toBe(true);
        const varBlob = await storage.loadStoredNh3dSoundBlob(variation.path);
        expect(varBlob?.size ?? 0, `${variation.id} blob empty`).toBeGreaterThan(1000);
      }
    }
  });
});
