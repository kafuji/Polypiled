import { afterEach, describe, expect, it, vi } from "vitest";
import {
  playGroundStep,
  preloadPlaceAudioAssets,
  resolveAmbience,
} from "./procedural-ambience";

describe("resolveAmbience", () => {
  it.each([
    ["You hear bubbling water.", "fountain"],
    ["You hear a slow drip.", "sink"],
    ["You hear the tones of courtly conversation.", "court"],
    ["You hear someone counting money.", "vault"],
    ["You hear a low buzzing.", "beehive"],
    ["You hear a sound reminiscent of an elephant stepping on a peanut.", "zoo"],
    ["You hear blades being honed.", "barracks"],
    ["You hear mosquitoes!", "swamp"],
    ["You hear a strange wind.", "oracle"],
    ["You hear someone cursing shoplifters.", "shop"],
  ])("%s -> %s", (text, kind) => {
    expect(resolveAmbience(text)).toBe(kind);
  });

  it("ignores other sounds", () => {
    expect(resolveAmbience("You hear some noises in the distance.")).toBeNull();
    expect(resolveAmbience("You hear the footsteps of a guard on patrol.")).toBe("vault");
    expect(resolveAmbience("The kitten bites!")).toBeNull();
  });
});

describe("place audio asset loading and procedural fallback", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("plays preloaded footstep buffers with pitch variation when available", async () => {
    const started: Array<{ buffer: unknown; rate: number }> = [];
    const fakeBuffer = { duration: 0.3, sampleRate: 44100 } as AudioBuffer;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(8),
      })),
    );
    const fakeContext = {
      currentTime: 0,
      sampleRate: 44100,
      destination: {},
      decodeAudioData: vi.fn(async () => fakeBuffer),
      createBufferSource() {
        const node = {
          buffer: null as unknown,
          playbackRate: { value: 1 },
          onended: null as null | (() => void),
          connect: vi.fn(() => node),
          disconnect: vi.fn(),
          start: vi.fn(() => {
            started.push({ buffer: node.buffer, rate: node.playbackRate.value });
          }),
          stop: vi.fn(),
        };
        return node;
      },
      createGain() {
        const g = {
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(() => g),
          disconnect: vi.fn(),
        };
        return g;
      },
    } as unknown as AudioContext;

    await preloadPlaceAudioAssets(fakeContext);
    playGroundStep(fakeContext, "stone", 0.4);
    expect(started).toHaveLength(1);
    expect(started[0]!.buffer).toBe(fakeBuffer);
    expect(started[0]!.rate).toBeGreaterThanOrEqual(0.92);
    expect(started[0]!.rate).toBeLessThanOrEqual(1.08);
  });
});
