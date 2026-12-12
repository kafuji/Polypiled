import { describe, expect, it } from "vitest";
import { resolveNh3dMessageLogSoundEffectKeys, resolveNh3dBundledBuiltinSoundPath } from "./sound-pack-storage";
import { nh3dSynthSoundKeys, playNh3dSynthSound } from "./status-effect-synth";

describe("event sound triggers", () => {
  it.each([
    ["The gas spore explodes!", "explosion"],
    ["The bolt of fire hits the jackal!", "zap-ray"],
    ["The magic missile bounces!", "zap-ray"],
    ["You wrest one last charge from the worn-out wand.", "wand-fizzle"],
    ["The bottle crashes on the jackal's head and breaks into shards.", "potion-shatter"],
    ["As you read the scroll, it disappears.", "scroll-read"],
    ["A trap door opens up under you!", "trap-triggered"],
    ["An arrow shoots out at you!", "trap-triggered"],
    ["You feel a wrenching sensation.", "teleport"],
    ["You begin praying to Odin.", "prayer"],
    ["\"Hello, Agent!  Welcome to Asidonhopo's general store!\"", "shop-bell"],
    ["The door resists!", "door-resists"],
    ["This door is locked.", "door-resists"],
    ["You try to move the boulder, but in vain.", "boulder-blocked"],
    ["You don't find anything.", "searching"],
    ["You find a bear trap.", "searching"],
    ["You reveal a hidden monster!", "searching"],
    ["The magical energy is released!", "magic-cast"],
    ["You fail to cast the spell correctly.", "magic-cast"],
    ["You sense the presence of monsters.", "magic-cast"],
    ["You feel much better.", "magic-heal"],
    ["Your wounds heal.", "magic-heal"],
    ["You speed up.", "magic-buff"],
    ["You feel protected.", "magic-buff"],
    ["The hill orc resists.", "magic-resist"],
    ["You are unaffected!", "magic-resist"],
    ["You are now wearing a +1 elven mithril-coat.", "equip-item"],
    ["You wield a long sword in your bare hands.", "equip-item"],
    ["You finish taking off your helmet.", "equip-item"],
    ["You succeed in disarming the trap.  The chest is still locked.", "unlock"],
  ])("%s -> %s", (message, key) => {
    expect(resolveNh3dMessageLogSoundEffectKeys(message)).toContain(key);
  });

  it("does not fire on unrelated messages", () => {
    for (const message of ["You hit the jackal!", "You see here a scroll labeled FOO.", "The door opens."]) {
      const keys = resolveNh3dMessageLogSoundEffectKeys(message);
      for (const key of ["explosion", "zap-ray", "potion-shatter", "scroll-read", "trap-triggered", "teleport", "shop-bell", "magic-resist", "equip-item"]) {
        expect(keys).not.toContain(key);
      }
    }
    expect(resolveNh3dMessageLogSoundEffectKeys("The door resists!")).not.toContain("magic-resist");
    expect(resolveNh3dMessageLogSoundEffectKeys("You are already wearing that!")).not.toContain("equip-item");
  });

  it("maps every synth key to a builtin synth source", () => {
    for (const key of nh3dSynthSoundKeys) {
      expect(resolveNh3dBundledBuiltinSoundPath(key)).toBe(`synth:${key}`);
    }
  });

  it("synthesizes every event voice on an offline context", () => {
    if (typeof OfflineAudioContext === "undefined") return; // node test env
    const ctx = new OfflineAudioContext(1, 44100, 44100);
    for (const key of nh3dSynthSoundKeys) {
      expect(playNh3dSynthSound(ctx, key, 0.5)).toBeGreaterThan(0);
    }
  });
});
