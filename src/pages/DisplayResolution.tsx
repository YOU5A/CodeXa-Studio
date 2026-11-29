import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Check, Gauge, Monitor, RefreshCw, Settings2, Sparkles, Zap } from "lucide-react";
import {
  GlassBadge,
  GlassButton,
  GlassCard,
  GlassEmptyState,
  GlassSelect,
} from "@/design-system/components";
import { fontSizes, radii, space } from "@/design-system/tokens";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/contexts/ToastContext";
import PageLayout from "@/components/PageLayout";
import type { DisplayInfo, DisplayMode } from "@/types";

type DisplayResponse = { displays?: DisplayInfo[]; error?: string };
type NvidiaFpsResponse = { success?: boolean; supported?: boolean; enabled?: boolean; fps?: number; error?: string };
const DISPLAY_LIST_TIMEOUT_MS = 8000;
const DISPLAY_CACHE_KEY = "codexa-display-resolution-cache";

function readDisplayCache(): DisplayInfo[] {
  try {
    const value = JSON.parse(sessionStorage.getItem(DISPLAY_CACHE_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

const t = {
  zh: {
    title: "屏幕分辨率",
    subtitle: "快速切换显示器分辨率与刷新率",
    refresh: "重新检测",
    monitors: "当前显示器",
    primary: "主显示器",
    connected: "已连接",
    current: "当前模式",
    quick: "快捷预设",
    quickHint: "一键切换常用画面比例，刷新率会自动沿用当前可用值",
    custom: "自定义模式",
    customHint: "选择当前显示器支持的分辨率与刷新率",
    width: "宽度",
    height: "高度",
    refreshRate: "刷新率",
    fpsTitle: "NVIDIA FPS 上限",
    fpsNote: "驱动级 FPS 限制，与显示器刷新率（Hz）独立。",
    fpsOff: "关闭限制",
    fpsApply: "应用 FPS",
    fpsSuccess: "NVIDIA FPS 上限已更新",
    fpsUnsupported: "未检测到可用的 NVIDIA DRS 接口",
    apply: "应用模式",
    applying: "切换中…",
    noDisplays: "未检测到可用显示器",
    noModes: "Windows 没有返回可用的显示模式",
    unavailable: "当前显示器不支持",
    success: "已切换至",
    failed: "切换失败",
    detectFailed: "读取显示器信息超时，请重试",
    retry: "重试",
    ready: "即时切换",
    safe: "仅调用 Windows 原生显示设置，不修改显卡驱动或系统文件",
    selectDisplay: "选择显示器",
  },
  en: {
    title: "Display Resolution",
    subtitle: "Quickly switch display resolution and refresh rate",
    refresh: "Detect again",
    monitors: "Connected displays",
    primary: "Primary display",
    connected: "Connected",
    current: "Current mode",
    quick: "Quick presets",
    quickHint: "Switch common aspect ratios in one click; refresh rate follows an available value",
    custom: "Custom mode",
    customHint: "Choose a mode supported by the selected display",
    width: "Width",
    height: "Height",
    refreshRate: "Refresh rate",
    fpsTitle: "NVIDIA FPS limit",
    fpsNote: "Driver-level FPS limit, independent from display refresh rate (Hz).",
    fpsOff: "Disable limit",
    fpsApply: "Apply FPS",
    fpsSuccess: "NVIDIA FPS limit updated",
    fpsUnsupported: "NVIDIA DRS is not available",
    apply: "Apply mode",
    applying: "Switching…",
    noDisplays: "No available display was detected",
    noModes: "Windows returned no display modes",
    unavailable: "Not supported by this display",
    success: "Switched to",
    failed: "Switch failed",
    detectFailed: "Reading display information timed out. Try again",
    retry: "Retry",
    ready: "Instant switch",
    safe: "Uses the native Windows display settings API without changing drivers or system files",
    selectDisplay: "Select display",
  },
} as const;

const presetTargets = [
  { id: "wide-2560", width: 2560, height: 1440, label: { zh: "2560 × 1440", en: "2560 × 1440" }, note: { zh: "高细节", en: "High detail" } },
  { id: "wide-1920", width: 1920, height: 1440, label: { zh: "1920 × 1440", en: "1920 × 1440" }, note: { zh: "你的快捷目标", en: "Your quick target" } },
  { id: "fullhd", width: 1920, height: 1080, label: { zh: "1920 × 1080", en: "1920 × 1080" }, note: { zh: "通用兼容", en: "Universal" } },
];

function currentMode(display?: DisplayInfo | null): DisplayMode | null {
  if (!display || !display.CurrentWidth || !display.CurrentHeight) return null;
  return { Width: display.CurrentWidth, Height: display.CurrentHeight, RefreshRate: display.CurrentRefreshRate || 60 };
}

function chooseRefresh(display: DisplayInfo, width: number, height: number): number | null {
  const matching = (display.Modes || []).filter((mode) => mode.Width === width && mode.Height === height);
  if (matching.length === 0) return null;
  const current = display.CurrentRefreshRate || 60;
  return matching.sort((a, b) => Math.abs(a.RefreshRate - current) - Math.abs(b.RefreshRate - current))[0].RefreshRate;
}

export default function DisplayResolution() {
  const { lang } = useLanguage();
  const tx = t[lang];
  const { showToast } = useToast();
  const [displays, setDisplays] = useState<DisplayInfo[]>(() => readDisplayCache());
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(() => readDisplayCache().length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [applying, setApplying] = useState<string | null>(null);
  const [customWidth, setCustomWidth] = useState("2560");
  const [customHeight, setCustomHeight] = useState("1440");
  const [customRefresh, setCustomRefresh] = useState("60");
  const [nvidiaSupported, setNvidiaSupported] = useState<boolean | null>(null);
  const [nvidiaFps, setNvidiaFps] = useState("0");
  const [fpsApplying, setFpsApplying] = useState(false);

  const detect = useCallback(async () => {
    setRefreshing(true);
    setLoadError(null);
    try {
      const request = window.electronAPI?.bridge.call<DisplayResponse>("display.list") ?? Promise.resolve(undefined);
      const raw = await Promise.race<DisplayResponse | undefined>([
        request,
        new Promise<DisplayResponse>((resolve) => window.setTimeout(() => resolve({ error: tx.detectFailed }), DISPLAY_LIST_TIMEOUT_MS)),
      ]);
      const next = Array.isArray(raw?.displays) ? raw.displays : [];
      setDisplays(next);
      if (next.length > 0) sessionStorage.setItem(DISPLAY_CACHE_KEY, JSON.stringify(next));
      setSelectedIndex((index) => Math.min(index, Math.max(0, next.length - 1)));
      if (raw?.error && next.length === 0) {
        setLoadError(raw.error);
        showToast(raw.error, "error");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : tx.detectFailed;
      setLoadError(message);
      showToast(message, "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast, tx.detectFailed]);

  useEffect(() => {
    const timer = window.setTimeout(() => void detect(), 0);
    return () => window.clearTimeout(timer);
  }, [detect]);

  useEffect(() => {
    let active = true;
    const request = window.electronAPI?.bridge.call<NvidiaFpsResponse>("gpu.fps.get");
    if (!request) {
      setNvidiaSupported(false);
      return () => { active = false; };
    }
    request.then((result) => {
      if (!active) return;
      setNvidiaSupported(result?.supported === true);
      if (result?.success) setNvidiaFps(String(result.enabled ? result.fps || 0 : 0));
    }).catch(() => {
      if (active) setNvidiaSupported(false);
    });
    return () => { active = false; };
  }, []);

  const display = displays[selectedIndex];
  const modes = useMemo(() => display?.Modes || [], [display]);
  const resolutions = useMemo(() => {
    const map = new Map<string, { width: number; height: number }>();
    for (const mode of modes) map.set(`${mode.Width}x${mode.Height}`, { width: mode.Width, height: mode.Height });
    return [...map.values()].sort((a, b) => (b.width * b.height) - (a.width * a.height));
  }, [modes]);
  const refreshOptions = useMemo(() => {
    const width = Number(customWidth);
    const height = Number(customHeight);
    const values = modes.filter((mode) => mode.Width === width && mode.Height === height).map((mode) => mode.RefreshRate);
    return [...new Set(values)].sort((a, b) => b - a);
  }, [customWidth, customHeight, modes]);
  const current = currentMode(display);

  useEffect(() => {
    if (!display) return;
    const nextWidth = display.CurrentWidth || 2560;
    const nextHeight = display.CurrentHeight || 1440;
    const nextRefresh = display.CurrentRefreshRate || 60;
    setCustomWidth(String(nextWidth));
    setCustomHeight(String(nextHeight));
    setCustomRefresh(String(nextRefresh));
  }, [display]);

  const applyMode = async (width: number, height: number, refreshRate: number, key: string) => {
    if (!display || !Number.isInteger(width) || !Number.isInteger(height) || !Number.isInteger(refreshRate)) return;
    setApplying(key);
    const result = await window.electronAPI?.bridge.call<{ success?: boolean; error?: string }>("display.set", {
      deviceId: display.Id,
      width,
      height,
      refreshRate,
    });
    if (result?.success) {
      showToast(`${tx.success} ${width} × ${height} · ${refreshRate} Hz`, "success");
      await detect();
    } else {
      showToast(result?.error || tx.failed, "error");
    }
    setApplying(null);
  };

  const applyPreset = (width: number, height: number, id: string) => {
    if (!display) return;
    const refreshRate = chooseRefresh(display, width, height);
    if (!refreshRate) {
      showToast(`${width} × ${height} · ${tx.unavailable}`, "warning");
      return;
    }
    void applyMode(width, height, refreshRate, id);
  };

  const selectResolution = (value: string) => {
    const [width, height] = value.split("x").map(Number);
    setCustomWidth(String(width));
    setCustomHeight(String(height));
    const first = modes.find((mode) => mode.Width === width && mode.Height === height);
    if (first) setCustomRefresh(String(chooseRefresh(display!, width, height) || first.RefreshRate));
  };

  const applyNvidiaFps = async () => {
    const fps = Number(nvidiaFps);
    if (!Number.isInteger(fps) || fps < 0 || fps > 1000) return;
    setFpsApplying(true);
    const result = await window.electronAPI?.bridge.call<NvidiaFpsResponse>("gpu.fps.set", { fps });
    if (result?.success) showToast(`${tx.fpsSuccess}: ${fps > 0 ? `${fps} FPS` : tx.fpsOff}`, "success");
    else showToast(result?.error || tx.fpsUnsupported, "error");
    setFpsApplying(false);
  };

  const setPillGlow = useCallback((el: HTMLElement, cx: number, cy: number) => {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    el.style.setProperty("--pill-gx", `${((cx - rect.left) / rect.width) * 100}%`);
    el.style.setProperty("--pill-gy", `${((cy - rect.top) / rect.height) * 100}%`);
    el.style.setProperty("--pill-go", "1");
  }, []);

  const handlePillMove = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    setPillGlow(event.currentTarget, event.clientX, event.clientY);
  }, [setPillGlow]);

  const handlePillLeave = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.style.setProperty("--pill-go", "0");
  }, []);

  if (loading && displays.length === 0) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", minHeight: 300, padding: 24 }}>
        <GlassEmptyState
          style={{ minWidth: 320, borderRadius: "var(--radius)" }}
          icon={<motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.6, ease: "linear" }} style={{ width: 36, height: 36, borderRadius: "50%", border: "3px solid var(--border-color)", borderTopColor: "var(--accent)" }} />}
          title="加载中…"
        />
      </div>
    );
  }

  return (
    <PageLayout
      title={tx.title}
      subtitle={tx.subtitle}
      actions={
        <GlassButton variant="secondary" size="sm" onClick={() => void detect()} disabled={refreshing}>
          <motion.span animate={{ rotate: refreshing ? 360 : 0 }} transition={{ repeat: refreshing ? Infinity : 0, duration: 0.7, ease: "linear" }} style={{ display: "flex" }}>
            <RefreshCw size={14} />
          </motion.span>
          {tx.refresh}
        </GlassButton>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: space[4], paddingBottom: 72 }}>
        <GlassCard>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: space[4], flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: space[3] }}>
              <div style={{ width: 48, height: 48, borderRadius: radii.lg, display: "grid", placeItems: "center", background: "var(--accent-bg)", color: "var(--accent)", boxShadow: "0 0 24px rgba(var(--accent-rgb), .18)" }}>
                <Monitor size={24} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: fontSizes.md, fontWeight: 600 }}>{tx.monitors}</h3>
                <div style={{ color: "var(--text-tertiary)", fontSize: fontSizes.xs, marginTop: 3 }}>{tx.safe}</div>
              </div>
            </div>
            {displays.length > 0 && (
              <GlassSelect
                value={String(selectedIndex)}
                onChange={(value) => setSelectedIndex(Number(value))}
                options={displays.map((item, index) => ({ value: String(index), label: `${item.Name}${item.Primary ? ` · ${tx.primary}` : ""}` }))}
                width={260}
                fullWidth={false}
                title={tx.selectDisplay}
              />
            )}
          </div>

          {loading ? <GlassEmptyState title="..." /> : !display ? (
            <GlassEmptyState
              title={loadError || tx.noDisplays}
              icon={<Monitor size={28} />}
              action={<GlassButton variant="secondary" size="sm" onClick={() => void detect()} disabled={refreshing}><RefreshCw size={13} /> {tx.retry}</GlassButton>}
            />
          ) : (
            <div style={{ marginTop: space[5], display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "end", gap: space[5] }}>
              <div>
                <div style={{ fontSize: fontSizes.xs, color: "var(--text-tertiary)", textTransform: "uppercase", letterSpacing: ".08em" }}>{tx.current}</div>
                <div style={{ display: "flex", alignItems: "baseline", gap: space[3], flexWrap: "wrap", marginTop: 4 }}>
                  <span style={{ fontSize: "clamp(28px, 4vw, 46px)", fontWeight: 700, letterSpacing: "-.04em", color: "var(--accent)", fontVariantNumeric: "tabular-nums" }}>{current ? `${current.Width} × ${current.Height}` : "—"}</span>
                  {current && <GlassBadge variant="accent"><Gauge size={13} /> {current.RefreshRate} Hz</GlassBadge>}
                </div>
              </div>
              <GlassBadge variant="default"><Check size={13} /> {tx.connected}</GlassBadge>
            </div>
          )}
        </GlassCard>

        {display && (
          <>
            <GlassCard>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: space[3], marginBottom: space[4] }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: fontSizes.md, fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}><Zap size={16} color="var(--accent)" /> {tx.quick}</h3>
                  <div style={{ color: "var(--text-tertiary)", fontSize: fontSizes.xs, marginTop: 4 }}>{tx.quickHint}</div>
                </div>
                <GlassBadge variant="accent"><Sparkles size={13} /> {tx.ready}</GlassBadge>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: space[3] }}>
                {presetTargets.map((preset) => {
                  const supported = chooseRefresh(display, preset.width, preset.height);
                  const active = current?.Width === preset.width && current.Height === preset.height;
                  return (
                    <motion.button
                      key={preset.id}
                      onClick={() => applyPreset(preset.width, preset.height, preset.id)}
                      disabled={!supported || applying !== null}
                      whileHover={supported && !active ? { y: -3, scale: 1.015 } : undefined}
                      whileTap={supported ? { scale: 0.97 } : undefined}
                      onMouseMove={handlePillMove}
                      onMouseEnter={handlePillMove}
                      onMouseLeave={handlePillLeave}
                      className="theme-pill"
                      animate={
                        active
                          ? {
                              borderColor: "var(--glass-vision-border)",
                              background: "var(--glass-vision-active)",
                              boxShadow: "var(--glass-vision-shadow)",
                            }
                          : {
                              borderColor: "var(--border-color)",
                              background: "var(--bg-tertiary)",
                              boxShadow: "var(--glass-lens-inner-shadow), 0 1px 3px rgba(0,0,0,0.04)",
                            }
                      }
                      transition={{ type: "tween", duration: 0.2, ease: "easeOut" }}
                      style={{ position: "relative", overflow: "hidden", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4, minHeight: 84, padding: `${space[3]}px ${space[4]}px`, borderRadius: radii.lg, border: "1.5px solid var(--border-color)", background: "var(--bg-tertiary)", color: "var(--text-primary)", cursor: supported && !applying ? "pointer" : "not-allowed", opacity: supported ? 1 : .48, textAlign: "left", fontFamily: "inherit" }}
                    >
                      <span style={{ fontSize: fontSizes.lg, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: active ? "var(--accent)" : "var(--text-primary)" }}>{preset.label[lang]}</span>
                      <span style={{ fontSize: fontSizes.xs, color: "var(--text-tertiary)" }}>{supported ? `${preset.note[lang]} · ${supported} Hz` : tx.unavailable}</span>
                      {active && <Check size={16} style={{ position: "absolute", right: 14, top: 14, color: "var(--accent)" }} />}
                      {applying === preset.id && <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: .7, ease: "linear" }} style={{ position: "absolute", right: 14, bottom: 14, display: "flex", color: "var(--accent)" }}><RefreshCw size={15} /></motion.span>}
                      <span className="theme-pill-glow" />
                    </motion.button>
                  );
                })}
              </div>
            </GlassCard>

            <GlassCard>
              <div style={{ display: "flex", alignItems: "flex-start", gap: space[3], marginBottom: space[4] }}>
                <div style={{ width: 36, height: 36, display: "grid", placeItems: "center", borderRadius: radii.md, background: "var(--bg-tertiary)", color: "var(--accent)" }}><Settings2 size={18} /></div>
                <div>
                  <h3 style={{ margin: 0, fontSize: fontSizes.md, fontWeight: 600 }}>{tx.custom}</h3>
                  <div style={{ color: "var(--text-tertiary)", fontSize: fontSizes.xs, marginTop: 4 }}>{tx.customHint}</div>
                </div>
              </div>
              {modes.length === 0 ? <GlassEmptyState title={tx.noModes} /> : (
                <div style={{ display: "grid", gridTemplateColumns: "minmax(180px, 1.3fr) minmax(150px, .7fr) auto", gap: space[3], alignItems: "end" }}>
                  <div><label style={{ display: "block", fontSize: fontSizes.xs, color: "var(--text-tertiary)", marginBottom: 5 }}>{tx.width} × {tx.height}</label><GlassSelect value={`${customWidth}x${customHeight}`} onChange={selectResolution} options={resolutions.map((item) => ({ value: `${item.width}x${item.height}`, label: `${item.width} × ${item.height}` }))} /></div>
                  <div><label style={{ display: "block", fontSize: fontSizes.xs, color: "var(--text-tertiary)", marginBottom: 5 }}>{tx.refreshRate}</label><GlassSelect value={customRefresh} onChange={setCustomRefresh} options={(refreshOptions.length ? refreshOptions : [Number(customRefresh) || 60]).map((value) => ({ value: String(value), label: `${value} Hz` }))} /></div>
                  <GlassButton variant="primary" onClick={() => void applyMode(Number(customWidth), Number(customHeight), Number(customRefresh), "custom")} disabled={applying !== null || !customWidth || !customHeight || !customRefresh}>{applying === "custom" ? tx.applying : tx.apply}</GlassButton>
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: space[3], flexWrap: "wrap", marginTop: space[4], padding: `${space[3]}px`, borderRadius: radii.md, background: "var(--bg-tertiary)", color: "var(--text-tertiary)", fontSize: fontSizes.xs, lineHeight: 1.45 }}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 8, minWidth: 220, flex: "1 1 240px" }}>
                  <Gauge size={14} style={{ flexShrink: 0, marginTop: 1, color: "var(--accent)" }} />
                  <span><strong style={{ display: "block", color: "var(--text-secondary)", fontSize: fontSizes.sm, marginBottom: 2 }}>{tx.fpsTitle}</strong>{tx.fpsNote}</span>
                </div>
                {nvidiaSupported ? (
                  <div style={{ display: "flex", alignItems: "center", gap: space[2], flex: "0 1 auto" }}>
                    <GlassSelect
                      value={nvidiaFps}
                      onChange={setNvidiaFps}
                      options={[0, 30, 60, 90, 120, 144, 165, 180, 200, 240].map((value) => ({ value: String(value), label: value ? `${value} FPS` : tx.fpsOff }))}
                      width={145}
                      fullWidth={false}
                    />
                    <GlassButton variant="secondary" size="sm" onClick={() => void applyNvidiaFps()} disabled={fpsApplying}>
                      {fpsApplying ? tx.applying : tx.fpsApply}
                    </GlassButton>
                  </div>
                ) : nvidiaSupported === false ? (
                  <GlassBadge variant="default">{tx.fpsUnsupported}</GlassBadge>
                ) : (
                  <GlassBadge variant="default">...</GlassBadge>
                )}
              </div>
            </GlassCard>
          </>
        )}
      </div>
    </PageLayout>
  );
}
