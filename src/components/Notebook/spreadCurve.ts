/**
 * Quiet editorial 3D gutter arch math for double-page hardcover spreads.
 *
 * Pure and import-free so Node native ESM unit tests can load dependents cleanly.
 * Coordinates use the flat two-page spread space:
 *   left page:  x in [0, 595],   y in [0, 842]
 *   gutter:     x in [595, 615], centered at SPINE_X = 605
 *   right page: x in [615, 1210], y in [0, 842]
 *
 * Near the spine (|x - SPINE_X| < SPREAD_ARCH_SPAN), vertical coordinates gently
 * foreshorten toward the vertical midline (cy = 421), matching the concave dip
 * of an open bound book while staying strictly bijective for pointer hit-testing.
 */

export const SPREAD_PAGE_WIDTH = 595;
export const SPREAD_PAGE_HEIGHT = 842;
export const SPREAD_PAGE_GUTTER = 20;
export const SPREAD_SPINE_X = SPREAD_PAGE_WIDTH + SPREAD_PAGE_GUTTER / 2; // 605
export const SPREAD_TOTAL_WIDTH = SPREAD_PAGE_WIDTH * 2 + SPREAD_PAGE_GUTTER; // 1210
export const SPREAD_MID_Y = SPREAD_PAGE_HEIGHT / 2; // 421

/** Horizontal reach (px) on each side of the spine where the paper smoothly arches down. */
export const SPREAD_ARCH_SPAN = 180;
/** Maximum vertical foreshortening at the spine fold (~11.8px dip top and bottom). */
export const SPREAD_ARCH_DEPTH = 0.028;

/** C2 quintic falloff: 1 at spine fold, smoothly tapering to 0 at |x - spine| >= SPREAD_ARCH_SPAN. */
export function spreadArchFactor(x: number): number {
  const dist = Math.abs(x - SPREAD_SPINE_X);
  if (dist >= SPREAD_ARCH_SPAN) return 0;
  const u = 1 - dist / SPREAD_ARCH_SPAN;
  // Quintic smoothstep: continuous value, 1st, and 2nd derivative at both ends.
  return u * u * u * (u * (u * 6 - 15) + 10);
}

/** First derivative d(archFactor)/dx for smooth local tangent skew. */
function spreadArchFactorDerivative(x: number): number {
  const dx = x - SPREAD_SPINE_X;
  const dist = Math.abs(dx);
  if (dist >= SPREAD_ARCH_SPAN || dist < 1e-6) return 0;
  const u = 1 - dist / SPREAD_ARCH_SPAN;
  const dfdu = 30 * u * u * (u - 1) * (u - 1);
  const dudx = (dx > 0 ? -1 : 1) / SPREAD_ARCH_SPAN;
  return dfdu * dudx;
}

/** Vertical perspective scale factor at spread X (1.0 outside arch zone, 0.972 at spine). */
export function spreadScaleY(x: number): number {
  return 1 - SPREAD_ARCH_DEPTH * spreadArchFactor(x);
}

/** Maps a flat double-page spread point into its curved 3D-foreshortened visual position. */
export function flatToSpreadPoint(x: number, y: number): { x: number; y: number } {
  const scale = spreadScaleY(x);
  if (scale === 1) return { x, y };
  return { x, y: SPREAD_MID_Y + (y - SPREAD_MID_Y) * scale };
}

/** Exact inverse of `flatToSpreadPoint` for pen/pointer input and hit-testing. */
export function spreadToFlatPoint(x: number, y: number): { x: number; y: number } {
  const scale = spreadScaleY(x);
  if (scale === 1) return { x, y };
  return { x, y: SPREAD_MID_Y + (y - SPREAD_MID_Y) / scale };
}

/** Local dy/dx slope at a flat spread coordinate (used to softly tilt boxes/text/shapes). */
export function spreadSlopeAt(x: number, y: number): number {
  return (y - SPREAD_MID_Y) * (-SPREAD_ARCH_DEPTH * spreadArchFactorDerivative(x));
}
