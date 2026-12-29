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
export const SPREAD_ARCH_SPAN = 200;
/** Maximum vertical foreshortening at the spine fold (~15.2px dip top and bottom). */
export const SPREAD_ARCH_DEPTH = 0.036;

/** Virtual 3D dip depth (px) at the spine fold for physical surface normal & N·L shading. */
const SPREAD_VIRTUAL_DEPTH = 28;
/** Subtle outward arch crown height (px) on the shoulder before dipping into the gutter. */
const SPREAD_VIRTUAL_CREST = 3.2;
/** Normalized peak scale for crest(u) = K * u^2 * (1 - u)^3 (peaks at u = 0.4). */
const CREST_NORM = 1 / (0.4 * 0.4 * 0.6 * 0.6 * 0.6);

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

/** Gentle C2 shoulder crest profile: 0 at outer arch edge and spine, peaking at u = 0.4. */
function spreadCrestFactor(x: number): number {
  const dist = Math.abs(x - SPREAD_SPINE_X);
  if (dist >= SPREAD_ARCH_SPAN) return 0;
  const u = 1 - dist / SPREAD_ARCH_SPAN;
  const omt = 1 - u;
  return CREST_NORM * u * u * omt * omt * omt;
}

function spreadCrestFactorDerivative(x: number): number {
  const dx = x - SPREAD_SPINE_X;
  const dist = Math.abs(dx);
  if (dist >= SPREAD_ARCH_SPAN || dist < 1e-6) return 0;
  const u = 1 - dist / SPREAD_ARCH_SPAN;
  const omt = 1 - u;
  const dcdu = CREST_NORM * u * omt * omt * (2 - 5 * u);
  const dudx = (dx > 0 ? -1 : 1) / SPREAD_ARCH_SPAN;
  return dcdu * dudx;
}

/** Physical surface elevation z(x) in spread space (0 on flat outer margin, negative into gutter). */
export function spreadSurfaceZ(x: number): number {
  const dist = Math.abs(x - SPREAD_SPINE_X);
  if (dist >= SPREAD_ARCH_SPAN) return 0;
  return -SPREAD_VIRTUAL_DEPTH * spreadArchFactor(x) + SPREAD_VIRTUAL_CREST * spreadCrestFactor(x);
}

/** Horizontal component of the unit surface normal N = (nx, nz) derived from dz/dx. */
export function spreadNormalX(x: number): number {
  const dist = Math.abs(x - SPREAD_SPINE_X);
  if (dist >= SPREAD_ARCH_SPAN || dist < 1e-6) return 0;
  const dzdx = -SPREAD_VIRTUAL_DEPTH * spreadArchFactorDerivative(x) + SPREAD_VIRTUAL_CREST * spreadCrestFactorDerivative(x);
  return -dzdx / Math.hypot(dzdx, 1);
}

/**
 * Single-source physical N·L gutter shading & arch crest highlight profile.
 * Returns normalized `{ shadow, highlight }` in [0, 1] driven by surface normal N and cavity AO.
 */
export function spreadShadeProfile(x: number): { shadow: number; highlight: number } {
  const dist = Math.abs(x - SPREAD_SPINE_X);
  if (dist >= SPREAD_ARCH_SPAN) return { shadow: 0, highlight: 0 };

  const arch = spreadArchFactor(x);
  const crest = spreadCrestFactor(x);
  const nx = spreadNormalX(x);
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx));

  // Overhead studio key light slightly from upper-left for subtle natural volume.
  const lx = -0.08;
  const lz = 0.9968;
  const ndotl = Math.max(0, Math.min(1, nx * lx + nz * lz));

  // Lambertian slope darkening + smooth concave cavity ambient occlusion into the fold.
  const slopeShade = Math.max(0, 1 - ndotl) * 2.4;
  const cavityAo = Math.pow(arch, 1.85);
  const shadow = Math.max(0, Math.min(1, cavityAo * 0.84 + slopeShade * 0.36));

  // Soft diffuse lift along the outer arch crest where paper bows gently toward overhead light.
  const highlight = Math.max(0, Math.min(1, crest * (1 - Math.pow(arch, 1.15))));
  return { shadow, highlight };
}

/** Vertical perspective scale factor at spread X (1.0 outside arch zone, 0.964 at spine). */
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
