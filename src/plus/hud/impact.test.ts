import { describe, expect, it } from "vitest";
import { resolveKillImpact } from "./impact";

describe("resolveKillImpact", () => {
  it("scales the kill with the last blow", () => {
    expect(resolveKillImpact(0)).toBe("small-kill");
    expect(resolveKillImpact(7)).toBe("small-kill");
    expect(resolveKillImpact(8)).toBe("light");
    expect(resolveKillImpact(19)).toBe("light");
    expect(resolveKillImpact(20)).toBe("kill");
  });
});
