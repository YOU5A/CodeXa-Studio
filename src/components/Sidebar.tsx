import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useMotionValue, useSpring, animate } from "framer-motion";
import { springSnappy, springBouncy, GlassSurface, GlassTooltip } from "@/design-system";
import {
  LayoutDashboard, Cpu, Gauge, Music, MonitorCog, Settings, FileAudio, ScanLine,
} from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/hooks/useTheme";
import { useDevUnlock } from "@/developer-unlock";
import { useConfirm } from "@/contexts/ConfirmContext";
import type { Page, Language } from "@/types";
import { APP_VERSION } from "@/version";
import type { FluidSurfaceHandle } from "@/components/FluidBackground";
import type { FluidSettingsValues } from "@/components/FluidSettingsPanel";

interface SidebarProps {
  currentPage: Page;
  onNavigate: (page: Page) => void;
  onPreload?: (page: Page) => void;
  onVersionTrigger?: () => void;
  fluidSurface?: FluidSurfaceHandle | null;
  backgroundType?: FluidSettingsValues["backgroundType"];
}

interface ClickTip {
  x: number;
  y: number;
  text: string;
}

const navLabels: Record<Language, Record<Page, string>> = {
  zh: {
    dashboard: "仪表盘",
    displayresolution: "屏幕分辨率",
    win32priority: "Win32 优先级",
    appcpupriority: "应用 CPU 优先级",
    musicmanager: "音乐管理器",
    backupcenter: "显卡名称",
    ncmstudio: "NCM 解码",
    settings: "设置",
  },
  en: {
    dashboard: "Dashboard",
    displayresolution: "Display Resolution",
    win32priority: "Win32 Priority",
    appcpupriority: "App CPU Priority",
    musicmanager: "Music Manager",
    backupcenter: "GPU Name",
    ncmstudio: "NCM Studio",
    settings: "Settings",
  },
};

const navItems: { id: Page; icon: React.ReactNode }[] = [
  { id: "dashboard", icon: <LayoutDashboard size={18} /> },
  { id: "displayresolution", icon: <ScanLine size={18} /> },
  { id: "backupcenter", icon: <MonitorCog size={18} /> },
  { id: "win32priority", icon: <Cpu size={18} /> },
  { id: "appcpupriority", icon: <Gauge size={18} /> },
  { id: "musicmanager", icon: <Music size={18} /> },
  { id: "ncmstudio", icon: <FileAudio size={18} /> },
  { id: "settings", icon: <Settings size={18} /> },
];

const FLUID_CANVAS_ZOOM = 1.1;

function updateItemGlow(el: HTMLElement, cx: number, cy: number) {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return;
  const px = ((cx - r.left) / r.width) * 100;
  const py = ((cy - r.top) / r.height) * 100;
  el.style.setProperty("--btn-gx", px + "%");
  el.style.setProperty("--btn-gy", py + "%");
  el.style.setProperty("--btn-go", "1");
}

function clearItemGlow(el: HTMLElement) {
  el.style.setProperty("--btn-go", "0");
}

const SIDEBAR_LENS_MAP_WIDTH = 512;
const SIDEBAR_LENS_MAP_HEIGHT = 128;

/**
 * 复刻 LUMA PIXEL `liquid_glass.cpp` 的超椭圆胶囊 SDF (`sdSuperellipse`)：
 * 胶囊采用各向同性 Luma 连续曲线圆角（n = 2.75，圆角半径 r = min(halfW, halfH)），
 * 返回像素坐标相对胶囊边界的有向距离（内部 < 0，外部 >= 0）。
 */
function sdSuperellipseCapsule(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  r: number,
  n: number,
): number {
  const clampedR = Math.min(r, Math.min(halfW, halfH));
  const innerX = Math.max(halfW - clampedR, 0);
  const innerY = Math.max(halfH - clampedR, 0);
  const dx = Math.abs(px) - innerX;
  const dy = Math.abs(py) - innerY;
  if (dx > 0 && dy > 0) {
    const qx = Math.max(dx / clampedR, 1e-5);
    const qy = Math.max(dy / clampedR, 1e-5);
    const qNorm = (qx ** n + qy ** n) ** (1 / n);
    return (qNorm - 1) * clampedR;
  }
  return Math.max(dx, dy) - clampedR;
}

