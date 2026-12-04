import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Nh3dClientOptions } from "../../game/ui-types";
import { useI18n } from "../../i18n";
import type { SupportedLocale } from "../../i18n/core";
import { presentGameMessage } from "../../i18n/message-presentation";
import { configureCenterFeed, useCenterFeed, type CenterLine } from "./center-feed";
import { resolveConditionHelp } from "./condition-help";
import { plusStrings } from "../../ui/app/shared/translations";

/**
 * Polypiled: the centre feed (center-feed.ts) on screen. Newest line at the
 * bottom; the column grows upwards and never past the top lane under the
 * stats bar. When the column has no room for every line (a short screen, a
 * tall title card), the oldest plain lines are hidden first, so a banner
 * stays readable; "+N" under the lines counts everything not shown. The id
 * stays the old floating log's, which the game-over screen hides by
 * (app.scss).
 */
export function CenterFeed({ clientOptions }: { readonly clientOptions: Nh3dClientOptions }) {
  const { locale } = useI18n();
  const { lines, overflow } = useCenterFeed();
  useEffect(() => {
    configureCenterFeed({
      displayMs: clientOptions.liveMessageDisplayTimeMs,
      fadeMs: clientOptions.liveMessageFadeOutTimeMs,
      emphasis: clientOptions.hudMessageBanners,
      japanese: locale === "ja",
      measure: (text) => {
        const presented = presentGameMessage(text, locale);
        // A reference translation shows the original as well.
        return presented.text.length + (presented.isReferenceTranslation ? text.length : 0);
      },
    });
  }, [clientOptions.liveMessageDisplayTimeMs, clientOptions.liveMessageFadeOutTimeMs, clientOptions.hudMessageBanners, locale]);
  const hidden = useClipOldestPlainLines(lines);
  if (lines.length === 0) return null;
  const terminal = clientOptions.tilesetMode === "terminal";
  const notShown = overflow + hidden;
  return (
    <div
      id="floating-log-message-layer"
      className={`nh3d-center-feed${terminal ? " nh3d-floating-log-terminal" : ""}`}
      style={{ ["--floating-message-fade-duration-ms" as string]: `${clientOptions.liveMessageFadeOutTimeMs}ms` }}
    >
      {lines.map((line) => (
        <CenterFeedLine key={line.id} line={line} locale={locale} />
      ))}
      {notShown > 0 ? (
        <div className="nh3d-center-feed-overflow" title={plusStrings.hud.centerFeedRest}>
          +{notShown}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Hides (class is-clipped) the oldest plain lines, then the oldest banners,
 * until the column's content fits, never the newest banner; returns how
 * many are hidden.
 */
function useClipOldestPlainLines(lines: readonly CenterLine[]): number {
  const [hidden, setHidden] = useState(0);
  // Bumped when the column's height changes, to measure again.
  const [, setHeight] = useState(0);
  const observed = useRef<Element | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  // The "+N" marker sits outside the flow (app.scss), so what is hidden
  // depends on the lines and the column only, and this settles in one pass.
  useLayoutEffect(() => {
    const layer = document.getElementById("floating-log-message-layer");
    if (layer !== observed.current) {
      observer.current?.disconnect();
      observed.current = layer;
      if (layer && typeof ResizeObserver !== "undefined") {
        observer.current = new ResizeObserver((records) => {
          const height = Math.round(records[0]?.contentRect.height ?? 0);
          setHeight((previous) => (previous === height ? previous : height));
        });
        observer.current.observe(layer);
      }
    }
    if (!layer) {
      if (hidden !== 0) setHidden(0);
      return;
    }
    const containers = Array.from(layer.querySelectorAll<HTMLElement>(":scope > .floating-message-container"));
    for (const element of containers) element.classList.remove("is-clipped");
    const order = [
      ...containers.filter((element) => element.dataset.important !== "true"),
      ...containers.filter((element) => element.dataset.important === "true"),
    ];
    // Whatever happens, keep the newest banner, or the newest line if there is none.
    const keep = [...containers].reverse().find((element) => element.dataset.important === "true") ?? containers[containers.length - 1];
    let count = 0;
    while (layer.scrollHeight > layer.clientHeight + 1 && count < order.length - 1) {
      const next = order.find((element) => !element.classList.contains("is-clipped") && element !== keep);
      if (!next) break;
      next.classList.add("is-clipped");
      count += 1;
    }
    if (count !== hidden) setHidden(count);
  });
  useEffect(() => () => observer.current?.disconnect(), []);
  return hidden;
}

export function CenterFeedLine({ line, locale }: { readonly line: CenterLine; readonly locale: SupportedLocale }) {
  const presented = presentGameMessage(line.text, locale);
  const important = line.important;
  const help = important?.condition ? resolveConditionHelp(important.condition) : null;
  const cure = help ? (locale === "ja" ? help.ja.cure : help.en.cure) : "";
  const className = [
    "floating-message-text",
    important ? `nh3d-center-feed-banner is-${important.kind}` : "",
    line.leaving ? "is-leaving" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="floating-message-container" data-important={important ? "true" : undefined} role={important ? "alert" : undefined}>
      <div className={className}>
        {important ? (
          <span className="nh3d-center-feed-icon" aria-hidden="true">
            {important.icon}
          </span>
        ) : null}
        <span className="nh3d-center-feed-text">
          {presented.text}
          {presented.isReferenceTranslation ? <span>（参考訳）</span> : null}
        </span>
        {cure ? <span className="nh3d-center-feed-cure">{cure}</span> : null}
      </div>
    </div>
  );
}
