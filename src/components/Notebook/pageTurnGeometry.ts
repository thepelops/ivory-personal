/**
 * Canonical page & Wire-O binding defaults matching `notebookModel.ts` and `spiralGeometry.ts`
 * (kept import-free so Node native ESM unit tests can import this geometry module directly).
 * `pageTurnRenderer.ts` passes the live imported constants into `buildSpiralMesh`.
 */
const DEFAULT_PAGE_WIDTH = 595;
const DEFAULT_PAGE_HEIGHT = 842;
const DEFAULT_BINDING_Y = 14;
const DEFAULT_BINDING_HOLE_RX = 7;
const DEFAULT_BINDING_HOLE_RY = 4;
const DEFAULT_BINDING_CENTERS = Array.from(
  { length: 18 },
  (_, index) => 34 + index * (DEFAULT_PAGE_WIDTH - 68) / 17,
);

export interface SpiralBindingSpec {
  pageWidth: number;
  pageHeight: number;
  bindingY: number;
  holeRx: number;
  holeRy: number;
  centers: readonly number[];
}

const DEFAULT_BINDING_SPEC: SpiralBindingSpec = {
  pageWidth: DEFAULT_PAGE_WIDTH,
  pageHeight: DEFAULT_PAGE_HEIGHT,
  bindingY: DEFAULT_BINDING_Y,
  holeRx: DEFAULT_BINDING_HOLE_RX,
  holeRy: DEFAULT_BINDING_HOLE_RY,
  centers: DEFAULT_BINDING_CENTERS,
};

/** One continuous 3D paper surface, shared by WebGL2, CSS 3D fallback, and inspection. */
export type TurnGeometry = {
  axis: 'horizontal' | 'vertical';
  direction: 'next' | 'previous';
  width: number;
  height: number;
  gutter: number;
};

export interface PaperPoint {
  x: number;
  y: number;
  z: number;
}

export interface PaperPose {
  progress: number;
  travel: number;
  angle: number;
  curl: number;
  lift: number;
}

/** Primary bending-axis segments (32) and cross-axis segments (16). */
export const PAPER_SEGMENTS = 32;
export const PAPER_GRID_COLS = 32;
export const PAPER_GRID_ROWS = 16;

/** Vertex stride in floats: position(3) + normal(3) + uv(2) = 8 floats. */
export const PAPER_VERTEX_STRIDE = 8;

/** Spiral wire vertex stride: position(3) + normal(3) + arcT(1) + side(1) = 8 floats. */
export const SPIRAL_VERTEX_STRIDE = 8;

/** Twin-loop Wire-O strand offsets from each slot center, matching NotebookBinding. */
const WIRE_OFFSETS = [-2.7, 2.7] as const;

/** Normalized sampling stops along the turning axis, pinning vertical stops to the Wire-O hinge & holes. */
export function verticalStripRanges(segments = PAPER_SEGMENTS): Array<[number, number]> {
  const stops = verticalAxisStops(segments);
  return stops.slice(0, -1).map((a, i) => [a, stops[i + 1]]);
}

export function verticalAxisStops(segments = PAPER_GRID_COLS): number[] {
  const hinge = DEFAULT_BINDING_Y / DEFAULT_PAGE_HEIGHT;
  const holeBottom = (DEFAULT_BINDING_Y + DEFAULT_BINDING_HOLE_RY + 4) / DEFAULT_PAGE_HEIGHT;
  const stops: number[] = [0, hinge, holeBottom];
  const remaining = Math.max(1, segments - 2);
  for (let i = 1; i <= remaining; i++) {
    stops.push(holeBottom + (1 - holeBottom) * (i / remaining));
  }
  return stops;
}

function uniformStops(segments: number): number[] {
  const stops = new Array<number>(segments + 1);
  for (let i = 0; i <= segments; i++) stops[i] = i / segments;
  return stops;
}

