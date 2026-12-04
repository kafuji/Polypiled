import { useCallback, useRef } from "react";
import { trackElementEdge } from "../../../game/helpers/track-element-edge";

/**
 * Polypiled: a ref callback that publishes one edge of the element it is
 * attached to as a CSS variable on the document root (trackElementEdge),
 * for as long as the element is mounted.
 */
export function useTrackedEdge(
  cssVariable: string,
  measure: (rect: DOMRect) => number | null,
): (element: HTMLElement | null) => void {
  const untrack = useRef<(() => void) | null>(null);
  const measureRef = useRef(measure);
  measureRef.current = measure;
  return useCallback(
    (element: HTMLElement | null) => {
      untrack.current?.();
      untrack.current = element ? trackElementEdge(element, cssVariable, (rect) => measureRef.current(rect)) : null;
    },
    [cssVariable],
  );
}

/** How far the element's top edge is from the bottom of the window. */
export const topInsetFromBottom = (rect: DOMRect): number => window.innerHeight - rect.top;
