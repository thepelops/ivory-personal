import { PAGE_HEIGHT, PAGE_WIDTH } from './notebookModel';

/**
 * Wire-O binding geometry, in page units (1 unit = 1 CSS px at zoom 1).
 *
 * Every consumer of the punched slots — the live paper canvas, both faces of a
 * turning sheet and the SVG binding layers — reads these constants, so the
 * holes cut into the paper and the wire drawn through them can never drift.
 */

/** Vertical centre of each punched slot, measured from the top edge of the page. */
export const BINDING_Y = 14;
/** Horizontal strips used by the vertical page turn mesh. */
export const VERTICAL_TURN_STRIPS = 32;
/** Horizontal radius of a punched slot. */
export const BINDING_HOLE_RX = 7;
/** Vertical radius of a punched slot. */
export const BINDING_HOLE_RY = 4;

const BINDING_SLOT_COUNT = 18;
const BINDING_EDGE_INSET = 34;

/** Centre x of each of the 18 slots, evenly spread between 34 units from either page edge. */
export const BINDING_CENTERS = Array.from(
  { length: BINDING_SLOT_COUNT },
  (_, index) => BINDING_EDGE_INSET + index * (PAGE_WIDTH - BINDING_EDGE_INSET * 2) / (BINDING_SLOT_COUNT - 1),
);

/** Closed SVG sub-path for one punched slot, drawn as two half-arcs so it can join an even-odd compound path. */
export function bindingHolePath(cx: number, cy: number) {
  return `M${cx - BINDING_HOLE_RX} ${cy}a${BINDING_HOLE_RX} ${BINDING_HOLE_RY} 0 1 0 ${BINDING_HOLE_RX * 2} 0a${BINDING_HOLE_RX} ${BINDING_HOLE_RY} 0 1 0 ${-BINDING_HOLE_RX * 2} 0Z`;
}

/** Cuts the punched slots out of a rendered page; the same holes serve live paper and both sides of a turning sheet. */
export function punchPageCanvas(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.scale(canvas.width / PAGE_WIDTH, canvas.height / PAGE_HEIGHT);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  for (const x of BINDING_CENTERS) {
    ctx.moveTo(x + BINDING_HOLE_RX, BINDING_Y);
    ctx.ellipse(x, BINDING_Y, BINDING_HOLE_RX, BINDING_HOLE_RY, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

/**
 * CSS mask for the binding strip (or full page) of a turning sheet. It masks the paper's shading
 * as well as its image, so light cannot fill the slots. The back face is mirrored
 * vertically, which puts its slots at `height - BINDING_Y`.
 */
export function bindingStripMask(back = false, fullPage = false) {
  const height = fullPage ? PAGE_HEIGHT : PAGE_HEIGHT / VERTICAL_TURN_STRIPS;
  const cy = back ? height - BINDING_Y : BINDING_Y;
  const holes = BINDING_CENTERS.map(x => bindingHolePath(x, cy)).join('');
  // One even-odd compound path: opaque strip/page, transparent slots, no nested mask to soften the edges.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_WIDTH} ${height}" preserveAspectRatio="none"><path fill="white" fill-rule="evenodd" d="M0 0H${PAGE_WIDTH}V${height}H0Z${holes}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
