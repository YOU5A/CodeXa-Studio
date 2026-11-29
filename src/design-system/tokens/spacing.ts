/**
 * Spacing & Layout Tokens
 *
 * Based on a 4px grid. Values in px.
 */

export const space = {
  /** 4px — micro / icon padding */
  1: 4,
  /** 8px — inline gap, compact padding */
  2: 8,
  /** 12px — standard inline gap */
  3: 12,
  /** 16px — standard padding */
  4: 16,
  /** 20px — generous padding, card padding */
  5: 20,
  /** 24px — section padding */
  6: 24,
  /** 32px — layout gap, large padding */
  8: 32,
  /** 40px — section gap */
  10: 40,
  /** 48px — page padding */
  12: 48,
} as const;

export const radii = {
  /** 10px — small elements (tags, chips) */
  sm: 10,
  /** 18px — small surfaces, inputs, ultra-thin */
  md: 18,
  /** 24px — cards, preset tiles, panels */
  lg: 24,
  /** 28px — large panels, cover frames */
  xl: 28,
  /** 34px — modals, elevated surfaces */
  "2xl": 34,
  /** 9999px — Luma continuous-curvature capsule */
  full: 9999,
} as const;

/**
 * Luma continuous-curvature (superellipse) corner tokens.
 * - squircle: superellipse(2) (n = 4) paired with expanded radii for rich continuous shoulders
 * - capsule:  superellipse(1.46) (n ≈ 2.75) matching Luma's continuous-curvature capsule LUT
 * - round:    true circular arc (reserved for 50% circles)
 */
export const cornerSmoothing = 2;
export const capsuleSmoothing = 1.46;

export const cornerShape = {
  squircle: "var(--corner-shape, superellipse(2))",
  capsule: "var(--capsule-shape, superellipse(1.46))",
  round: "round",
} as const;

export const fontSizes = {
  xs:  11,
  sm:  12,
  md:  13,
  lg:  15,
  xl:  18,
  "2xl": 22,
  "3xl": 28,
} as const;

export const iconSizes = {
  sm: 14,
  md: 16,
  lg: 20,
  xl: 24,
} as const;

export const zLayers = {
  base:     0,
  surface:  1,
  overlay:  10,
  sidebar:  20,
  titlebar: 30,
  modal:    50,
  toast:    60,
  tooltip:  70,
} as const;