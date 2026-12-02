import { describe, expect, it } from "vitest";
import { encodeInventoryOperation, isInventoryOperationRequest } from "./inventory-operation";

describe("pickrules", () => {
  it("encodes options, classes and exceptions as hex", () => {
    const request = encodeInventoryOperation({
      op: "pickrules",
      on: true,
      thrown: false,
      types: '$?!"x',
      maxWeight: 50,
      exceptions: ["<dagger", ">corpse", "bad line", '<has "quote'],
    });
    expect(request).toBe(`pickrules:10w50:${hex('$?!"')}:${hex("<dagger\n>corpse")}`);
    expect(isInventoryOperationRequest(request!)).toBe(true);
  });

  it("allows empty classes and exceptions", () => {
    const request = encodeInventoryOperation({ op: "pickrules", on: false, thrown: true, types: "", maxWeight: 0, exceptions: [] });
    expect(request).toBe("pickrules:01w0::");
    expect(isInventoryOperationRequest(request!)).toBe(true);
  });

  it("rejects malformed requests", () => {
    expect(isInventoryOperationRequest("pickrules:10w5:zz:")).toBe(false);
    expect(isInventoryOperationRequest("pickrules:1w5::")).toBe(false);
  });
});

function hex(text: string): string {
  return Array.from(new TextEncoder().encode(text), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
