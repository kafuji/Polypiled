import { describe, expect, it } from "vitest";
import { resolveAmbience } from "./procedural-ambience";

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
