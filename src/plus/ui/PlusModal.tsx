import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { registerPlusModal } from "../../state/plus-modals";
import "./plus-modal.css";

/**
 * Polypiled: the frame for the client's own dialogs (adventure log, dungeon
 * overview, map notes). It
 * - registers with the modal registry, so the engine keeps keys, wheel,
 *   gamepad and pointer lock away from the game while it is open;
 * - sits on the shared dialog layer, above the game's own dialogs, so one
 *   opened from the character sheet comes out on top;
 * - moves focus into the dialog, keeps Tab inside it and gives focus back
 *   to the opener when it closes;
 * - closes on Escape (the gamepad's cancel sends Escape too) and on a click
 *   on the backdrop.
 * The gamepad finds it through `data-nh3d-modal` (controller-dialogs.ts).
 */
export interface PlusModalProps {
  /** Registry key; one per kind of dialog. */
  readonly id: string;
  readonly label: string;
  readonly onClose: () => void;
  /**
   * Escape inside a text field closes the dialog (a one-field dialog).
   * Otherwise the first Escape only leaves the field.
   */
  readonly escapeClosesFromFields?: boolean;
  readonly children: ReactNode;
}

const FOCUSABLE = [
  "button:not(:disabled)",
  "a[href]",
  "input:not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function isField(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && (element.tagName === "INPUT" || element.tagName === "TEXTAREA" || element.tagName === "SELECT" || element.isContentEditable);
}

function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((element) => element.getClientRects().length > 0);
}

export function PlusModal({ id, label, onClose, escapeClosesFromFields = false, children }: PlusModalProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => registerPlusModal(id), [id]);

  // Focus in on open, back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      const root = backdropRef.current;
      if (!root || root.contains(document.activeElement)) return; // an autoFocus field won
      focusableIn(root)[0]?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      // Back into the dialog it was opened from. Opened from the HUD or the
      // map, focus leaves altogether: the game drops keys aimed at a button.
      if (opener?.isConnected && opener.closest(".nh3d-dialog, [role='dialog']")) {
        opener.focus({ preventScroll: true });
      } else if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
        document.activeElement.blur();
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const root = backdropRef.current;
      if (!root || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      const inField = isField(target) && root.contains(target);
      if (event.key === "Escape") {
        // Nothing else (the pause menu above all) may take this Escape.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (inField && !escapeClosesFromFields) {
          (target as HTMLElement).blur();
          root.querySelector<HTMLElement>("[role='dialog']")?.focus({ preventScroll: true });
          return;
        }
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab") {
        const items = focusableIn(root);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !root.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !root.contains(active))) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      // Text fields get their keys; nothing else on the page does.
      if (!inField) event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [escapeClosesFromFields]);

  return createPortal(
    <div
      ref={backdropRef}
      className="nh3d-plus-modal-backdrop"
      data-nh3d-modal={id}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div className="nh3d-plus-modal" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
