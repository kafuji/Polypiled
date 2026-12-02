// @ts-nocheck
// Legacy dynamic WASM integration; dependency membership is checked by assembly.

import type { RuntimeMapCallbacks } from "../world/map-callbacks";
import type { RuntimeCoordinator } from "../runtime-coordinator";

export interface RuntimeKeyboardInputDependencies {
  readonly coordinator: Pick<
    RuntimeCoordinator,
    "emit"
    | "eventHandler"
  >;
  readonly mapCallbacks: Pick<
    RuntimeMapCallbacks,
    "playerPosition"
  >;
}

/** Key encoding (the core always uses the number pad layout) and
 * movement-target resolution. */
export class RuntimeKeyboardInput {
  declare metaInputPrefix: string;
  declare ctrlInputPrefix: string;

  constructor(private readonly deps: RuntimeKeyboardInputDependencies) {
    this.metaInputPrefix = "__META__:";
    this.ctrlInputPrefix = "__CTRL__:";
  }

  normalizeInputKey(input) {
    if (input === "\r" || input === "\n") {
      return "Enter";
    }
    return input;
  }

  // Helper method for key processing
  processKey(key) {
    if (
      key === " " ||
      key === "Space" ||
      key === "Spacebar" ||
      key === "." ||
      key === "Period" ||
      key === "Decimal" ||
      key === "NumpadDecimal"
    ) {
      return ".".charCodeAt(0);
    }

    // Directional keys become the core's number pad digits.
    if (key === "ArrowLeft")
      return "4".charCodeAt(0);
    if (key === "ArrowRight")
      return "6".charCodeAt(0);
    if (key === "ArrowUp")
      return "8".charCodeAt(0);
    if (key === "ArrowDown")
      return "2".charCodeAt(0);
    if (key === "Numpad1")
      return "1".charCodeAt(0);
    if (key === "Numpad2")
      return "2".charCodeAt(0);
    if (key === "Numpad3")
      return "3".charCodeAt(0);
    if (key === "Numpad4")
      return "4".charCodeAt(0);
    if (key === "Numpad5")
      return "5".charCodeAt(0);
    if (key === "Numpad6")
      return "6".charCodeAt(0);
    if (key === "Numpad7")
      return "7".charCodeAt(0);
    if (key === "Numpad8")
      return "8".charCodeAt(0);
    if (key === "Numpad9")
      return "9".charCodeAt(0);
    if (key === "Enter") return 13;
    if (key === "Escape") return 27;
    if (key.length > 0) return key.charCodeAt(0);
    return 0; // Default for empty/unknown input
  }

  isMetaInput(key) {
    return (
      typeof key === "string" &&
      key.startsWith(this.metaInputPrefix) &&
      key.length > this.metaInputPrefix.length
    );
  }

  isCtrlInput(key) {
    return (
      typeof key === "string" &&
      key.startsWith(this.ctrlInputPrefix) &&
      key.length > this.ctrlInputPrefix.length
    );
  }

  isDirectionalMovementInput(input) {
    if (typeof input !== "string" || input.length === 0) {
      return false;
    }

    if (input.length === 1) {
      return /^[1-46-9]$/.test(input);
    }

    return (
      input === "ArrowLeft" ||
      input === "ArrowRight" ||
      input === "ArrowUp" ||
      input === "ArrowDown" ||
      input === "Home" ||
      input === "End" ||
      input === "PageUp" ||
      input === "PageDown" ||
      input === "Numpad1" ||
      input === "Numpad2" ||
      input === "Numpad3" ||
      input === "Numpad4" ||
      input === "Numpad6" ||
      input === "Numpad7" ||
      input === "Numpad8" ||
      input === "Numpad9"
    );
  }

  resolveMovementTargetPositionFromInput(input) {
    const normalized = this.normalizeInputKey(input);
    const originX = Number(this.deps.mapCallbacks.playerPosition?.x);
    const originY = Number(this.deps.mapCallbacks.playerPosition?.y);
    if (!Number.isFinite(originX) || !Number.isFinite(originY)) {
      return null;
    }

    let deltaX = 0;
    let deltaY = 0;
    switch (normalized) {
      case "h":
      case "H":
      case "ArrowLeft":
      case "Numpad4":
      case "4":
        deltaX = -1;
        break;
      case "l":
      case "L":
      case "ArrowRight":
      case "Numpad6":
      case "6":
        deltaX = 1;
        break;
      case "k":
      case "K":
      case "ArrowUp":
      case "Numpad8":
      case "8":
        deltaY = -1;
        break;
      case "j":
      case "J":
      case "ArrowDown":
      case "Numpad2":
      case "2":
        deltaY = 1;
        break;
      case "y":
      case "Y":
      case "Home":
      case "Numpad7":
      case "7":
        deltaX = -1;
        deltaY = -1;
        break;
      case "u":
      case "U":
      case "PageUp":
      case "Numpad9":
      case "9":
        deltaX = 1;
        deltaY = -1;
        break;
      case "b":
      case "B":
      case "End":
      case "Numpad1":
      case "1":
        deltaX = -1;
        deltaY = 1;
        break;
      case "n":
      case "N":
      case "PageDown":
      case "Numpad3":
      case "3":
        deltaX = 1;
        deltaY = 1;
        break;
      default:
        return null;
    }

    return {
      x: Math.trunc(originX) + deltaX,
      y: Math.trunc(originY) + deltaY,
    };
  }

  /** The core no longer changes its key layout; nothing to follow. */
  handleShimNumberPad() {
    return 0;
  }
}
