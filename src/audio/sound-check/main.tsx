import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import {
  loadSoundCatalog,
  type SoundCatalogItem,
  type SoundCatalogSection,
  type SoundOrigin,
} from "./catalog";

const STORAGE_KEY_FLAGS = "polypiled.soundCheck.flags.v1";
const STORAGE_KEY_NOTES = "polypiled.soundCheck.notes.v1";

type FilterMode = "all" | SoundOrigin | "flagged";
type SectionFilter = "all" | SoundCatalogSection;

const ORIGIN_LABELS: Record<SoundOrigin, string> = {
  sonniss: "Sonniss Pro",
  cc0: "CC0 実録",
  hybrid: "実録＋シンセ",
  original: "既存実録",
};

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function SoundCheckApp(): React.JSX.Element {
  const [items, setItems] = useState<SoundCatalogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [durations, setDurations] = useState<Record<number, number>>({});
  const [useGameVolume, setUseGameVolume] = useState<boolean>(false);
  const [masterVolume, setMasterVolume] = useState<number>(0.9);
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>("all");
  const [query, setQuery] = useState<string>("");
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>(() =>
    loadStoredJson(STORAGE_KEY_FLAGS, {}),
  );
  const [notesById, setNotesById] = useState<Record<string, string>>(() =>
    loadStoredJson(STORAGE_KEY_NOTES, {}),
  );
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingIndexRef = useRef<number | null>(null);

  const stopPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      audio.onended = null;
      audio.onerror = null;
      audioRef.current = null;
    }
    playingIndexRef.current = null;
    setPlayingIndex(null);
  }, []);

  const reloadCatalog = useCallback(() => {
    stopPlayback();
    setLoading(true);
    setError(null);
    let revoke: (() => void) | null = null;
    loadSoundCatalog()
      .then((res) => {
        revoke = res.revokeAll;
        setItems(res.items);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      stopPlayback();
      revoke?.();
    };
  }, [stopPlayback]);

  useEffect(() => {
    const cleanup = reloadCatalog();
    return cleanup;
  }, [reloadCatalog]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "Escape" || e.key === " ") {
        if (playingIndexRef.current !== null) {
          e.preventDefault();
          stopPlayback();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stopPlayback]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_FLAGS, JSON.stringify(flaggedIds));
  }, [flaggedIds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_NOTES, JSON.stringify(notesById));
  }, [notesById]);

  const togglePlay = useCallback(
    (item: SoundCatalogItem) => {
      if (playingIndexRef.current === item.index) {
        stopPlayback();
        return;
      }
      stopPlayback();
      if (!item.url) return;

      const audio = new Audio(item.url);
      audio.loop = item.loop;
      const baseVol = useGameVolume ? item.defaultVolume : 1.0;
      audio.volume = Math.max(0, Math.min(1, baseVol * masterVolume));
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDurations((prev) =>
            prev[item.index] === audio.duration
              ? prev
              : { ...prev, [item.index]: audio.duration },
          );
        }
      };
      audio.onended = () => {
        if (playingIndexRef.current === item.index) {
          playingIndexRef.current = null;
          setPlayingIndex(null);
        }
      };
      audio.onerror = () => {
        if (playingIndexRef.current === item.index) {
          playingIndexRef.current = null;
          setPlayingIndex(null);
        }
      };

      audioRef.current = audio;
      playingIndexRef.current = item.index;
      setPlayingIndex(item.index);
      void audio.play().catch(() => {
        if (playingIndexRef.current === item.index) {
          playingIndexRef.current = null;
          setPlayingIndex(null);
        }
      });
    },
    [masterVolume, stopPlayback, useGameVolume],
  );

  // Live volume adjustment while playing
  useEffect(() => {
    const audio = audioRef.current;
    const idx = playingIndexRef.current;
    if (!audio || idx === null) return;
    const current = items.find((i) => i.index === idx);
    if (!current) return;
    const baseVol = useGameVolume ? current.defaultVolume : 1.0;
    audio.volume = Math.max(0, Math.min(1, baseVol * masterVolume));
  }, [items, masterVolume, useGameVolume]);

  const toggleFlag = useCallback((id: string) => {
    setFlaggedIds((prev) => {
      const next = { ...prev };
      if (next[id]) {
        delete next[id];
      } else {
        next[id] = true;
      }
      return next;
    });
  }, []);

  const updateNote = useCallback((id: string, value: string) => {
    setNotesById((prev) => {
      const next = { ...prev };
      if (!value) {
        delete next[id];
      } else {
        next[id] = value;
      }
      return next;
    });
  }, []);

  const flaggedItems = useMemo(
    () => items.filter((item) => Boolean(flaggedIds[item.id])),
    [items, flaggedIds],
  );

  const copyRevisionPrompt = useCallback(async () => {
    if (flaggedItems.length === 0) return;
    const lines = ["以下のサウンドを修正してください:"];
    for (const item of flaggedItems) {
      const note = (notesById[item.id] ?? "").trim();
      lines.push(
        `- #${item.index} ${item.jaLabel} (${item.key} / ${item.fileName})${
          note ? `: ${note}` : ""
        }`,
      );
    }
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopiedNotice(true);
    window.setTimeout(() => setCopiedNotice(false), 2000);
  }, [flaggedItems, notesById]);

  const clearFlags = useCallback(() => {
    setFlaggedIds({});
    setNotesById({});
  }, []);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (sectionFilter !== "all" && item.section !== sectionFilter) return false;
      if (filterMode === "flagged") {
        if (!flaggedIds[item.id]) return false;
      } else if (filterMode !== "all" && item.origin !== filterMode) {
        return false;
      }
      if (!q) return true;
      const numMatch = q.replace(/^#/, "");
      if (/^\d+$/.test(numMatch) && String(item.index) === numMatch) return true;
      return (
        String(item.index).includes(q) ||
        item.jaLabel.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q)
      );
    });
  }, [items, sectionFilter, filterMode, flaggedIds, query]);

  const sectionTitle = (sec: SoundCatalogSection): string => {
    switch (sec) {
      case "soundpack":
        return "効果音（Default.soundpack.zip）";
      case "footsteps":
        return "地面別の足音（public/assets/audio/footsteps）";
      case "ambience":
        return "ダンジョン環境音・ループ（public/assets/audio/ambience）";
    }
  };

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div style={styles.headerTop}>
          <div>
            <h1 style={styles.title}>Polypiled サウンド確認カタログ</h1>
            <div style={styles.subtitle}>
              全 {items.length} サウンド（連番 #1〜#{items.length || "..."}） · 行の再生ボタンをワンクリックで再生 / もう一度クリックで停止（Space / Esc でも停止）
            </div>
          </div>
          <div style={styles.headerActions}>
            {playingIndex !== null && (
              <button type="button" onClick={stopPlayback} style={styles.stopGlobalBtn}>
                ■ 再生停止 (#{playingIndex})
              </button>
            )}
            <button type="button" onClick={reloadCatalog} style={styles.secondaryBtn}>
              ↻ 最新アセット再読込
            </button>
          </div>
        </div>

        <div style={styles.controlsBar}>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="番号 (#12), 日本語名, キー名, ファイル名で検索..."
            style={styles.searchInput}
          />

          <div style={styles.pillGroup}>
            {(
              [
                ["all", "全カテゴリ"],
                ["soundpack", "効果音"],
                ["footsteps", "足音 (7地形)"],
                ["ambience", "環境ループ (11種)"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSectionFilter(val)}
                style={{
                  ...styles.pillBtn,
                  ...(sectionFilter === val ? styles.pillBtnActive : {}),
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={styles.pillGroup}>
            {(
              [
                ["all", "すべて"],
                ["sonniss", "Sonniss Pro"],
                ["cc0", "CC0 実録"],
                ["hybrid", "実録＋シンセ"],
                ["original", "既存実録"],
                ["flagged", `要修正 (${flaggedItems.length})`],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilterMode(val)}
                style={{
                  ...styles.pillBtn,
                  ...(filterMode === val ? styles.pillBtnActive : {}),
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={styles.volumeControls}>
            <label style={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={useGameVolume}
                onChange={(e) => setUseGameVolume(e.target.checked)}
              />
              ゲーム内設定音量比率を適用
            </label>
            <label style={styles.sliderLabel}>
              音量 {Math.round(masterVolume * 100)}%
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={masterVolume}
                onChange={(e) => setMasterVolume(Number(e.target.value))}
                style={{ width: 90 }}
              />
            </label>
          </div>
        </div>

        {flaggedItems.length > 0 && (
          <div style={styles.flaggedBar}>
            <div style={styles.flaggedSummary}>
              <strong>要修正チェック中 ({flaggedItems.length}件):</strong>{" "}
              {flaggedItems.map((i) => `#${i.index} ${i.jaLabel}`).join(", ")}
            </div>
            <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
              <button type="button" onClick={() => void copyRevisionPrompt()} style={styles.copyBtn}>
                {copiedNotice ? "✓ コピーしました！" : "📋 修正指示リストをコピー"}
              </button>
              <button type="button" onClick={clearFlags} style={styles.clearBtn}>
                クリア
              </button>
            </div>
          </div>
        )}
      </header>

      <main style={styles.main}>
        {loading && <div style={styles.statusBox}>サウンドを読み込んでいます...</div>}
        {error && <div style={{ ...styles.statusBox, color: "#ff7b7b" }}>エラー: {error}</div>}

        {!loading && !error && filteredItems.length === 0 && (
          <div style={styles.statusBox}>該当するサウンドがありません。</div>
        )}

        {!loading &&
          !error &&
          (["soundpack", "footsteps", "ambience"] as const).map((sec) => {
            const secItems = filteredItems.filter((i) => i.section === sec);
            if (secItems.length === 0) return null;
            return (
              <section key={sec} style={styles.section}>
                <h2 style={styles.sectionHeading}>
                  {sectionTitle(sec)} <span style={styles.sectionCount}>({secItems.length}件)</span>
                </h2>
                <div style={styles.list}>
                  {secItems.map((item) => {
                    const isPlaying = playingIndex === item.index;
                    const isFlagged = Boolean(flaggedIds[item.id]);
                    const dur = durations[item.index];
                    const note = notesById[item.id] ?? "";
                    return (
                      <div
                        key={item.id}
                        style={{
                          ...styles.row,
                          ...(isPlaying ? styles.rowPlaying : {}),
                          ...(isFlagged ? styles.rowFlagged : {}),
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => togglePlay(item)}
                          style={{
                            ...styles.playTrigger,
                            ...(isPlaying ? styles.playTriggerActive : {}),
                          }}
                          title={isPlaying ? "クリックで停止" : "クリックで再生"}
                        >
                          <span style={styles.serialBadge}>#{item.index}</span>
                          <span style={styles.playIcon}>{isPlaying ? "■ 停止" : "▶ 再生"}</span>
                        </button>

                        <div
                          style={styles.infoArea}
                          onClick={() => togglePlay(item)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") togglePlay(item);
                          }}
                        >
                          <div style={styles.primaryLabelRow}>
                            <span style={styles.jaName}>{item.jaLabel}</span>
                            <span
                              style={{
                                ...styles.originBadge,
                                ...(item.origin === "sonniss"
                                  ? styles.originSonniss
                                  : item.origin === "cc0"
                                    ? styles.originCc0
                                    : item.origin === "hybrid"
                                      ? styles.originHybrid
                                      : styles.originOrig),
                              }}
                              title={item.attribution}
                            >
                              {ORIGIN_LABELS[item.origin]}
                            </span>
                            {item.loop && <span style={styles.loopBadge}>LOOP</span>}
                          </div>
                          <div style={styles.metaRow}>
                            <code>{item.key}</code>
                            <span>·</span>
                            <code>{item.fileName}</code>
                            <span>·</span>
                            <span>既定音量 {Math.round(item.defaultVolume * 100)}%</span>
                            {item.byteLength !== null && (
                              <>
                                <span>·</span>
                                <span>{(item.byteLength / 1024).toFixed(1)} KB</span>
                              </>
                            )}
                            {dur !== undefined && (
                              <>
                                <span>·</span>
                                <span>{dur.toFixed(2)}s</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div style={styles.reviewControls}>
                          <input
                            type="text"
                            value={note}
                            onChange={(e) => {
                              updateNote(item.id, e.target.value);
                              if (e.target.value.trim() && !flaggedIds[item.id]) {
                                setFlaggedIds((prev) => ({ ...prev, [item.id]: true }));
                              }
                            }}
                            placeholder="修正メモ（任意）"
                            style={styles.noteInput}
                          />
                          <button
                            type="button"
                            onClick={() => toggleFlag(item.id)}
                            style={{
                              ...styles.flagBtn,
                              ...(isFlagged ? styles.flagBtnActive : {}),
                            }}
                          >
                            {isFlagged ? "🚩 要修正" : "要修正"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
      </main>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif',
    minHeight: "100vh",
    background: "#0f1218",
    color: "#e8ecf4",
  },
  header: {
    position: "sticky",
    top: 0,
    zIndex: 20,
    background: "rgba(15, 18, 24, 0.95)",
    backdropFilter: "blur(8px)",
    borderBottom: "1px solid #262d3d",
    padding: "14px 20px",
  },
  headerTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 16,
    flexWrap: "wrap",
  },
  title: {
    margin: 0,
    fontSize: 20,
    fontWeight: 700,
    color: "#f4f7ff",
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13,
    color: "#9aa5bc",
  },
  headerActions: {
    display: "flex",
    gap: 10,
    alignItems: "center",
  },
  stopGlobalBtn: {
    background: "#d93838",
    color: "#fff",
    border: "1px solid #f05454",
    borderRadius: 6,
    padding: "7px 14px",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
  },
  secondaryBtn: {
    background: "#1e2533",
    color: "#d7e0f2",
    border: "1px solid #323c52",
    borderRadius: 6,
    padding: "7px 12px",
    fontSize: 13,
    cursor: "pointer",
  },
  controlsBar: {
    marginTop: 12,
    display: "flex",
    gap: 10,
    alignItems: "center",
    flexWrap: "wrap",
  },
  searchInput: {
    background: "#171c26",
    color: "#eef2fa",
    border: "1px solid #2d364a",
    borderRadius: 6,
    padding: "7px 11px",
    fontSize: 13,
    minWidth: 250,
    flex: "1 1 240px",
  },
  pillGroup: {
    display: "flex",
    gap: 4,
    background: "#161b24",
    padding: 3,
    borderRadius: 7,
    border: "1px solid #262e40",
  },
  pillBtn: {
    background: "transparent",
    color: "#a2adc4",
    border: "none",
    borderRadius: 5,
    padding: "5px 10px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  },
  pillBtnActive: {
    background: "#2d5be3",
    color: "#ffffff",
  },
  volumeControls: {
    display: "flex",
    gap: 14,
    alignItems: "center",
    fontSize: 12,
    color: "#b8c2d8",
    marginLeft: "auto",
  },
  checkboxLabel: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    cursor: "pointer",
  },
  sliderLabel: {
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  flaggedBar: {
    marginTop: 10,
    padding: "9px 12px",
    background: "#261b16",
    border: "1px solid #6e4526",
    borderRadius: 7,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  flaggedSummary: {
    fontSize: 13,
    color: "#ffd9b3",
    lineHeight: 1.4,
  },
  copyBtn: {
    background: "#e07a22",
    color: "#fff",
    border: "none",
    borderRadius: 5,
    padding: "6px 12px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
  },
  clearBtn: {
    background: "transparent",
    color: "#d4b59a",
    border: "1px solid #6e4526",
    borderRadius: 5,
    padding: "6px 10px",
    fontSize: 12,
    cursor: "pointer",
  },
  main: {
    maxWidth: 1260,
    margin: "0 auto",
    padding: "16px 20px 60px",
  },
  statusBox: {
    padding: 32,
    textAlign: "center",
    color: "#9aa5bc",
    fontSize: 15,
  },
  section: {
    marginBottom: 28,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: 700,
    color: "#cad5ec",
    margin: "12px 0 10px",
    paddingBottom: 6,
    borderBottom: "1px solid #232a38",
  },
  sectionCount: {
    fontSize: 13,
    fontWeight: 400,
    color: "#8390ab",
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "7px 10px",
    background: "#161b24",
    border: "1px solid #242c3d",
    borderRadius: 7,
    transition: "background 0.1s, border-color 0.1s",
  },
  rowPlaying: {
    background: "#182844",
    borderColor: "#4a82ff",
  },
  rowFlagged: {
    borderColor: "#b86828",
  },
  playTrigger: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    minWidth: 136,
    padding: "7px 11px",
    background: "#202838",
    color: "#eaf0ff",
    border: "1px solid #334059",
    borderRadius: 6,
    cursor: "pointer",
    fontWeight: 700,
    fontSize: 13,
    flexShrink: 0,
  },
  playTriggerActive: {
    background: "#2b63eb",
    borderColor: "#6392ff",
    color: "#ffffff",
  },
  serialBadge: {
    fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
    fontSize: 14,
    fontWeight: 800,
    color: "#9ec0ff",
    minWidth: 44,
    textAlign: "left",
  },
  playIcon: {
    fontSize: 12,
  },
  infoArea: {
    flex: "1 1 auto",
    minWidth: 220,
    cursor: "pointer",
    userSelect: "none",
  },
  primaryLabelRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  jaName: {
    fontSize: 14,
    fontWeight: 700,
    color: "#f0f4fc",
  },
  originBadge: {
    fontSize: 11,
    padding: "1px 7px",
    borderRadius: 99,
    fontWeight: 600,
  },
  originSonniss: {
    background: "rgba(16, 185, 129, 0.18)",
    color: "#6ee7b7",
    border: "1px solid rgba(52, 211, 153, 0.35)",
  },
  originCc0: {
    background: "rgba(59, 130, 246, 0.18)",
    color: "#93c5fd",
    border: "1px solid rgba(96, 165, 250, 0.35)",
  },
  originHybrid: {
    background: "rgba(168, 85, 247, 0.18)",
    color: "#d8b4fe",
    border: "1px solid rgba(192, 132, 252, 0.35)",
  },
  originOrig: {
    background: "rgba(148, 163, 184, 0.14)",
    color: "#a7b3c6",
    border: "1px solid rgba(148, 163, 184, 0.25)",
  },
  loopBadge: {
    fontSize: 10,
    padding: "1px 6px",
    borderRadius: 4,
    fontWeight: 700,
    background: "rgba(45, 212, 191, 0.16)",
    color: "#5eead4",
    border: "1px solid rgba(45, 212, 191, 0.35)",
  },
  metaRow: {
    marginTop: 3,
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12,
    color: "#8a96b0",
    flexWrap: "wrap",
  },
  reviewControls: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  noteInput: {
    background: "#11151d",
    color: "#e6ecf8",
    border: "1px solid #2a3346",
    borderRadius: 5,
    padding: "5px 8px",
    fontSize: 12,
    width: 170,
  },
  flagBtn: {
    background: "#1e2430",
    color: "#a6b1c8",
    border: "1px solid #303a4f",
    borderRadius: 5,
    padding: "5px 10px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    minWidth: 78,
  },
  flagBtnActive: {
    background: "#5c3314",
    color: "#ffd6ad",
    borderColor: "#d97724",
  },
};

const rootEl = document.getElementById("root");
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <SoundCheckApp />
    </React.StrictMode>,
  );
}
