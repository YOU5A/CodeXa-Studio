/**
 * GlassPillButton — 统一胶囊按钮组件
 *
 * 封装 theme-pill 按钮的标准样式、光标跟随光晕、选中态发光。
 * 所有 pill 按钮统一使用此组件。
 */

import { useCallback, useRef, useEffect, type ReactNode } from "react";
import { isMouseOverElement, getGlobalMousePos } from "@/utils/mouseTracker";
import { radii, cornerShape } from "../tokens";

export interface GlassPillButtonProps {
  children?: ReactNode;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}

export function GlassPillButton({
  children,
  active = false,
  disabled = false,
  onClick,
  className,
  style,
  title,
}: GlassPillButtonProps) {
  // Stable random seed per mount ? avoids angle jump during re-renders
  const seedRef = useRef<number>(112 + Math.random() * 56);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const isHoveredRef = useRef(false);
  const scrollingRef = useRef(false);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setGlow = useCallback((el: HTMLElement, cx: number, cy: number) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    el.style.setProperty("--pill-gx", ((cx - r.left) / r.width) * 100 + "%");
    el.style.setProperty("--pill-gy", ((cy - r.top) / r.height) * 100 + "%");
    if (!scrollingRef.current) {
      el.style.setProperty("--pill-go", "1");
    }
  }, []);

  const clearGlow = useCallback((el: HTMLElement) => {
    el.style.setProperty("--pill-go", "0");
  }, []);

  useEffect(() => {
    if (disabled) return;

    const handleScroll = () => {
      const curBtn = btnRef.current;
      if (!scrollingRef.current) {
        scrollingRef.current = true;
        if (curBtn) {
          clearGlow(curBtn);
        }
      }

      if (!isMouseOverElement(curBtn)) {
        isHoveredRef.current = false;
      }

      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(() => {
        scrollingRef.current = false;
        if (disabled) return;
        const b = btnRef.current;
        if (!b) return;

        if (!isMouseOverElement(b)) {
          clearGlow(b);
          isHoveredRef.current = false;
          return;
        }

        isHoveredRef.current = true;
        const { x, y } = getGlobalMousePos();
        setGlow(b, x, y);
      }, 150);
    };

    window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    window.addEventListener("wheel", handleScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", handleScroll, { capture: true });
      window.removeEventListener("wheel", handleScroll);
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, [disabled, clearGlow, setGlow]);

  return (
    <button
      ref={btnRef}
      className={`theme-pill${className ? " " + className : ""}`}
      onClick={onClick}
      disabled={disabled}
      onMouseMove={(e) => {
        isHoveredRef.current = true;
        if (scrollingRef.current) return;
        setGlow(e.currentTarget, e.clientX, e.clientY);
      }}
      onMouseEnter={(e) => {
        isHoveredRef.current = true;
        if (scrollingRef.current) return;
        setGlow(e.currentTarget, e.clientX, e.clientY);
      }}
      onMouseLeave={(e) => {
        isHoveredRef.current = false;
        clearGlow(e.currentTarget);
      }}
      title={title}
      style={{
        padding: "5px 14px",
        borderRadius: radii.full,
        cornerShape: cornerShape.capsule,
        border: "none",
        background: active
          ? "var(--glass-vision-active)"
          : "linear-gradient(var(--glass-angle, 135deg), rgba(var(--glass-glow-rgb,255,255,255),0.08) 0%, rgba(var(--glass-glow-rgb,255,255,255),0.01) 45%, rgba(var(--glass-glow-rgb,255,255,255),0.00) 70%, rgba(var(--glass-glow-rgb,255,255,255),0.03) 100%), transparent",
        color: active ? "var(--text-primary)" : "var(--text-secondary)",
        fontSize: 12,
        fontWeight: active ? 600 : 400,
        backdropFilter: "blur(32px) saturate(2.2)",
        WebkitBackdropFilter: "blur(32px) saturate(2.2)",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.4 : 1,
        "--glass-angle": seedRef.current + "deg",
        "--glass-highlight-opacity": "0.08",
        "--glass-noise-opacity": "0.01",
        transition: "all var(--transition-fast)",
        boxShadow: active
          ? "var(--glass-vision-shadow)"
          : "var(--glass-lens-inner-shadow), 0 0 0 1px var(--glass-fresnel-soft, rgba(255,255,255,0.18)), 0 2px 6px rgba(0,0,0,0.06)",
        whiteSpace: "nowrap",
        fontFamily: "inherit",
        outline: "none",
        ...style,
        ...(style?.borderRadius !== undefined && !style?.cornerShape
          ? {
              cornerShape:
                style.borderRadius === "50%"
                  ? cornerShape.round
                  : style.borderRadius === radii.full ||
                    style.borderRadius === "9999px" ||
                    style.borderRadius === "100px"
                    ? cornerShape.capsule
                    : cornerShape.squircle,
            }
          : {}),
      } as React.CSSProperties}
    >
      <span className="theme-pill-glow" />
      <span style={{ position: "relative", zIndex: 2, display: "inline-flex", alignItems: "center", gap: "inherit" }}>{children}</span>
    </button>
  );
}

export default GlassPillButton;
