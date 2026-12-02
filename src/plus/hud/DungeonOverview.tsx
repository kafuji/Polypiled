import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n";
import { KnowledgeTerrain, isWallTerrain } from "../../runtime/knowledge";
import { resolveLevelTitle } from "./level-titles";
import {
  ATLAS_COLUMNS,
  ATLAS_FEATURES,
  ATLAS_ROWS,
  addAtlasNote,
  featuresOf,
  removeAtlasNote,
  setOverviewOpen,
  useAtlasStore,
  type AtlasLevel,
} from "./level-atlas";

/**
 * Polypiled: the dungeon overview (1-d) and map notes (1-e). Every level the
 * hero has been on, grouped by branch, with the features found there; pick
 * one to see its remembered map, click a square to pin or remove a note.
 */

type Branch = "dungeon" | "mines" | "sokoban" | "quest" | "gehennom" | "endgame";

const branchOrder: readonly Branch[] = ["dungeon", "mines", "sokoban", "quest", "gehennom", "endgame"];
const branchNames: Record<Branch, [string, string]> = {
  dungeon: ["The Dungeons of Doom", "運命の迷宮"],
  mines: ["The Gnomish Mines", "ノームの鉱山"],
  sokoban: ["Sokoban", "倉庫番"],
  quest: ["The Quest", "クエスト"],
  gehennom: ["Gehennom", "ゲヘナ"],
  endgame: ["The Elemental Planes", "精霊界"],
};

function branchOf(level: AtlasLevel): Branch {
  const { level: info } = level;
  if (info.endgame) return "endgame";
  if (info.gehennom) return "gehennom";
  if (info.sokoban) return "sokoban";
  if (info.mines) return "mines";
  if (info.quest) return "quest";
  return "dungeon";
}

const CELL_W = 11;
const CELL_H = 16;

function terrainColor(value: number): string | null {
  if (value === KnowledgeTerrain.stone) return null;
  if (isWallTerrain(value)) return "#8d8a80";
  switch (value) {
    case KnowledgeTerrain.tree:
      return "#2f7a3a";
    case KnowledgeTerrain.pool:
    case KnowledgeTerrain.moat:
    case KnowledgeTerrain.water:
      return "#2d62b8";
    case KnowledgeTerrain.lavaPool:
    case KnowledgeTerrain.lavaWall:
      return "#c8441c";
    case KnowledgeTerrain.ironBars:
      return "#5fb3b3";
    case KnowledgeTerrain.door:
      return "#b8742e";
    case KnowledgeTerrain.corridor:
      return "#4a4740";
    case KnowledgeTerrain.stairs:
    case KnowledgeTerrain.ladder:
      return "#ffd84a";
    case KnowledgeTerrain.fountain:
      return "#68b8ff";
    case KnowledgeTerrain.throne:
      return "#e2b8ff";
    case KnowledgeTerrain.altar:
      return "#f0f0f0";
    case KnowledgeTerrain.sink:
      return "#9ab";
    case KnowledgeTerrain.grave:
      return "#a8a8a8";
    case KnowledgeTerrain.ice:
      return "#bfe8ff";
    case KnowledgeTerrain.drawbridgeUp:
    case KnowledgeTerrain.drawbridgeDown:
      return "#8a5a2a";
    case KnowledgeTerrain.air:
    case KnowledgeTerrain.cloud:
      return "#d8e8f8";
    default:
      return "#33302a";
  }
}

export function DungeonOverviewButton() {
  const { locale } = useI18n();
  const hasLevels = useAtlasStore((state) => Object.keys(state.levels).length > 0);
  if (!hasLevels) return null;
  return (
    <button
      className="nh3d-hud-overview-button"
      type="button"
      title={locale === "ja" ? "ダンジョン全体マップ" : "Dungeon overview"}
      onClick={() => setOverviewOpen(true)}
    >
      🗺
    </button>
  );
}