/** Smooth C1/C2 paper-turn timing curve: brisk peel, poised pass, cushioned settle. */
function easePaperTurn(p: number): number {
  return p < 0.5
    ? 4 * p * p * p
    : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

/** Continuous pose with zero popping at 90°. */
export function turnPose(turn: TurnGeometry, progress: number): PaperPose {
  const p = Math.max(0, Math.min(1, progress));
  const travel = easePaperTurn(p);
  const vertical = turn.axis === 'vertical';
  const returning = vertical && turn.direction === 'previous';
  const curlPeak = vertical ? 0.34 : 0.22;
  const lift = Math.sin(Math.PI * travel);
  const curl = lift * lift * curlPeak;
  const angle = Math.PI * (returning ? 1 - travel : travel);
  return { progress: p, travel, angle, curl, lift };
}

/** Smooth C∞ soft clamp keeping angle inside [0, π] without kinks or popping. */
function clampAngleSmooth(theta: number): number {
  const k = 12;
  // Soft max with 0 then soft min with π.
  const low = Math.log(1 + Math.exp(k * theta)) / k;
  const high = Math.PI - Math.log(1 + Math.exp(k * (Math.PI - low))) / k;
  return high;
}

/**
 * Computes local tangent angle along a strip from the bound hinge to the free edge.
 * Combines cylindrical curl (outer edge lags behind spine) with subtle conical corner lag.
 */
function stripAngle(
  baseAngle: number,
  lift: number,
  sNorm: number,
  tNorm: number,
  vertical: boolean,
  returning: boolean,
): number {
  if (lift < 1e-5) return baseAngle;
  // Conical twist: bottom corner lags slightly on horizontal, right/outer corners lightly flex on vertical.
  const twistFactor = vertical
    ? (tNorm - 0.5) * 0.12
    : (tNorm - 0.32) * 0.13;
  const sCurve = Math.pow(sNorm, 1.35) * 0.72 + sNorm * 0.28;
  const lagCoeff = vertical ? 0.34 : 0.25;
  const rawLag = lift * (lagCoeff * sCurve + Math.max(-0.08, twistFactor) * Math.pow(sNorm, 1.15));
  // Multiply by smooth ramp near endpoints so dead-flat endpoints meet exact z=0.
  const rampNearZero = 1 - Math.exp(-baseAngle * 4.2);
  const rampNearPi = 1 - Math.exp(-(Math.PI - baseAngle) * 4.2);
  const signedLag = returning
    ? rawLag * rampNearPi
    : -rawLag * rampNearZero;
  return clampAngleSmooth(baseAngle + signedLag);
}

/**
 * Shared Wire-O loop geometry in page-local coordinates (matching NotebookBinding.tsx:
 * hole at y = +14, crown at y = -22, twin strands at ±2.7px).
 * `radiusZ = 16.5 * scaleY` stays strictly larger than the top paper lip (`14 * scaleY`),
 * so as the hole slides around the front wire arc the top lip remains at `z >= 2.5 * scaleY * sin(θ) >= 0`
 * and never sinks into the underlying page/cover or intersects the wire loop.
 */
function spiralRingMetrics(pageHeight: number, bindingY = DEFAULT_BINDING_Y) {
  const scaleY = pageHeight / DEFAULT_PAGE_HEIGHT;
  const holeY = bindingY * scaleY;
  const crownY = -22 * scaleY;
  const centerY = (holeY + crownY) * 0.5;
  const radiusY = (holeY - crownY) * 0.5;
  const radiusZ = 16.5 * scaleY;
  return { scaleY, holeY, crownY, centerY, radiusY, radiusZ };
}

/**
 * Builds an inextensible arc-length integrated row of (along, z) points for a fixed cross-axis `t`.
 * Preserves physical paper length while yielding realistic cylindrical/conical curvature.
 */
function sampleStripProfile(
  turn: TurnGeometry,
  pose: PaperPose,
  stops: number[],
  tNorm: number,
  outAlong: Float32Array,
  outZ: Float32Array,
) {
  const vertical = turn.axis === 'vertical';
  const returning = vertical && turn.direction === 'previous';
  const length = vertical ? turn.height : turn.width;
  const hinge = vertical ? (DEFAULT_BINDING_Y / DEFAULT_PAGE_HEIGHT) * length : -turn.gutter / 2;
  const baseAngle = pose.angle;
  const lift = pose.lift;

  // For flat endpoints, emit exact planar coordinates so live-canvas handoff is sub-pixel exact.
  // In vertical mode, keep the hole anchored on the Wire-O ring arc (y = +14 at θ=0, y = -22 at θ=π)
  // so there is zero jump at the 180° endpoint.
  if (pose.progress <= 0 || pose.progress >= 1 || lift < 1e-5) {
    const cosA = Math.cos(baseAngle);
    const sinA = Math.sin(baseAngle);
    if (vertical) {
      const { centerY, radiusY, radiusZ } = spiralRingMetrics(length);
      const hingeAlong = centerY + radiusY * cosA;
      const hingeZ = radiusZ * sinA;
      for (let i = 0; i < stops.length; i++) {
        const dist = stops[i] * length - hinge;
        outAlong[i] = hingeAlong + dist * cosA;
        outZ[i] = hingeZ + dist * sinA;
      }
      return;
    }
    for (let i = 0; i < stops.length; i++) {
      const dist = stops[i] * length - hinge;
      outAlong[i] = hinge + dist * cosA;
      outZ[i] = dist * sinA;
    }
    return;
  }

  // Locate hinge index within stops (exact for vertical at index 1; virtual for horizontal where hinge <= 0).
  let hingeIdx = 0;
  if (vertical) {
    hingeIdx = 1; // stops[1] === BINDING_Y / PAGE_HEIGHT
  }

  const bowBell = Math.sin(Math.PI * Math.min(1, lift)) * (vertical ? 0.032 : 0.014) * length;
  const freeSpan = Math.max(1, length - Math.max(0, hinge));

  if (vertical) {
    // Physical Wire-O ring orbit: as θ goes 0 -> π, the punched hole slides smoothly along
    // the front wire arc from (y = +14, z = 0) through (y = -4, z = +16.5) to (y = -22, z = 0).
    const { centerY, radiusY, radiusZ } = spiralRingMetrics(length);
    const cosA = Math.cos(baseAngle);
    const sinA = Math.sin(baseAngle);
    const hingeAlong = centerY + radiusY * cosA;
    const hingeZ = radiusZ * sinA;

    // Anchor at the Wire-O hole axis (stops[1]).
    outAlong[hingeIdx] = hingeAlong;
    outZ[hingeIdx] = hingeZ;

    // Top margin lip (stops[0] = 0 -> inside the Wire-O loop, length = 14 * scaleY < radiusZ).
    // Remains strictly >= 0 in Z across all frames — never dips below the stationary sheet or cuts the wire.
    const lipLen = hinge - stops[0] * length;
    outAlong[0] = hingeAlong - lipLen * cosA;
    outZ[0] = Math.max(0, hingeZ - lipLen * sinA);

    // Gentle perspective recession behind the back cover once the leaf passes ~122° (travel > 0.68).
    const foldRatio = Math.max(0, (baseAngle - Math.PI * 0.68) / (Math.PI * 0.32));
    const recedeSlope = foldRatio * foldRatio * 0.24;
    const keepAboveStationary = baseAngle <= Math.PI * 0.68;

    // Main body extending outward from the hole axis.
    for (let i = hingeIdx + 1; i < stops.length; i++) {
      const s0 = stops[i - 1];
      const s1 = stops[i];
      const dL = (s1 - s0) * length;
      const sMid = ((s0 + s1) * 0.5 * length - hinge) / freeSpan;
      const theta = stripAngle(baseAngle, lift, Math.max(0, sMid), tNorm, true, returning);
      // Gentle secondary belly arch added perpendicularly to tangent.
      const normalOff = Math.sin(Math.PI * Math.pow(Math.max(0, Math.min(1, sMid)), 0.85)) * bowBell * 0.12;
      outAlong[i] = outAlong[i - 1] + dL * Math.cos(theta);
      const nextZ = outZ[i - 1] + dL * (Math.sin(theta) - recedeSlope) + normalOff * (s1 - s0);
      outZ[i] = keepAboveStationary ? Math.max(0.05, nextZ) : nextZ;
    }
  } else {
    // Pin horizontal spine strictly at z = 0 (gl.LEQUAL handles contact cleanly with zero drift).
    const hingeZ = 0;
    // Horizontal: hinge sits at -gutter/2 (outside u = 0), so step cleanly from hinge to u = 0 first.
    const spineOffset = -hinge; // = gutter / 2
    let curAlong = hinge + spineOffset * Math.cos(baseAngle);
    let curZ = hingeZ + spineOffset * Math.sin(baseAngle);
    outAlong[0] = curAlong;
    outZ[0] = curZ;

    for (let i = 1; i < stops.length; i++) {
      const s0 = stops[i - 1];
      const s1 = stops[i];
      const dL = (s1 - s0) * length;
      const sMid = (s0 + s1) * 0.5;
      const theta = stripAngle(baseAngle, lift, sMid, tNorm, false, false);
      const archLift = Math.sin(Math.PI * sMid) * bowBell * 0.14 * (s1 - s0);
      curAlong += dL * Math.cos(theta);
      curZ = Math.max(0.15 * lift, curZ + dL * Math.sin(theta) + archLift);
      outAlong[i] = curAlong;
      outZ[i] = curZ;
    }
  }
}

/** Single point query for CSS 3D fallback, shadows, and debug telemetry. */
export function paperPoint(turn: TurnGeometry, progress: number, u: number, v: number): PaperPoint {
  const pose = turnPose(turn, progress);
  const vertical = turn.axis === 'vertical';
  const length = vertical ? turn.height : turn.width;
  const s = vertical ? v : u;
  const t = vertical ? u : v;
  const hinge = vertical ? (DEFAULT_BINDING_Y / DEFAULT_PAGE_HEIGHT) * length : -turn.gutter / 2;
  const returning = vertical && turn.direction === 'previous';

  // Exact pinned hinge query (also covers horizontal spine u <= 0 in gutter space).
  if (Math.abs(s * length - hinge) < 1e-6 || (!vertical && s * length < hinge)) {
    const dist = s * length - hinge;
    const along = hinge + dist * Math.cos(pose.angle);
    const z = dist * Math.sin(pose.angle);
    if (vertical) return { x: u * turn.width, y: along, z };
    return { x: turn.direction === 'next' ? along : turn.width - along, y: v * turn.height, z };
  }

  if (pose.progress <= 0 || pose.progress >= 1 || pose.lift < 1e-5) {
    const dist = s * length - hinge;
    const along = hinge + dist * Math.cos(pose.angle);
    const z = dist * Math.sin(pose.angle);
    if (vertical) return { x: u * turn.width, y: along, z };
    return { x: turn.direction === 'next' ? along : turn.width - along, y: v * turn.height, z };
  }

  const samples = 16;
  const stops = vertical ? verticalAxisStops(samples) : uniformStops(samples);
  const alongBuf = new Float32Array(stops.length);
  const zBuf = new Float32Array(stops.length);
  sampleStripProfile(turn, pose, stops, t, alongBuf, zBuf);

  // Linear interpolate along sampled profile.
  let idx = 0;
  while (idx < stops.length - 2 && stops[idx + 1] < s) idx++;
  const denom = Math.max(1e-6, stops[idx + 1] - stops[idx]);
  const f = Math.max(0, Math.min(1, (s - stops[idx]) / denom));
  const along = alongBuf[idx] + (alongBuf[idx + 1] - alongBuf[idx]) * f;
  const z = zBuf[idx] + (zBuf[idx + 1] - zBuf[idx]) * f;

  if (vertical) return { x: u * turn.width, y: along, z };
  return { x: turn.direction === 'next' ? along : turn.width - along, y: v * turn.height, z };
}

export function projectPaper(turn: TurnGeometry, point: PaperPoint): PaperPoint {
  const distance = Math.max(turn.width, turn.height) * 4.2;
  const scale = distance / Math.max(10, distance - point.z);
  const originX = turn.axis === 'vertical'
    ? turn.width / 2
    : turn.direction === 'next'
      ? -turn.gutter / 2
      : turn.width + turn.gutter / 2;
  const originY = turn.axis === 'vertical' ? turn.height * DEFAULT_BINDING_Y / DEFAULT_PAGE_HEIGHT : turn.height / 2;
  return { x: originX + (point.x - originX) * scale, y: originY + (point.y - originY) * scale, z: point.z };
}

export function paperFacing(turn: TurnGeometry, progress: number, s: number) {
  const a = paperPoint(turn, progress, turn.axis === 'vertical' ? 0.5 : s, turn.axis === 'vertical' ? s : 0.5);
  const b = paperPoint(turn, progress, turn.axis === 'vertical' ? 0.5 : s + 0.0001, turn.axis === 'vertical' ? s + 0.0001 : 0.5);
  return turn.axis === 'vertical' ? b.y - a.y : (b.x - a.x) * (turn.direction === 'next' ? 1 : -1);
}

export interface PaperMeshDescriptor {
  cols: number;
  rows: number;
  uCount: number;
  vCount: number;
  vertexCount: number;
  indexCount: number;
  uStops: number[];
  vStops: number[];
  indices: Uint16Array;
}

/**
 * Precomputes topology & index buffer once per turn (32×16 grid).
 * High 32-segment density always follows the bending axis:
 * - Horizontal: u has 32 segments (perpendicular to spine), v has 16.
 * - Vertical: v has 32 segments (perpendicular to spiral), u has 16.
 */
export function createPaperMeshDescriptor(axis: 'horizontal' | 'vertical', direction: 'next' | 'previous'): PaperMeshDescriptor {
  const vertical = axis === 'vertical';
  const uCols = vertical ? PAPER_GRID_ROWS : PAPER_GRID_COLS;
  const vRows = vertical ? PAPER_GRID_COLS : PAPER_GRID_ROWS;
  const uStops = uniformStops(uCols);
  const vStops = vertical ? verticalAxisStops(vRows) : uniformStops(vRows);
  const uCount = uStops.length;
  const vCount = vStops.length;
  const vertexCount = uCount * vCount;
  const indexCount = uCols * vRows * 6;
  const indices = new Uint16Array(indexCount);

  // Flip winding when horizontal previous mirrors X so gl_FrontFacing always marks the true front face.
  const flipWinding = !vertical && direction === 'previous';
  let k = 0;
  for (let j = 0; j < vRows; j++) {
    for (let i = 0; i < uCols; i++) {
      const a = (j + 1) * uCount + i;       // (u0, v1)
      const b = (j + 1) * uCount + (i + 1); // (u1, v1)
      const c = j * uCount + (i + 1);       // (u1, v0)
      const d = j * uCount + i;             // (u0, v0)
      if (flipWinding) {
        indices[k++] = a; indices[k++] = c; indices[k++] = b;
        indices[k++] = a; indices[k++] = d; indices[k++] = c;
      } else {
        indices[k++] = a; indices[k++] = b; indices[k++] = c;
        indices[k++] = a; indices[k++] = c; indices[k++] = d;
      }
    }
  }

  return { cols: uCols, rows: vRows, uCount, vCount, vertexCount, indexCount, uStops, vStops, indices };
}

/**
 * Updates the interleaved vertex buffer (`x, y, z, nx, ny, nz, u, v`) in-place
 * with zero per-frame allocations. Normals are computed in page-local coordinates
 * where `+Z` faces the viewer and `+Y` points down (flipped inside shader/camera).
 */
export function fillPaperMeshVertices(
  turn: TurnGeometry,
  progress: number,
  mesh: PaperMeshDescriptor,
  out: Float32Array,
  scratchAlong: Float32Array,
  scratchZ: Float32Array,
) {
  const pose = turnPose(turn, progress);
  const vertical = turn.axis === 'vertical';
  const { uCount, vCount, uStops, vStops } = mesh;
  const mirrorX = !vertical && turn.direction === 'previous';

  // 1. Write deformed positions & UVs.
  if (vertical) {
    for (let i = 0; i < uCount; i++) {
      const u = uStops[i];
      sampleStripProfile(turn, pose, vStops, u, scratchAlong, scratchZ);
      const px = u * turn.width;
      for (let j = 0; j < vCount; j++) {
        const idx = (j * uCount + i) * PAPER_VERTEX_STRIDE;
        out[idx] = px;
        out[idx + 1] = scratchAlong[j];
        out[idx + 2] = scratchZ[j];
        out[idx + 6] = u;
        out[idx + 7] = vStops[j];
      }
    }
  } else {
    for (let j = 0; j < vCount; j++) {
      const v = vStops[j];
      sampleStripProfile(turn, pose, uStops, v, scratchAlong, scratchZ);
      const py = v * turn.height;
      for (let i = 0; i < uCount; i++) {
        const along = scratchAlong[i];
        const px = mirrorX ? turn.width - along : along;
        const idx = (j * uCount + i) * PAPER_VERTEX_STRIDE;
        out[idx] = px;
        out[idx + 1] = py;
        out[idx + 2] = scratchZ[i];
        out[idx + 6] = uStops[i];
        out[idx + 7] = v;
      }
    }
  }

  // 2. Finite-difference normals in right-handed world space (+X right, +Y up, +Z toward viewer).
  // Consistent orientation: front face at rest (progress = 0) has normal (0, 0, +1).
  const nSign = mirrorX ? -1 : 1;
  for (let j = 0; j < vCount; j++) {
    const j0 = Math.max(0, j - 1);
    const j1 = Math.min(vCount - 1, j + 1);
    for (let i = 0; i < uCount; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(uCount - 1, i + 1);

      const uA = (j * uCount + i0) * PAPER_VERTEX_STRIDE;
      const uB = (j * uCount + i1) * PAPER_VERTEX_STRIDE;
      const vA = (j0 * uCount + i) * PAPER_VERTEX_STRIDE;
      const vB = (j1 * uCount + i) * PAPER_VERTEX_STRIDE;

      // Tangent along +u (converting py -> wy = -py).
      const dux = out[uB] - out[uA];
      const duy = -(out[uB + 1] - out[uA + 1]);
      const duz = out[uB + 2] - out[uA + 2];

      // Tangent along +v (converting py -> wy = -py).
      const dvx = out[vB] - out[vA];
      const dvy = -(out[vB + 1] - out[vA + 1]);
      const dvz = out[vB + 2] - out[vA + 2];

      // cross(dv, du) points +Z when du = (+1,0,0), dv = (0,-1,0).
      let nx = (dvy * duz - dvz * duy) * nSign;
      let ny = (dvz * dux - dvx * duz) * nSign;
      let nz = (dvx * duy - dvy * dux) * nSign;
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-6) {
        nx /= len; ny /= len; nz /= len;
      } else {
        nx = 0; ny = 0; nz = 1;
      }

      const idx = (j * uCount + i) * PAPER_VERTEX_STRIDE;
      out[idx + 3] = nx;
      out[idx + 4] = ny;
      out[idx + 5] = nz;
    }
  }
}

