/**
 * Polypiled: publishes one measurement of an element as a CSS variable on
 * the document root, kept current while the element changes size or the
 * window does. HUD layout reads these instead of guessing pixel offsets
 * (for example --nh3d-minimap-bottom, --nh3d-floor-panel-top-inset).
 *
 * `measure` returns pixels, or null when the element takes no room (hidden):
 * the variable is then removed and its :root default applies.
 */
export function trackElementEdge(
  element: HTMLElement,
  cssVariable: string,
  measure: (rect: DOMRect) => number | null,
): () => void {
  if (typeof window === "undefined") return () => {};
  const root = document.documentElement;
  let last: string | null = null;
  const publish = (): void => {
    const rect = element.getBoundingClientRect();
    const value = element.isConnected && rect.width > 0 && rect.height > 0 ? measure(rect) : null;
    const next = value === null ? null : `${Math.round(value)}px`;
    if (next === last) return;
    last = next;
    if (next === null) root.style.removeProperty(cssVariable);
    else root.style.setProperty(cssVariable, next);
  };
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(publish) : null;
  observer?.observe(element);
  window.addEventListener("resize", publish);
  publish();
  return () => {
    observer?.disconnect();
    window.removeEventListener("resize", publish);
    root.style.removeProperty(cssVariable);
  };
}
