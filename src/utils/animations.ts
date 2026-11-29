// Shared animation timing, easing, and Luma spring presets for CodeXa Studio
// All components should import from here instead of hardcoding durations/curves.

import type { Transition } from "framer-motion";

export type AnimationSpeed = "normal" | "fast" | "off";
export type SpringPreset = "default" | "snappy" | "pop" | "panel" | "gentle";

/** Luma critically damped response approximation (--motion-ease) */
export const EASE_OUT = [0.2, 0.88, 0.2, 1] as const;

/** Luma soft exit easing (--motion-soft) */
export const EASE_SOFT = [0.32, 0.72, 0.2, 1] as const;

/** Luma Framer Motion spring presets scaled by animationSpeed */
const SPRING_PRESETS: Record<SpringPreset, { stiffness: number; damping: number; mass: number }> = {
  default: { stiffness: 360, damping: 38, mass: 1 },
  snappy:  { stiffness: 576, damping: 34.56, mass: 1 },
  pop:     { stiffness: 400, damping: 24.8, mass: 1 },
  panel:   { stiffness: 320, damping: 32, mass: 1 },
  gentle:  { stiffness: 225, damping: 25.5, mass: 1 },
};

export function getSpringTransition(
  speed: AnimationSpeed,
  preset: SpringPreset = "default",
): Transition {
  if (speed === "off") return { duration: 0 };
  const base = SPRING_PRESETS[preset];
  if (speed === "fast") {
    return {
      type: "spring",
      stiffness: Math.round(base.stiffness * 1.5),
      damping: Number((base.damping * Math.sqrt(1.5)).toFixed(2)),
      mass: base.mass,
    };
  }
  return {
    type: "spring",
    stiffness: base.stiffness,
    damping: base.damping,
    mass: base.mass,
  };
}

/** Duration for page-level transitions (entry/exit, page switch) */
export function getAnimDuration(speed: AnimationSpeed): number {
  switch (speed) {
    case "off":  return 0;
    case "fast": return 0.17;
    default:     return 0.42;
  }
}

/** Duration for micro-interactions (buttons, hover, taps) */
export function getMicroDuration(speed: AnimationSpeed): number {
  switch (speed) {
    case "off":  return 0;
    case "fast": return 0.10;
    default:     return 0.17;
  }
}

/** CSS variable values for transition durations (matches Luma admin-ui tokens) */
export function getCssTransitionValues(speed: AnimationSpeed) {
  if (speed === "off") {
    return { fast: "0ms", normal: "0ms", slow: "0ms" };
  }
  return {
    fast:   speed === "fast" ? "90ms"  : "170ms",
    normal: speed === "fast" ? "150ms" : "260ms",
    slow:   speed === "fast" ? "240ms" : "420ms",
  };
}