export interface SpiralMeshData {
  vertices: Float32Array;
  indices: Uint16Array;
  indexCount: number;
}

/**
 * Generates a 3D tubular Wire-O spiral ring mesh in the exact same page-local coordinate
 * space as the turning sheet and punched slots (`BINDING_CENTERS`, `BINDING_Y`, `BINDING_HOLE_RX`).
 * Each slot has two parallel twin-loop strands arching smoothly behind the slot (z < 0),
 * over the top crown (y = -22), and in front of the top paper margin (z > 0) back into the hole.
 */
export function buildSpiralMesh(
  pageWidth: number,
  pageHeight: number,
  binding: SpiralBindingSpec = DEFAULT_BINDING_SPEC,
): SpiralMeshData {
  const scaleX = pageWidth / binding.pageWidth;
  const scaleY = pageHeight / binding.pageHeight;
  const ringSegments = 28;
  const tubeSides = 12;
  const loopCount = binding.centers.length * WIRE_OFFSETS.length;

  const vertsPerLoop = (ringSegments + 1) * (tubeSides + 1);
  const trisPerLoop = ringSegments * tubeSides * 2;
  const vertices = new Float32Array(loopCount * vertsPerLoop * SPIRAL_VERTEX_STRIDE);
  const indices = new Uint16Array(loopCount * trisPerLoop * 3);

  // Share the exact Wire-O ring circle metrics with sampleStripProfile so the front wire arc
  // passes cleanly through the center of every punched slot across the full 0..180° turn.
  const { centerY, radiusY, radiusZ } = spiralRingMetrics(pageHeight, binding.bindingY);
  // Matches NotebookBinding.tsx SVG strokeWidth (~3.6-3.9px total diameter including outline).
  const tubeRadius = Math.max(1.35, 1.85 * Math.min(scaleX, scaleY));

  const spinePtsX = new Float32Array(ringSegments + 1);
  const spinePtsY = new Float32Array(ringSegments + 1);
  const spinePtsZ = new Float32Array(ringSegments + 1);

  let vCursor = 0;
  let iCursor = 0;
  let baseVertex = 0;

  for (const rawCx of binding.centers) {
    for (const rawOffset of WIRE_OFFSETS) {
      const baseX = (rawCx + rawOffset) * scaleX;

      // Sample elliptical Wire-O path in page coordinates:
      // phi = 0 at hole rear (z slightly negative), sweeps over crown (y = -22, z = 0)
      // to front arc (z > 0) and back into the punched hole at (y = 14, z = 0).
      for (let s = 0; s <= ringSegments; s++) {
        const t = s / ringSegments;
        // Angle from rear-bottom (+0.08 rad) over top (π) to front-bottom (2π - 0.08 rad).
        const phi = 0.08 + t * (Math.PI * 2 - 0.16);
        // Twin-loop diagonal lean matching NotebookBinding.tsx while staying safely inside BINDING_HOLE_RX (7px).
        const lean = Math.sin(phi) * -3.3 * scaleX;
        spinePtsX[s] = baseX + lean;
        spinePtsY[s] = centerY + Math.cos(phi) * radiusY;
        spinePtsZ[s] = -Math.sin(phi) * radiusZ;
      }

      for (let s = 0; s <= ringSegments; s++) {
        const s0 = Math.max(0, s - 1);
        const s1 = Math.min(ringSegments, s + 1);

        // Tangent in page space converted to right-handed normal frame (+Y up).
        let tx = spinePtsX[s1] - spinePtsX[s0];
        let ty = -(spinePtsY[s1] - spinePtsY[s0]);
        let tz = spinePtsZ[s1] - spinePtsZ[s0];
        const tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen; ty /= tLen; tz /= tLen;

        // Stable frame: binormal close to +X.
        let bx = 1, by = 0, bz = 0;
        const dotBT = bx * tx + by * ty + bz * tz;
        bx -= dotBT * tx; by -= dotBT * ty; bz -= dotBT * tz;
        const bLen = Math.hypot(bx, by, bz) || 1;
        bx /= bLen; by /= bLen; bz /= bLen;

        // Normal = cross(tangent, binormal).
        const nxFrame = ty * bz - tz * by;
        const nyFrame = tz * bx - tx * bz;
        const nzFrame = tx * by - ty * bx;

        const arcT = s / ringSegments;
        for (let r = 0; r <= tubeSides; r++) {
          const theta = (r / tubeSides) * Math.PI * 2;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);

          const nrx = bx * cosT + nxFrame * sinT;
          const nry = by * cosT + nyFrame * sinT;
          const nrz = bz * cosT + nzFrame * sinT;

          // Position in page space (note: -nry converts +Y-up normal back to +Y-down page space).
          vertices[vCursor++] = spinePtsX[s] + nrx * tubeRadius;
          vertices[vCursor++] = spinePtsY[s] - nry * tubeRadius;
          vertices[vCursor++] = spinePtsZ[s] + nrz * tubeRadius;
          // Normal in right-handed world space (+Y up, +Z toward viewer).
          vertices[vCursor++] = nrx;
          vertices[vCursor++] = nry;
          vertices[vCursor++] = nrz;
          vertices[vCursor++] = arcT;
          vertices[vCursor++] = cosT;
        }
      }

      const rowStride = tubeSides + 1;
      for (let s = 0; s < ringSegments; s++) {
        for (let r = 0; r < tubeSides; r++) {
          const a = baseVertex + s * rowStride + r;
          const b = a + 1;
          const c = baseVertex + (s + 1) * rowStride + r + 1;
          const d = baseVertex + (s + 1) * rowStride + r;
          indices[iCursor++] = a;
          indices[iCursor++] = b;
          indices[iCursor++] = c;
          indices[iCursor++] = a;
          indices[iCursor++] = c;
          indices[iCursor++] = d;
        }
      }

      baseVertex += vertsPerLoop;
    }
  }

  return { vertices, indices, indexCount: iCursor };
}

