import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PlayerStatusBadge } from "../../ui/app/status/conditions";
import { useI18n } from "../../i18n";
import { translateStatusBadgeLabel } from "../../i18n/status-text";
import { resolveConditionHelp } from "./condition-help";
import { plusStrings } from "../../ui/app/shared/translations";
import "./hud.css";

/**
 * Polypiled: a status badge with an icon; pointing at it, focusing it or
 * tapping it explains the condition and how it is commonly cured. A tap
 * keeps the explanation up until the next tap anywhere, and does not open
 * the character sheet the stats bar opens on a click. A badge pops when it
 * first appears (CSS animation on mount).
 */
export function StatusBadge({ status }: { status: PlayerStatusBadge }) {
  const { locale } = useI18n();
  const help = resolveConditionHelp(status.key);
  const [open, setOpen] = useState<{ anchor: DOMRect; pinned: boolean } | null>(null);
  const badge = useRef<HTMLSpanElement | null>(null);
  const text = help ? (locale === "ja" ? help.ja : help.en) : null;
  const pinned = open?.pinned ?? false;
  // A pinned explanation closes on the next press anywhere else.
  useEffect(() => {
    if (!pinned) return;
    const close = (event: PointerEvent): void => {
      if (!badge.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [pinned]);
  const show = (pin: boolean): void => {
    if (badge.current) setOpen({ anchor: badge.current.getBoundingClientRect(), pinned: pin });
  };
  const label = translateStatusBadgeLabel(status.label, locale);
  return (
    <span
      ref={badge}
      className={`nh3d-stats-status-badge is-${status.severity} nh3d-hud-badge`}
      tabIndex={text ? 0 : undefined}
      role={text ? "button" : undefined}
      aria-expanded={text ? open !== null : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse" && !pinned) show(false);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && !pinned) setOpen(null);
      }}
      onFocus={() => {
        if (text && !open) show(false);
      }}
      onBlur={() => {
        if (!pinned) setOpen(null);
      }}
      onClick={(event) => {
        if (!text) return;
        event.stopPropagation();
        if (pinned) setOpen(null);
        else show(true);
      }}
      onKeyDown={(event) => {
        if (!text) return;
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(null);
        } else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          if (pinned) setOpen(null);
          else show(true);
        }
      }}
    >
      {help ? <span className="nh3d-hud-badge-icon" aria-hidden="true">{help.icon}</span> : null}
      {label}
      {open && text
        ? createPortal(
          <div
            className={`nh3d-hud-badge-help is-${status.severity}`}
            role="tooltip"
            style={{
              left: Math.max(8, Math.min(open.anchor.left, window.innerWidth - 300)),
              top: open.anchor.bottom + 6,
            }}
          >
            <div className="nh3d-hud-badge-help-title">
              {help?.icon} {label}
            </div>
            <div>{text.what}</div>
            {text.cure ? (
              <div className="nh3d-hud-badge-help-cure">
                {plusStrings.hud.badgeCure}
                {text.cure}
              </div>
            ) : null}
          </div>,
          document.body,
        )
        : null}
    </span>
  );
}
