import { holdFrames } from "./hud-bus";

/**
 * Polypiled: impact feel. A big blow or a kill holds the frame for a moment
 * (hit-stop, in the engine's frame loop) and shakes the view (a CSS
 * transform on the canvas root, so the camera itself is never touched).
 */

export type ImpactStrength = "light" | "heavy" | "kill" | "hurt";

const killMessage = /^you (?:kill|destroy)\b/i;

export function isKillMessage(text: string): boolean {
  return killMessage.test(String(text || "").trim());
}

/** How strong a blow feels, from the damage and the hero's maximum HP. */
export function resolveDamageImpact(kind: "dealt" | "taken", amount: number, maxHp: number): ImpactStrength | null {
  if (kind === "dealt") {
    if (amount >= 20) return "heavy";
    if (amount >= 10) return "light";
    return null;
  }
  const threshold = Math.max(5, Math.ceil(Math.max(1, maxHp) * 0.2));
  return amount >= threshold ? "hurt" : null;
}

const holdMs: Record<ImpactStrength, number> = { light: 45, heavy: 80, kill: 95, hurt: 0 };
const shakeClass: Record<ImpactStrength, string> = {
  light: "nh3d-impact-shake-light",
  heavy: "nh3d-impact-shake-heavy",
  kill: "nh3d-impact-shake-heavy",
  hurt: "nh3d-impact-shake-hurt",
};

let lastImpactAt = 0;

export function playImpact(strength: ImpactStrength): void {
  const now = performance.now();
  if (now - lastImpactAt < 160) return;
  lastImpactAt = now;
  if (holdMs[strength] > 0) holdFrames(holdMs[strength]);
  const root = document.querySelector<HTMLElement>(".nh3d-canvas-root");
  if (!root) return;
  for (const name of Object.values(shakeClass)) root.classList.remove(name);
  // Restart the animation after the hit-stop.
  window.setTimeout(() => {
    void root.offsetWidth;
    root.classList.add(shakeClass[strength]);
    window.setTimeout(() => root.classList.remove(shakeClass[strength]), 420);
  }, holdMs[strength]);
}