export interface SceneBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type RgbVec3 = [number, number, number];

export interface WirePalette {
  hi: RgbVec3;
  mid: RgbVec3;
  lo: RgbVec3;
  outline: RgbVec3;
  glint: RgbVec3;
  shadow: RgbVec3;
}

/** Camera distance factor shared by WebGL2 projection, static spiral, and CSS 3D fallback. */
export const CAMERA_DISTANCE_FACTOR = 4.2;

export const DEFAULT_WIRE_PALETTE: WirePalette = {
  hi: [252 / 255, 250 / 255, 244 / 255],
  mid: [167 / 255, 175 / 255, 176 / 255],
  lo: [77 / 255, 85 / 255, 88 / 255],
  outline: [42 / 255, 47 / 255, 50 / 255],
  glint: [255 / 255, 254 / 255, 250 / 255],
  shadow: [24 / 255, 28 / 255, 34 / 255],
};

/**
 * Reserves generous screen-space padding so perspective-magnified corners of the
 * turning 3D sheet never clip at the canvas edges during the 90° pass.
 */
export function sceneBounds(turn: TurnGeometry): SceneBounds {
  if (turn.axis === 'vertical') {
    // Generous top clearance so the 180° folding leaf never hard-clips against the upper canvas edge.
    const topPad = Math.max(180, turn.height * 0.62);
    const sidePad = turn.width * 0.26;
    const bottomPad = turn.height * 0.22;
    return {
      x: -sidePad,
      y: -topPad,
      width: turn.width + sidePad * 2,
      height: turn.height + topPad + bottomPad,
    };
  }
  const sidePad = turn.width * 0.14;
  const topPad = turn.height * 0.18;
  return {
    x: turn.direction === 'next' ? -turn.width - turn.gutter - sidePad : -sidePad,
    y: -topPad,
    width: turn.width * 2 + turn.gutter + sidePad * 2,
    height: turn.height + topPad * 2,
  };
}