export function DungeonOverview() {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const open = useAtlasStore((state) => state.overviewOpen);
  const levels = useAtlasStore((state) => state.levels);
  const currentKey = useAtlasStore((state) => state.currentKey);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (open) setSelected(currentKey);
  }, [open, currentKey]);
  useEffect(() => {
    if (!open) return;
    // The overview is modal: keys do not reach the game while it is open.
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        setOverviewOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  const groups = useMemo(() => {
    const byBranch = new Map<Branch, AtlasLevel[]>();
    for (const level of Object.values(levels)) {
      const branch = branchOf(level);
      const list = byBranch.get(branch) ?? [];
      list.push(level);
      byBranch.set(branch, list);
    }
    return branchOrder
      .filter((branch) => byBranch.has(branch))
      .map((branch) => ({
        branch,
        levels: byBranch.get(branch)!.sort((a, b) => a.level.depth - b.level.depth),
      }));
  }, [levels]);

  if (!open) return null;
  const shown = (selected && levels[selected]) || (currentKey && levels[currentKey]) || null;
  return createPortal(
    <div className="nh3d-overview-backdrop" onPointerDown={(event) => event.target === event.currentTarget && setOverviewOpen(false)}>
      <div className="nh3d-overview" role="dialog" aria-label={ja ? "ダンジョン全体マップ" : "Dungeon overview"}>
        <div className="nh3d-overview-header">
          <span>🗺 {ja ? "ダンジョン全体マップ" : "Dungeon overview"}</span>
          <button type="button" className="nh3d-overview-close" onClick={() => setOverviewOpen(false)}>
            ✕
          </button>
        </div>
        <div className="nh3d-overview-body">
          <div className="nh3d-overview-list">
            {groups.map((group) => (
              <div key={group.branch} className="nh3d-overview-branch">
                <div className="nh3d-overview-branch-name">{branchNames[group.branch][ja ? 1 : 0]}</div>
                {group.levels.map((level) => {
                  const title = resolveLevelTitle(level.level, "", locale);
                  const name = title.special ? title.title : ja ? `地下 ${level.level.depth} 階` : `Level ${level.level.depth}`;
                  const features = featuresOf(level);
                  return (
                    <button
                      key={level.key}
                      type="button"
                      className={`nh3d-overview-level${level.key === shown?.key ? " is-selected" : ""}${level.key === currentKey ? " is-current" : ""}`}
                      onClick={() => setSelected(level.key)}
                    >
                      <span className="nh3d-overview-depth">{level.level.depth}</span>
                      <span className={`nh3d-overview-title${title.special ? " is-special" : ""}`}>{name}</span>
                      <span className="nh3d-overview-icons">
                        {level.key === currentKey ? "🧍" : ""}
                        {features.map((terrain) => ATLAS_FEATURES.find((feature) => feature.terrain === terrain)?.icon).join("")}
                        {level.notes.length > 0 ? `📌${level.notes.length}` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="nh3d-overview-map">
            {shown ? <LevelMap level={shown} isCurrent={shown.key === currentKey} /> : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function LevelMap({ level, isCurrent }: { readonly level: AtlasLevel; readonly isCurrent: boolean }) {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroX = useAtlasStore((state) => state.heroX);
  const heroY = useAtlasStore((state) => state.heroY);
  const [editing, setEditing] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.fillStyle = "#0b0a08";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < ATLAS_ROWS; y++) {
      for (let x = 0; x < ATLAS_COLUMNS; x++) {
        const color = terrainColor(level.terrain[y * ATLAS_COLUMNS + x]);
        if (!color) continue;
        context.fillStyle = color;
        context.fillRect(x * CELL_W, y * CELL_H, CELL_W - 1, CELL_H - 1);
      }
    }
    context.font = `${CELL_H - 2}px sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (let y = 0; y < ATLAS_ROWS; y++) {
      for (let x = 0; x < ATLAS_COLUMNS; x++) {
        const value = level.terrain[y * ATLAS_COLUMNS + x];
        const glyph = value === KnowledgeTerrain.stairs ? "≡" : value === KnowledgeTerrain.ladder ? "#" : null;
        if (!glyph) continue;
        context.fillStyle = "#1a1408";
        context.fillText(glyph, x * CELL_W + CELL_W / 2, y * CELL_H + CELL_H / 2);
      }
    }
    if (isCurrent) {
      context.fillStyle = "#ffffff";
      context.beginPath();
      context.arc(heroX * CELL_W + CELL_W / 2, heroY * CELL_H + CELL_H / 2, CELL_W * 0.55, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = "#ff4a4a";
      context.lineWidth = 2;
      context.stroke();
    }
    for (const note of level.notes) {
      context.fillText("📌", note.x * CELL_W + CELL_W / 2, note.y * CELL_H + CELL_H / 2);
    }
  }, [level, isCurrent, heroX, heroY]);

  const onClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * ATLAS_COLUMNS);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * ATLAS_ROWS);
    if (x < 0 || y < 0 || x >= ATLAS_COLUMNS || y >= ATLAS_ROWS) return;
    const existing = level.notes.find((note) => note.x === x && note.y === y);
    setEditing({ x, y });
    setDraft(existing?.text ?? "");
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        className="nh3d-overview-canvas"
        width={ATLAS_COLUMNS * CELL_W}
        height={ATLAS_ROWS * CELL_H}
        onClick={onClick}
      />
      <div className="nh3d-overview-hint">
        {ja ? "マス目をクリックするとメモを置けます" : "Click a square to pin a note"}
      </div>
      {editing ? (
        <form
          className="nh3d-overview-note-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) addAtlasNote(level.key, editing.x, editing.y, draft);
            else {
              const existing = level.notes.find((note) => note.x === editing.x && note.y === editing.y);
              if (existing) removeAtlasNote(level.key, existing.id);
            }
            setEditing(null);
          }}
        >
          <span>
            ({editing.x}, {editing.y})
          </span>
          <input
            autoFocus
            maxLength={120}
            value={draft}
            placeholder={ja ? "メモ（空にすると削除）" : "Note (empty removes it)"}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => event.stopPropagation()}
          />
          <button type="submit">{ja ? "保存" : "Save"}</button>
          <button type="button" onClick={() => setEditing(null)}>
            {ja ? "やめる" : "Cancel"}
          </button>
        </form>
      ) : null}
      {level.notes.length > 0 ? (
        <ul className="nh3d-overview-notes">
          {level.notes.map((note) => (
            <li key={note.id}>
              📌 ({note.x}, {note.y}) {note.text}
              <button type="button" onClick={() => removeAtlasNote(level.key, note.id)} aria-label={ja ? "削除" : "Remove"}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** The note editor the tile menu's "Pin a note" opens. */
export function MapNoteRequestDialog() {
  const { locale } = useI18n();
  const ja = locale === "ja";
  const request = useAtlasStore((state) => state.noteRequest);
  const existing = useAtlasStore((state) =>
    request ? state.levels[request.levelKey]?.notes.find((note) => note.x === request.x && note.y === request.y) ?? null : null,
  );
  const [draft, setDraft] = useState("");
  useEffect(() => {
    setDraft(existing?.text ?? "");
    // Only when a new request opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);
  if (!request) return null;
  const close = () => useAtlasStore.setState({ noteRequest: null });
  return createPortal(
    <div className="nh3d-overview-backdrop" onPointerDown={(event) => event.target === event.currentTarget && close()}>
      <form
        className="nh3d-note-request"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim()) addAtlasNote(request.levelKey, request.x, request.y, draft);
          else if (existing) removeAtlasNote(request.levelKey, existing.id);
          close();
        }}
      >
        <div className="nh3d-note-request-title">📌 {ja ? "メモを置く" : "Pin a note"}</div>
        <input
          autoFocus
          maxLength={120}
          value={draft}
          placeholder={ja ? "例: 呪われた鎧を置いた / 店の入口" : "e.g. cursed armor left here / shop door"}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") close();
          }}
        />
        <div className="nh3d-note-request-actions">
          <button type="submit">{ja ? "保存" : "Save"}</button>
          {existing ? (
            <button
              type="button"
              onClick={() => {
                removeAtlasNote(request.levelKey, existing.id);
                close();
              }}
            >
              {ja ? "削除" : "Remove"}
            </button>
          ) : null}
          <button type="button" onClick={close}>
            {ja ? "やめる" : "Cancel"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
