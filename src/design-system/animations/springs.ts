/**
 * Luma Spring Animation System
 *
 * Spring-based animation presets for Framer Motion, derived from
 * Luma's underdamped stepSpring (omega, zeta) and critically damped
 * jackalSmooth physics, plus Luma admin-ui CSS curve approximations.
 *
 * Conversion: stiffness = mass * omega^2, damping = 2 * zeta * mass * omega.
 */

import type { Transition, Variants } from "framer-motion";

/* ─── Luma Easing Curves ─── */

/** Luma critically damped response approximation (--motion-ease) */
export const LUMA_EASE = [0.2, 0.88, 0.2, 1] as const;

/** Luma soft exit / overlay easing (--motion-soft) */
export const LUMA_SOFT_EASE = [0.32, 0.72, 0.2, 1] as const;

/* ─── Spring Configurations ─── */

/** Luma critically damped spring (jackalSmooth default, omega=19, zeta=1.0) */
export const springDefault: Transition = {
  type: "spring",
  stiffness: 360,
  damping: 38,
  mass: 1,
};

/** Luma stepSpring signature underdamped spring (omega=24.0, zeta=0.72) */
export const springSnappy: Transition = {
  type: "spring",
  stiffness: 576,
  damping: 34.56,
  mass: 1,
};

/** Luma Dynamic Island / notification pop spring (omega=20.0, zeta=0.62) */
export const springBouncy: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 24.8,
  mass: 1,
};

/** Luma gentle panel / overlay spring (omega=15.0, zeta=0.85) */
export const springGentle: Transition = {
  type: "spring",
  stiffness: 225,
  damping: 25.5,
  mass: 1,
};

/** Luma critically damped card/hover spring (omega=18.0, zeta=1.0) */
export const springSmooth: Transition = {
  type: "spring",
  stiffness: 324,
  damping: 36,
  mass: 1,
};

/** Luma modal / popup scale spring (omega=21.0, zeta=0.69) */
export const scaleBounce: Transition = {
  type: "spring",
  stiffness: 440,
  damping: 29,
  mass: 1,
};

/* ─── Transition Presets ─── */

/** Spring slide-up entry (page-level, cards) */
export const fadeSlideUp: Transition = {
  type: "spring",
  stiffness: 320,
  damping: 32,
  mass: 1,
};

/** Fade only (subtle elements, overlays) */
export const fadeOnly: Transition = {
  duration: 0.26,
  ease: LUMA_EASE,
};

/* ─── Motion Variants ─── */

/** Card / panel entry animation */
export const cardVariants: Variants = {
  hidden: { opacity: 0, y: 12, scale: 0.98 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: springDefault,
  },
  exit: {
    opacity: 0,
    y: -8,
    scale: 0.98,
    transition: { duration: 0.17, ease: LUMA_SOFT_EASE },
  },
};

/** Modal / overlay entry animation */
export const modalVariants: Variants = {
  hidden: { opacity: 0, scale: 0.92 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: scaleBounce,
  },
  exit: {
    opacity: 0,
    scale: 0.95,
    transition: { duration: 0.17, ease: LUMA_SOFT_EASE },
  },
};

/** List item stagger animation */
export const listItemVariants: Variants = {
  hidden: { opacity: 0, x: -8 },
  visible: {
    opacity: 1,
    x: 0,
    transition: springSnappy,
  },
};

/* ─── Interaction Presets ─── */

export const hoverScale = {
  whileHover: { scale: 1.02, transition: springSmooth },
  whileTap: { scale: 0.98, transition: springSnappy },
};

export const hoverLift = {
  whileHover: {
    y: -2,
    boxShadow: "0 8px 30px rgba(0,0,0,0.12)",
    transition: springSmooth,
  },
  whileTap: {
    y: 0,
    boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
    transition: springSnappy,
  },
};