function sdfCapsuleGradient(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  r: number,
  n: number,
): [number, number] {
  const h = 0.75;
  const gx =
    sdSuperellipseCapsule(px + h, py, halfW, halfH, r, n) -
    sdSuperellipseCapsule(px - h, py, halfW, halfH, r, n);
  const gy =
    sdSuperellipseCapsule(px, py + h, halfW, halfH, r, n) -
    sdSuperellipseCapsule(px, py - h, halfW, halfH, r, n);
  const len = Math.hypot(gx, gy);
  return len > 1e-5 ? [gx / len, gy / len] : [0, -1];
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/**
 * 基于 LUMA `liquid_glass.cpp` 的弯曲液面（meniscus）物理光学生成位移图与精确超椭圆遮罩：
 * - 中心区保持中性清晰（不糊字），仅边缘 bevel 带沿超椭圆 SDF 法线折射
 * - maskUrl 提供像素级超椭圆胶囊 alpha 遮罩，避免 Chromium backdrop-filter / blur 图层动画期间溢出矩形边角
 */
function generateSidebarLensAssets(): { mapUrl: string; maskUrl: string; maskCanvas: HTMLCanvasElement | null } {
  if (typeof document === "undefined") return { mapUrl: "", maskUrl: "", maskCanvas: null };

  const canvas = document.createElement("canvas");
  canvas.width = SIDEBAR_LENS_MAP_WIDTH;
  canvas.height = SIDEBAR_LENS_MAP_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { mapUrl: "", maskUrl: "", maskCanvas: null };

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = SIDEBAR_LENS_MAP_WIDTH;
  maskCanvas.height = SIDEBAR_LENS_MAP_HEIGHT;
  const maskCtx = maskCanvas.getContext("2d");

  const image = ctx.createImageData(canvas.width, canvas.height);
  const data = image.data;
  const maskImage = maskCtx ? maskCtx.createImageData(maskCanvas.width, maskCanvas.height) : null;
  const maskData = maskImage?.data;

  const halfW = canvas.width / 2;
  const halfH = canvas.height / 2;
  const cornerR = halfH;
  const exponent = 2.75;
  const bevelWidth = Math.min(halfH * 0.64, 42);

  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const index = (y * canvas.width + x) * 4;
      const px = x + 0.5 - halfW;
      const py = y + 0.5 - halfH;
      const dist = sdSuperellipseCapsule(px, py, halfW, halfH, cornerR, exponent);

      if (maskData) {
        maskData[index] = 255;
        maskData[index + 1] = 255;
        maskData[index + 2] = 255;
        maskData[index + 3] = dist >= 0 ? 0 : clampByte(255 * Math.min(1, -dist / 1.5));
      }

      if (dist >= 0) {
        data[index] = 128;
        data[index + 1] = 128;
        data[index + 2] = 0;
        data[index + 3] = 255;
        continue;
      }

      const depth = -dist;
      const edgeT = Math.max(0, Math.min(1, depth / bevelWidth));
      // 外缘 1.5px 柔化避免边界锯齿，内部保留中心透明可读性
      const rimAA = depth < 1.5 ? depth / 1.5 : 1;
      const bevelCurve = (1 - edgeT) ** 1.8 * rimAA;
      const [gx, gy] = sdfCapsuleGradient(px, py, halfW, halfH, cornerR, exponent);

      // 沿法线向内弯折采样，水平仅在左右圆角帽处明显，避免直边横向拉扯文字
      const dispX = -gx * bevelCurve;
      const dispY = -gy * bevelCurve;

      data[index] = clampByte(128 + 127 * dispX);
      data[index + 1] = clampByte(128 + 127 * dispY);
      data[index + 2] = clampByte(255 * bevelCurve);
      data[index + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  if (maskCtx && maskImage) {
    maskCtx.putImageData(maskImage, 0, 0);
  }
  return {
    mapUrl: canvas.toDataURL("image/png"),
    maskUrl: maskCtx ? maskCanvas.toDataURL("image/png") : "",
    maskCanvas: maskCtx ? maskCanvas : null,
  };
}

function SidebarLiquidLensFilter({ mapUrl }: { mapUrl: string }) {

  return (
    <svg
      aria-hidden="true"
      style={{
        position: "absolute",
        width: 0,
        height: 0,
        overflow: "hidden",
        pointerEvents: "none",
      }}
    >
      <defs>
        <filter
          id="sidebar-liquid-refract"
          filterUnits="objectBoundingBox"
          primitiveUnits="objectBoundingBox"
          x="-0.15"
          y="-0.3"
          width="1.3"
          height="1.6"
          colorInterpolationFilters="sRGB"
        >
          {mapUrl && (
            <feImage
              href={mapUrl}
              xlinkHref={mapUrl}
              x="0"
              y="0"
              width="1"
              height="1"
              preserveAspectRatio="none"
              result="sidebarDispMap"
            />
          )}
          <feDisplacementMap
            in="SourceGraphic"
            in2="sidebarDispMap"
            scale="0.022"
            xChannelSelector="R"
            yChannelSelector="G"
            result="sidebarDispR"
          />
          <feColorMatrix
            in="sidebarDispR"
            type="matrix"
            values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="sidebarRed"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="sidebarDispMap"
            scale="0.028"
            xChannelSelector="R"
            yChannelSelector="G"
            result="sidebarDispG"
          />
          <feColorMatrix
            in="sidebarDispG"
            type="matrix"
            values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="sidebarGreen"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="sidebarDispMap"
            scale="0.036"
            xChannelSelector="R"
            yChannelSelector="G"
            result="sidebarDispB"
          />
          <feColorMatrix
            in="sidebarDispB"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="sidebarBlue"
          />
          <feBlend in="sidebarRed" in2="sidebarGreen" mode="screen" result="sidebarRG" />
          <feBlend in="sidebarRG" in2="sidebarBlue" mode="screen" />
        </filter>
      </defs>
    </svg>
  );
}

function SidebarItemGlow() {
  return (
    <div className="sidebar-nav-item-glow" aria-hidden="true">
      <span className="glow-apex" />
      <span className="glow-rim" />
      <span className="glow-specular" />
      <span className="glow-diffuse" />
    </div>
  );
}

export default function Sidebar({ currentPage, onNavigate, onPreload, onVersionTrigger, fluidSurface, backgroundType = "fluid" }: SidebarProps) {
  const { mapUrl: lensMapUrl, maskUrl: capsuleMaskUrl, maskCanvas: capsuleMaskCanvas } = useMemo(() => generateSidebarLensAssets(), []);
  const { lang } = useLanguage();
  const { settings } = useTheme();
  const { isDeveloperMode, registerVersionClick, lock } = useDevUnlock();
  const { confirm } = useConfirm();
  const [clickTip, setClickTip] = useState<ClickTip | null>(null);
  const [hoveredNavId, setHoveredNavId] = useState<Page | null>(null);
  const [isArriving, setIsArriving] = useState(false);
  const [isHoverFading, setIsHoverFading] = useState(false);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tipKeyRef = useRef(0);
  const tipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 列表容器与各个条目的 DOM 引用
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<Page, HTMLButtonElement | null>>>({});

  // 长按拖动与选中胶囊动画状态
  const [isDragging, setIsDragging] = useState(false);
  const [dragTargetId, setDragTargetId] = useState<Page | null>(null);
  const [pillHeight, setPillHeight] = useState(36);
  const pillTargetY = useMotionValue(0);
  const pillY = useSpring(pillTargetY, { stiffness: 440, damping: 32, mass: 1 });

  // 水滴液体物理拉伸与晃动弹簧 (Luma 欠阻尼弹簧，停下时产生自然水滴晃动)
  const rawScaleX = useMotionValue(1);
  const rawScaleY = useMotionValue(1);
  const liquidScaleX = useSpring(rawScaleX, { stiffness: 400, damping: 24.8, mass: 0.8 });
  const liquidScaleY = useSpring(rawScaleY, { stiffness: 360, damping: 22, mass: 0.85 });

  const lastMoveInfoRef = useRef<{ y: number; time: number }>({ y: 0, time: 0 });
  const stopJiggleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isDraggingRef = useRef(false);
  const dragTargetIdRef = useRef<Page | null>(null);
  const dragJustEndedRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStartInfoRef = useRef<{ startX: number; startY: number; pageId: Page } | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const isMountedRef = useRef(false);
  const fluidCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fluidScratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fluidPaintFrameRef = useRef<number | null>(null);

  const stopFluidPaint = useCallback(() => {
    if (fluidPaintFrameRef.current !== null) {
      cancelAnimationFrame(fluidPaintFrameRef.current);
      fluidPaintFrameRef.current = null;
    }
    const canvas = fluidCanvasRef.current;
    if (canvas) {
      const context = canvas.getContext("2d");
      context?.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 1;
      canvas.height = 1;
    }
    if (fluidScratchCanvasRef.current) {
      fluidScratchCanvasRef.current.width = 1;
      fluidScratchCanvasRef.current.height = 1;
    }
  }, []);

  const paintFluidFrame = useCallback(() => {
    if (!isDraggingRef.current || !fluidSurface || !fluidCanvasRef.current) {
      fluidPaintFrameRef.current = null;
      return;
    }

    const canvas = fluidCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      fluidPaintFrameRef.current = requestAnimationFrame(paintFluidFrame);
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const pad = 24;
    const zoomW = (rect.width + pad * 2) / FLUID_CANVAS_ZOOM;
    const zoomH = (rect.height + pad * 2) / FLUID_CANVAS_ZOOM;
    const paddedRect = new DOMRect(
      rect.left + rect.width / 2 - zoomW / 2,
      rect.top + rect.height / 2 - zoomH / 2,
      zoomW,
      zoomH,
    );

    let scratch = fluidScratchCanvasRef.current;
    if (!scratch) {
      scratch = document.createElement("canvas");
      fluidScratchCanvasRef.current = scratch;
    }
    fluidSurface.paint(scratch, paddedRect);

    const pixelW = Math.max(1, Math.ceil(rect.width * dpr));
    const pixelH = Math.max(1, Math.ceil(rect.height * dpr));
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }

    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      ctx.globalCompositeOperation = "source-over";
      ctx.filter = "blur(20px) saturate(1.42) contrast(1.06) brightness(0.90)";
      ctx.drawImage(scratch, -pad, -pad, rect.width + pad * 2, rect.height + pad * 2);
      ctx.filter = "none";
      if (capsuleMaskCanvas) {
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(capsuleMaskCanvas, 0, 0, rect.width, rect.height);
      }
      ctx.restore();
    }

    fluidPaintFrameRef.current = requestAnimationFrame(paintFluidFrame);
  }, [fluidSurface, capsuleMaskCanvas]);

  useEffect(() => {
    stopFluidPaint();
    if (!isDragging || !fluidSurface) return;
    fluidPaintFrameRef.current = requestAnimationFrame(paintFluidFrame);
    return stopFluidPaint;
  }, [isDragging, fluidSurface, paintFluidFrame, stopFluidPaint]);

  // 清理所有计时器与拖拽监听
  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
      if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (stopJiggleTimerRef.current) clearTimeout(stopJiggleTimerRef.current);
      stopFluidPaint();
    };
  }, [stopFluidPaint]);

  // 获取特定页面的 DOM 几何位置
  const getItemMetrics = useCallback((page: Page) => {
    const el = itemRefs.current[page];
    if (!el || !listRef.current) return null;
    return {
      top: el.offsetTop,
      height: el.offsetHeight,
      centerY: el.offsetTop + el.offsetHeight / 2,
    };
  }, []);

  // 根据列表相对 Y 坐标寻找最接近的条目
  const findItemByY = useCallback((y: number) => {
    const visible = navItems.filter((item) => item.id !== "ncmstudio" || isDeveloperMode);
    let closestPage: Page = currentPage;
    let minDiff = Infinity;
    for (const item of visible) {
      const el = itemRefs.current[item.id];
      if (!el) continue;
      const centerY = el.offsetTop + el.offsetHeight / 2;
      const diff = Math.abs(y - centerY);
      if (diff < minDiff) {
        minDiff = diff;
        closestPage = item.id;
      }
    }
    return closestPage;
  }, [currentPage, isDeveloperMode]);

  const skipPillAnimationRef = useRef(false);

  // 解锁动画抵达与交接监听：水滴展开后直接就地接管为真实 Active 选中胶囊，绝无从顶部滑落的冲突与闪烁
  useEffect(() => {
    const handleArrival = () => {
      setIsArriving(true);
    };
    const handleHandoff = () => {
      setIsArriving(false);
      skipPillAnimationRef.current = true;
      const ncmMetrics = getItemMetrics("ncmstudio");
      if (ncmMetrics) {
        setPillHeight(ncmMetrics.height);
        pillTargetY.set(ncmMetrics.top);
        pillY.jump(ncmMetrics.top);
      } else {
        const ncmEl = document.querySelector<HTMLElement>('[data-nav-id="ncmstudio"]');
        if (ncmEl) {
          setPillHeight(ncmEl.offsetHeight);
          pillTargetY.set(ncmEl.offsetTop);
          pillY.jump(ncmEl.offsetTop);
        }
      }
    };
    window.addEventListener("codexa-unlock-arrival", handleArrival);
    window.addEventListener("codexa-unlock-handoff", handleHandoff);
    return () => {
      window.removeEventListener("codexa-unlock-arrival", handleArrival);
      window.removeEventListener("codexa-unlock-handoff", handleHandoff);
    };
  }, [getItemMetrics, pillTargetY, pillY]);

  // 当当前页面改变、紧凑模式切换或开发者模式切换时，同步选中胶囊位置
  useEffect(() => {
    if (isDraggingRef.current) return;
    const updatePos = () => {
      const metrics = getItemMetrics(currentPage);
      if (metrics) {
        setPillHeight(metrics.height);
        if (!isMountedRef.current || skipPillAnimationRef.current) {
          pillTargetY.set(metrics.top);
          pillY.jump(metrics.top);
          skipPillAnimationRef.current = false;
          isMountedRef.current = true;
        } else {
          animate(pillTargetY, metrics.top, {
            type: "spring",
            stiffness: 380,
            damping: 30,
            mass: 0.8,
          });
        }
      }
    };
    const raf = requestAnimationFrame(updatePos);
    return () => cancelAnimationFrame(raf);
  }, [currentPage, settings.compactMode, isDeveloperMode, getItemMetrics, pillTargetY, pillY]);

  // 激活长按拖拽模式 (计算胶囊 Y 坐标)
  const activateDrag = useCallback((clientY: number) => {
    if (isDraggingRef.current) return;
    isDraggingRef.current = true;
    setIsDragging(true);
    Object.values(itemRefs.current).forEach((el) => {
      if (el) clearItemGlow(el);
    });
    lastMoveInfoRef.current = { y: clientY, time: performance.now() };

    // 激活瞬间轻微压扁，宽度不超过侧边栏边界
    rawScaleX.set(1);
    rawScaleY.set(0.97);
    setTimeout(() => {
      rawScaleX.set(1);
      rawScaleY.set(1);
    }, 50);

    if (listRef.current) {
      const listRect = listRef.current.getBoundingClientRect();
      const relativeY = clientY - listRect.top;
      const metrics = getItemMetrics(currentPage);
      const h = metrics ? metrics.height : 36;
      const dragH = h + 16;

      const minTop = 0;
      const maxTop = Math.max(minTop, listRect.height - dragH);

      const targetY = Math.max(minTop, Math.min(maxTop, relativeY - dragH / 2));
      pillTargetY.set(targetY);

      const hit = findItemByY(relativeY);
      dragTargetIdRef.current = hit;
      setDragTargetId(hit);
      onPreload?.(hit);
    }
  }, [currentPage, isDeveloperMode, getItemMetrics, findItemByY, onPreload, pillTargetY, rawScaleX, rawScaleY]);

  // 指针按下：判定短按点击 vs 长按拖动
  const handlePointerDown = useCallback((e: React.PointerEvent, page: Page) => {
    if (e.button !== 0) return;

    // 防止上次失焦或异常状态残留监听
    activeDragCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    const pointerTarget = e.currentTarget;
    const pointerId = e.pointerId;
    dragStartInfoRef.current = { startX, startY, pageId: page };

    try {
      pointerTarget.setPointerCapture(pointerId);
    } catch {}

    // 160ms 长按检测定时器
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      activateDrag(startY);
    }, 160);

    let finished = false;
    const finishInteraction = (commitNavigation: boolean) => {
      if (finished) return;
      finished = true;
      cleanupListeners();

      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      try {
        if (pointerTarget.hasPointerCapture(pointerId)) {
          pointerTarget.releasePointerCapture(pointerId);
        }
      } catch {}

      if (isDraggingRef.current) {
        dragJustEndedRef.current = true;
        setTimeout(() => {
          dragJustEndedRef.current = false;
        }, 140);

        if (stopJiggleTimerRef.current) {
          clearTimeout(stopJiggleTimerRef.current);
          stopJiggleTimerRef.current = null;
        }
        animate(rawScaleY, 1, { duration: 0.18, ease: "easeOut" });
        animate(rawScaleX, 1, { duration: 0.18, ease: "easeOut" });

        const targetPage = commitNavigation ? (dragTargetIdRef.current || page) : currentPage;
        isDraggingRef.current = false;
        setIsDragging(false);
        setDragTargetId(null);

        // 弹簧吸附至目标项（失焦取消则平滑回弹到当前页）
        const finalMetrics = getItemMetrics(targetPage);
        if (finalMetrics) {
          animate(pillTargetY, finalMetrics.top, springSnappy);
        }

        if (commitNavigation) {
          onNavigate(targetPage);
        }
      }

      dragStartInfoRef.current = null;
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!dragStartInfoRef.current) return;

      // 鼠标按键已在窗口外或失焦期间松开但未收到 pointerup 时立即收尾
      if ((moveEvent.buttons & 1) === 0) {
        finishInteraction(true);
        return;
      }

      const deltaX = Math.abs(moveEvent.clientX - startX);
      const deltaY = Math.abs(moveEvent.clientY - startY);

      if (!isDraggingRef.current) {
        // 拖动位移超过阈值立即进入拖拽模式
        if (deltaY > 5 || (deltaY > 3 && deltaY > deltaX)) {
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          activateDrag(moveEvent.clientY);
        }
        return;
      }

      // 处于拖拽状态
      moveEvent.preventDefault();

      // 水滴液体物理微拉伸与速度计算
      const now = performance.now();
      const dt = Math.max(1, now - lastMoveInfoRef.current.time);
      const dy = moveEvent.clientY - lastMoveInfoRef.current.y;
      lastMoveInfoRef.current = { y: moveEvent.clientY, time: now };

      const speed = Math.abs(dy / dt);
      const stretch = Math.min(0.08, speed * 0.030);
      rawScaleY.set(1 + stretch);
      rawScaleX.set(Math.max(0.97, 1 - stretch * 0.35));

      // 拖动骤停检测：40ms 无位移判定为物理骤停，触发自然水滴轻微晃动 (Jiggle / Wobble)
      if (stopJiggleTimerRef.current) clearTimeout(stopJiggleTimerRef.current);
      stopJiggleTimerRef.current = setTimeout(() => {
        if (!isDraggingRef.current) return;
        const currentY = rawScaleY.get();
        const currentX = rawScaleX.get();
        animate(rawScaleY, [currentY, 0.96, 1.04, 0.98, 1.01, 1], {
          duration: 0.38,
          ease: "easeOut",
        });
        animate(rawScaleX, [currentX, 0.99, 1, 0.995, 1], {
          duration: 0.38,
          ease: "easeOut",
        });
      }, 40);

      if (!listRef.current) return;
      const listRect = listRef.current.getBoundingClientRect();
      const relativeY = moveEvent.clientY - listRect.top;

      const minTop = 0;

      const currentMetrics = getItemMetrics(currentPage);
      const h = currentMetrics ? currentMetrics.height : 36;
      const dragH = h + 16;
      const maxTop = Math.max(minTop, listRect.height - dragH);
      const targetY = Math.max(minTop, Math.min(maxTop, relativeY - dragH / 2));
      pillTargetY.set(targetY);

      // 计算当前命中条目（“拖到那里选中那里”）
      const hit = findItemByY(relativeY);
      if (hit !== dragTargetIdRef.current) {
        dragTargetIdRef.current = hit;
        setDragTargetId(hit);
        onPreload?.(hit);
      }
    };

    const handleCommitUp = () => finishInteraction(true);
    const handleCancelDrag = () => finishInteraction(false);
    const handleVisibilityChange = () => {
      if (document.hidden) finishInteraction(false);
    };

    const cleanupListeners = () => {
      window.removeEventListener("pointermove", handlePointerMove, true);
      window.removeEventListener("pointerup", handleCommitUp, true);
      window.removeEventListener("mouseup", handleCommitUp, true);
      window.removeEventListener("pointercancel", handleCancelDrag, true);
      window.removeEventListener("blur", handleCancelDrag);
      window.removeEventListener("contextmenu", handleCancelDrag, true);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (activeDragCleanupRef.current === cleanupListeners) {
        activeDragCleanupRef.current = null;
      }
    };

    activeDragCleanupRef.current = cleanupListeners;
    window.addEventListener("pointermove", handlePointerMove, { passive: false, capture: true });
    window.addEventListener("pointerup", handleCommitUp, true);
    window.addEventListener("mouseup", handleCommitUp, true);
    window.addEventListener("pointercancel", handleCancelDrag, true);
    window.addEventListener("blur", handleCancelDrag);
    window.addEventListener("contextmenu", handleCancelDrag, true);
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }, [activateDrag, currentPage, getItemMetrics, findItemByY, onPreload, onNavigate, pillTargetY, rawScaleX, rawScaleY]);

  const handleItemEnter = useCallback((id: Page) => {
    if (isDraggingRef.current) return;
    if (fadeTimerRef.current) {
      clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    setIsHoverFading(false);
    setHoveredNavId(id);
    onPreload?.(id);
  }, [onPreload]);

  const handleListLeave = useCallback(() => {
    Object.values(itemRefs.current).forEach((el) => {
      if (el) clearItemGlow(el);
    });
    if (isDraggingRef.current) return;
    if (!hoveredNavId) return;
    setIsHoverFading(true);
    if (fadeTimerRef.current) {
      clearTimeout(fadeTimerRef.current);
    }
    fadeTimerRef.current = setTimeout(() => {
      setHoveredNavId(null);
      setIsHoverFading(false);
      fadeTimerRef.current = null;
    }, 280);
  }, [hoveredNavId]);

  const handleItemMouseMove = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    if (isDraggingRef.current) return;
    updateItemGlow(e.currentTarget, e.clientX, e.clientY);
  }, []);

  const handleItemMouseEnter = useCallback((e: React.MouseEvent<HTMLButtonElement>, id: Page) => {
    handleItemEnter(id);
    if (isDraggingRef.current) return;
    updateItemGlow(e.currentTarget, e.clientX, e.clientY);
  }, [handleItemEnter]);

  const handleItemMouseLeave = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    clearItemGlow(e.currentTarget);
  }, []);

  const handleVersionClick = useCallback(async (e: React.MouseEvent) => {
    if (isDeveloperMode) {
      const ok = await confirm({
        title: lang === "zh" ? "退出开发者模式？" : "Exit Developer Mode?",
        confirmLabel: lang === "zh" ? "退出" : "Exit",
        cancelLabel: lang === "zh" ? "取消" : "Cancel",
        danger: true,
      });
      if (ok) await lock();
      return;
    }

    const { remaining, triggered } = registerVersionClick();
    if (triggered) {
      if (tipTimerRef.current) { clearTimeout(tipTimerRef.current); tipTimerRef.current = null; }
      setClickTip(null);
      onVersionTrigger?.();
      return;
    }

    if (tipTimerRef.current) {
      clearTimeout(tipTimerRef.current);
      tipTimerRef.current = null;
    }

    const msg = lang === "zh"
      ? `还需点击 ${remaining} 次`
      : `${remaining} more clicks`;
    const offsetX = (Math.random() - 0.5) * 48;
    const offsetY = (Math.random() - 0.5) * 20;
    tipKeyRef.current++;
    setClickTip({
      x: e.clientX + 16 + offsetX,
      y: e.clientY - 40 + offsetY,
      text: msg,
    });

    tipTimerRef.current = setTimeout(() => {
      tipTimerRef.current = null;
      setClickTip(null);
    }, 1500);
  }, [isDeveloperMode, registerVersionClick, onVersionTrigger, lang, confirm, lock]);

  return (
    <GlassSurface
      tier="regular"
      styleOverrides={{ radius: 0, shadow: "none" }}
      style={{
        width: "var(--sidebar-width)",
        minWidth: 180,
        maxWidth: 320,
        display: "flex",
        flexDirection: "column",
        padding: settings.compactMode ? "8px 8px" : "12px 10px",
        borderRight: "1px solid var(--border-color)",
        borderTop: "none",
        borderBottom: "none",
        borderLeft: "none",
        gap: settings.compactMode ? 3 : 5,
        flexShrink: 0,
        borderRadius: 0,
      }}
      onMouseLeave={handleListLeave}
    >
      <div
        ref={listRef}
        className={`sidebar-nav-list${isDragging ? " is-dragging" : ""}`}
        onMouseLeave={handleListLeave}
        style={{
          gap: settings.compactMode ? 3 : 5,
          ...(capsuleMaskUrl ? ({ ["--sidebar-capsule-mask" as string]: `url("${capsuleMaskUrl}")` }) : {}),
        }}
      >
        <SidebarLiquidLensFilter mapUrl={lensMapUrl} />

        {/* 拖拽态 LUMA 流体玻璃底座：流体背景开启时实时采样底层流体画布，避免被侧边栏 Backdrop Root 阻隔 */}
        <motion.div
          className={`sidebar-nav-active-pill${isDragging ? " dragging" : ""}${isDragging && fluidSurface ? " fluid" : ""}${isDragging ? ` ${backgroundType}` : ""}`}
          animate={{
            left: isDragging ? -2 : 0,
            right: isDragging ? -2 : 0,
            height: isDragging ? pillHeight + 16 : pillHeight,
          }}
          style={{
            top: 0,
            y: pillY,
            scaleX: liquidScaleX,
            scaleY: liquidScaleY,
          }}
          transition={{
            left: springSnappy,
            right: springSnappy,
            height: springSnappy,
          }}
          aria-hidden="true"
        >
          {isDragging && (
            <>
              {fluidSurface && (
                <canvas
                  ref={fluidCanvasRef}
                  className="sidebar-nav-active-pill-fluid"
                  aria-hidden="true"
                />
              )}
              <span className="sidebar-nav-active-pill-refract" />
            </>
          )}
        </motion.div>

        {navItems.map((item) => {
          if (item.id === "ncmstudio" && !isDeveloperMode) return null;
          const isItemActive = currentPage === item.id;
          const isDragTarget = isDragging && dragTargetId === item.id;
          const isNcmArriving = isArriving && item.id === "ncmstudio";
          const isHovered = !isNcmArriving && hoveredNavId === item.id && !isDragging;
          const isNewNcm = item.id === "ncmstudio";
          return (
            <motion.button
              key={item.id}
              ref={(el) => {
                itemRefs.current[item.id] = el;
              }}
              className={`sidebar-nav-item${isItemActive && !isDragging ? " active" : ""}${isDragTarget ? " drag-target" : ""}${isHovered && !isHoverFading ? " hovered" : ""}`}
              onPointerDown={(e) => handlePointerDown(e, item.id)}
              onClick={() => {
                if (dragJustEndedRef.current || isDraggingRef.current) return;
                onNavigate(item.id);
              }}
              onMouseEnter={(e) => handleItemMouseEnter(e, item.id)}
              onMouseMove={handleItemMouseMove}
              onMouseLeave={handleItemMouseLeave}
              initial={isNewNcm ? { opacity: 0 } : undefined}
              animate={isNewNcm ? { opacity: 1 } : undefined}
              transition={isNewNcm ? springSnappy : undefined}
              style={{
                padding: settings.compactMode ? "7px 14px" : "9px 16px",
                fontSize: settings.compactMode ? 12 : 13,
              }}
              data-nav-id={item.id}
            >
              {/* 鼠标悬停时的平滑滑动胶囊指示器 (拖拽时不显示) */}
              {isHovered && (
                <motion.div
                  layoutId="sidebar-hover-pill"
                  className={`sidebar-nav-hover-pill${isHoverFading ? " fading" : ""}`}
                  transition={springSnappy}
                />
              )}

              {/* 跟随鼠标移动最新 Liquid Glass 光晕 (非拖拽态显现) */}
              {!isDragging && <SidebarItemGlow />}

              <span
                className="sidebar-nav-icon"
                style={{
                  color: isDragTarget || isItemActive ? "var(--text-primary)" : undefined,
                  transform: isDragTarget ? "scale(1.06)" : undefined,
                  transition: "color 0.16s ease, transform 0.16s ease",
                }}
              >
                {item.icon}
              </span>
              <span
                className="sidebar-nav-label"
                style={{
                  color: isDragTarget || isItemActive ? "var(--text-primary)" : undefined,
                  fontWeight: isDragTarget || isItemActive ? 600 : 500,
                  transform: isDragTarget ? "scale(1.03)" : undefined,
                  transformOrigin: "left center",
                  transition: "color 0.16s ease, font-weight 0.16s ease, transform 0.16s ease",
                }}
              >
                {navLabels[lang][item.id]}
              </span>
            </motion.button>
          );
        })}

        {/* UI 折射层位于导航内容之上，保持中心锐利可读，只对边缘环带产生 SDF 弯折与轻微色散 */}
        {isDragging && (
          <motion.div
            className={`sidebar-nav-ui-lens ${backgroundType}`}
            animate={{
              left: -2,
              right: -2,
              height: pillHeight + 16,
            }}
            style={{
              top: 0,
              y: pillY,
              scaleX: liquidScaleX,
              scaleY: liquidScaleY,
            }}
            transition={{
              left: springSnappy,
              right: springSnappy,
              height: springSnappy,
            }}
            aria-hidden="true"
          />
        )}

      </div>

      <div style={{ flex: 1 }} />

      <GlassTooltip text={isDeveloperMode ? (lang === "zh" ? "点击退出开发者模式" : "Click to exit Developer Mode") : ""}>
        <div
          onClick={handleVersionClick}
          style={{
            padding: settings.compactMode ? "8px 10px" : "12px 14px",
            fontSize: 11,
            color: isDeveloperMode ? "var(--accent)" : "var(--text-tertiary)",
            textAlign: "center",
            cursor: "pointer",
            userSelect: "none",
            transition: "color 0.2s",
            width: "100%",
          }}
        >
          {"CodeXa Studio V" + APP_VERSION}
          {isDeveloperMode && (
            <span style={{ fontSize: 9, display: "block", marginTop: 2, opacity: 0.6 }}>
              {lang === "zh" ? "开发者模式" : "Dev Mode"}
            </span>
          )}
        </div>
      </GlassTooltip>

      {createPortal(
        <AnimatePresence>
          {clickTip && (
            <motion.div
              key={tipKeyRef.current}
              initial={{ opacity: 0, y: -6, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.88 }}
              transition={springBouncy}
              style={{
                position: "fixed",
                left: clickTip.x,
                top: clickTip.y,
                zIndex: 99999,
                pointerEvents: "none",
                backdropFilter: "blur(32px) saturate(2.2)",
                WebkitBackdropFilter: "blur(32px) saturate(2.2)",
                background: "rgba(18,18,28,0.40)",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 9999,
                cornerShape: "var(--capsule-shape, superellipse(1.46))",
                padding: "6px 14px",
                fontSize: 13,
                fontWeight: 500,
                color: "rgba(255,255,255,0.92)",
                whiteSpace: "nowrap",
                boxShadow: "0 6px 20px rgba(0,0,0,0.18)",
              }}
            >
              {clickTip.text}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </GlassSurface>
  );
}