/** Builds a WebGL2 column-major matrix mapping page-local (px, py, pz) to clip space. */
export function buildProjectionMatrix(bounds: SceneBounds, camDist: number, out: Float32Array) {
  const cx = bounds.x + bounds.width * 0.5;
  const cy = bounds.y + bounds.height * 0.5;
  const sx = camDist / (bounds.width * 0.5);
  const sy = camDist / (bounds.height * 0.5);
  const near = Math.max(20, camDist * 0.22);
  const far = camDist * 2.8;
  const A = -(far + near) / (far - near);
  const B = -(2 * far * near) / (far - near);

  out.fill(0);
  out[0] = sx;
  out[5] = -sy;
  out[10] = A;
  out[11] = -1;
  out[12] = -sx * cx;
  out[13] = sy * cy;
  out[14] = -A * camDist + B;
  out[15] = camDist;
}

/**
 * Builds an off-center sub-viewport projection matrix so a small strip canvas
 * covering `stripRect` projects every 3D point to the exact same screen pixel
 * as `buildProjectionMatrix(fullBounds, camDist)`.
 */
export function buildSubRectProjectionMatrix(
  fullBounds: SceneBounds,
  stripRect: SceneBounds,
  camDist: number,
  out: Float32Array,
) {
  const cx = fullBounds.x + fullBounds.width * 0.5;
  const cy = fullBounds.y + fullBounds.height * 0.5;
  const stripCx = stripRect.x + stripRect.width * 0.5;
  const stripCy = stripRect.y + stripRect.height * 0.5;
  const halfW = stripRect.width * 0.5;
  const halfH = stripRect.height * 0.5;
  const near = Math.max(20, camDist * 0.22);
  const far = camDist * 2.8;
  const A = -(far + near) / (far - near);
  const B = -(2 * far * near) / (far - near);

  out.fill(0);
  out[0] = camDist / halfW;
  out[5] = -camDist / halfH;
  out[8] = -(cx - stripCx) / halfW;
  out[9] = -(stripCy - cy) / halfH;
  out[10] = A;
  out[11] = -1;
  out[12] = (-stripCx * camDist) / halfW;
  out[13] = (stripCy * camDist) / halfH;
  out[14] = -A * camDist + B;
  out[15] = camDist;
}
