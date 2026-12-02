import { useState } from "react";
import { createPortal } from "react-dom";
import type { PlayerStatusBadge } from "../../ui/app/status/conditions";
import { useI18n } from "../../i18n";
import { translateStatusBadgeLabel } from "../../i18n/status-text";
import { resolveConditionHelp } from "./condition-help";
import "./hud.css";

/**
 * Polypiled: a status badge with an icon; hovering it explains the condition
 * and how it is commonly cured. A badge pops when it first appears (CSS
 * animation on mount).
 */
export function StatusBadge({ status }: { status: PlayerStatusBadge }) {
  const { locale } = useI18n();
  const help = resolveConditionHelp(status.key);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const text = help ? (locale === "ja" ? help.ja : help.en) : null;
  return (
    <span
      className={`nh3d-stats-status-badge is-${status.severity} nh3d-hud-badge`}
      onMouseEnter={(event) => setAnchor(event.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setAnchor(null)}
    >
      {help ? <span className="nh3d-hud-badge-icon" aria-hidden="true">{help.icon}</span> : null}
      {translateStatusBadgeLabel(status.label, locale)}
      {anchor && text
        ? createPortal(
          <div
            className={`nh3d-hud-badge-help is-${status.severity}`}
            style={{
              left: Math.min(Math.max(8, anchor.left), window.innerWidth - 300),
              top: anchor.bottom + 6,
            }}
          >
            <div className="nh3d-hud-badge-help-title">
              {help?.icon} {translateStatusBadgeLabel(status.label, locale)}
            </div>
            <div>{text.what}</div>
            {text.cure ? (
              <div className="nh3d-hud-badge-help-cure">
                {locale === "ja" ? "対処: " : "What helps: "}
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
