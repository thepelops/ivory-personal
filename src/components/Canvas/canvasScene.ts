import type { CanvasElement } from '../../types/note';
import {
  drawCachedNotebookSpread,
  drawNotebookDeskBackdrop,
  getSharedPaperTexture,
  isDarkColor,
} from '../Notebook/notebookPaperRenderer';
import { renderNotebookPageText } from '../Notebook/notebookPageTextCanvas';
import { flatToSpreadPoint, spreadScaleY, spreadSlopeAt } from '../Notebook/spreadCurve';

export type Point = { x: number; y: number };
export type StrokePoint = NonNullable<CanvasElement['points']>[number];
export type Bounds = { left: number; top: number; right: number; bottom: number };
export type Viewport = { zoom: number; panX: number; panY: number };
const font = (size: number, family = 'sans-serif') => `500 ${size}px ${family}`;
let measureContext: CanvasRenderingContext2D | null = null;

type CachedStrokeGeometry = {
  pointsRef: StrokePoint[];
  pointsLen: number;
  path: Path2D;
  mode: 'stroke' | 'fill';
  avgTilt: number;
  lineWidth: number;
  lineCap: CanvasLineCap;
  alpha: number;
};
const strokePathCache = new WeakMap<CanvasElement, CachedStrokeGeometry>();

/** The same wrapping and metrics drive rendering, editing and hit testing. */
export function textLayout(el: CanvasElement, fallbackFamily = 'sans-serif') {
  const size = el.type === 'sticky' ? 14 : el.fontSize || 16;
  const width = el.width || (el.type === 'sticky' ? 200 : 220);
  const padding = 12;
  const lineHeight = size * 1.4;
  const family = el.type === 'sticky' ? 'sans-serif' : el.fontFamily || fallbackFamily;
  if (!measureContext && typeof document !== 'undefined') measureContext = document.createElement('canvas').getContext('2d');
  if (measureContext) measureContext.font = font(size, family);
  const measure = (s: string) => measureContext?.measureText(s).width ?? s.length * size * 0.6;
  const lines: string[] = [];
  for (const paragraph of (el.content || '').split('\n')) {
    let line = '';
    for (const char of Array.from(paragraph)) {
      if (line && measure(line + char) > Math.max(1, width - padding * 2)) { lines.push(line); line = ''; }
      line += char;
    }
    lines.push(line);
  }
  const textTop = el.type === 'sticky' ? 36 : padding;
  const height = Math.max(el.height || (el.type === 'sticky' ? 160 : 0), textTop + lines.length * lineHeight + padding);
  return { width, height, padding, size, lineHeight, textTop, lines };
}

export function localBounds(el: CanvasElement): Bounds {
  if (el.type === 'drawing' && el.points?.length) return el.points.reduce((b, p) => ({
    left: Math.min(b.left, p.x), top: Math.min(b.top, p.y), right: Math.max(b.right, p.x), bottom: Math.max(b.bottom, p.y),
  }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
  if (el.type === 'shape' && (el.shapeType === 'line' || el.shapeType === 'arrow')) {
    const x = el.endX ?? el.x + (el.width || 100), y = el.endY ?? el.y;
    return { left: Math.min(el.x, x), top: Math.min(el.y, y), right: Math.max(el.x, x), bottom: Math.max(el.y, y) };
  }
  const layout = el.type === 'sticky' || el.type === 'text' || el.type === 'noteEmbed' ? textLayout(el) : null;
  const width = layout?.width ?? el.width ?? (el.type === 'image' ? 300 : el.type === 'shape' ? 100 : 48);
  const height = layout?.height ?? el.height ?? (el.type === 'image' ? 200 : el.type === 'shape' ? 100 : 48);
  return { left: el.x, top: el.y, right: el.x + width, bottom: el.y + height };
}

export function rotatePoint(p: Point, b: Bounds, degrees: number): Point {
  const cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
  const a = degrees * Math.PI / 180, dx = p.x - cx, dy = p.y - cy;
  return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) };
}

export function elementBounds(el: CanvasElement): Bounds {
  const b = localBounds(el);
  if (!el.rotation) return b;
  const corners = [{ x: b.left, y: b.top }, { x: b.right, y: b.top }, { x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }].map(p => rotatePoint(p, b, el.rotation!));
  return { left: Math.min(...corners.map(p => p.x)), top: Math.min(...corners.map(p => p.y)), right: Math.max(...corners.map(p => p.x)), bottom: Math.max(...corners.map(p => p.y)) };
}

export function selectionBounds(elements: CanvasElement[], ids: string[]): Bounds | null {
  const boxes = elements.filter(el => ids.includes(el.id)).map(elementBounds);
  return boxes.length ? { left: Math.min(...boxes.map(b => b.left)), top: Math.min(...boxes.map(b => b.top)), right: Math.max(...boxes.map(b => b.right)), bottom: Math.max(...boxes.map(b => b.bottom)) } : null;
}

export function moveElement(el: CanvasElement, dx: number, dy: number): CanvasElement {
  return { ...el, x: el.x + dx, y: el.y + dy, endX: el.endX === undefined ? undefined : el.endX + dx,
    endY: el.endY === undefined ? undefined : el.endY + dy, points: el.points?.map(p => ({ ...p, x: p.x + dx, y: p.y + dy })) };
}

export function scaleElement(el: CanvasElement, bounds: Bounds, sx: number, sy: number): CanvasElement {
  // Work in the group's world coordinates, then recover the element's rotated centre.
  const b = localBounds(el), center = { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
  const newCenter = { x: bounds.left + (center.x - bounds.left) * sx, y: bounds.top + (center.y - bounds.top) * sy };
  const transform = (p: StrokePoint) => ({ ...p, x: newCenter.x + (p.x - center.x) * sx, y: newCenter.y + (p.y - center.y) * sy });
  const origin = transform(el);
  return { ...el, x: origin.x, y: origin.y,
    width: el.type === 'drawing' ? el.width : (b.right - b.left) * sx,
    height: el.type === 'drawing' ? el.height : (b.bottom - b.top) * sy,
    endX: el.endX === undefined ? undefined : transform({ x: el.endX, y: el.endY ?? el.y }).x,
    endY: el.endY === undefined ? undefined : transform({ x: el.endX ?? el.x, y: el.endY }).y,
    points: el.points?.map(transform) };
}

export function distToSegment(p: Point, a: Point, b: Point) {
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length)) : 0;
  return Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
}

/**
 * Geometric Shape Assistant: recognizes hand-drawn straight lines (with horizontal/vertical/45° axis snapping),
 * circles/ellipses (with auto-circle snap), and squares/rectangles (with auto-square snap).
 */
export function recognizeFreehandShape(draft: CanvasElement, zoom = 1): CanvasElement {
  const points = draft.points;
  if (!points || points.length < 5 || draft.isHighlighter) return draft;
  const safeZoom = Math.max(0.25, zoom);

  let pathLength = 0;
  let minX = points[0].x, maxX = points[0].x, minY = points[0].y, maxY = points[0].y;
  for (let i = 1; i < points.length; i++) {
    const p = points[i], prev = points[i - 1];
    pathLength += Math.hypot(p.x - prev.x, p.y - prev.y);
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (pathLength < 22 / safeZoom) return draft;

  const first = points[0];
  const last = points[points.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  const boxW = maxX - minX;
  const boxH = maxY - minY;
  const diag = Math.hypot(boxW, boxH);

  // 1. Straight Line Recognition (open stroke with low perpendicular deviation)
  if (chord >= 22 / safeZoom && pathLength / chord < 1.24) {
    let maxPerp = 0;
    let sumPerp = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const d = distToSegment(points[i], first, last);
      if (d > maxPerp) maxPerp = d;
      sumPerp += d;
    }
    const meanPerp = sumPerp / Math.max(1, points.length - 2);
    if (maxPerp <= Math.max(16 / safeZoom, chord * 0.13) && meanPerp <= Math.max(8 / safeZoom, chord * 0.065)) {
      let x1 = first.x, y1 = first.y, x2 = last.x, y2 = last.y;
      const angleDeg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      const absDeg = Math.abs(angleDeg);
      if (absDeg <= 8 || Math.abs(absDeg - 180) <= 8) {
        // Snap nearly-horizontal line to exact horizontal
        const midY = (y1 + y2) / 2;
        y1 = midY;
        y2 = midY;
      } else if (Math.abs(absDeg - 90) <= 8) {
        // Snap nearly-vertical line to exact vertical
        const midX = (x1 + x2) / 2;
        x1 = midX;
        x2 = midX;
      }
      return {
        ...draft,
        type: 'shape',
        shapeType: 'line',
        x: x1,
        y: y1,
        endX: x2,
        endY: y2,
        points: undefined,
      };
    }
  }

  // 2. Closed Shape Recognition (Circle / Ellipse vs. Square / Rectangle)
  const isClosed =
    boxW >= 18 / safeZoom &&
    boxH >= 18 / safeZoom &&
    pathLength >= 1.55 * diag &&
    chord <= Math.max(44 / safeZoom, pathLength * 0.30, diag * 0.46);

  if (!isClosed) return draft;

  // Uniformly resample stroke into N=48 points along arc length
  const N = 48;
  const step = pathLength / N;
  const sampled: Point[] = [{ x: first.x, y: first.y }];
  let acc = 0;
  let targetDist = step;
  for (let i = 1; i < points.length && sampled.length < N; i++) {
    const a = points[i - 1], b = points[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (seg <= 1e-5) continue;
    while (acc + seg >= targetDist && sampled.length < N) {
      const t = (targetDist - acc) / seg;
      sampled.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      targetDist += step;
    }
    acc += seg;
  }
  while (sampled.length < N) sampled.push({ x: last.x, y: last.y });

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(1, boxW / 2);
  const ry = Math.max(1, boxH / 2);
  const halfMin = Math.max(1, Math.min(rx, ry));

  // Verify angular winding around center so random back-and-forth scribbles are rejected
  let totalAngle = 0;
  for (let i = 0; i < sampled.length; i++) {
    const p1 = sampled[i];
    const p2 = sampled[(i + 1) % sampled.length];
    const v1x = p1.x - cx, v1y = p1.y - cy;
    const v2x = p2.x - cx, v2y = p2.y - cy;
    const cross = v1x * v2y - v1y * v2x;
    const dot = v1x * v2x + v1y * v2y;
    totalAngle += Math.atan2(cross, dot);
  }
  const absTurn = Math.abs(totalAngle);
  if (absTurn < Math.PI * 1.35 || absTurn > Math.PI * 3.1) return draft;

  const rNorms: number[] = [];
  let sumEllipseErr = 0;
  let sumRectErr = 0;

  for (const p of sampled) {
    const rNorm = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
    rNorms.push(rNorm);
    sumEllipseErr += Math.abs(rNorm - 1);

    const dEdge = Math.min(
      Math.abs(p.x - minX),
      Math.abs(p.x - maxX),
      Math.abs(p.y - minY),
      Math.abs(p.y - maxY),
    );
    sumRectErr += dEdge / halfMin;
  }

  const ellipseError = sumEllipseErr / sampled.length;
  const rectError = sumRectErr / sampled.length;
  const sortedR = [...rNorms].sort((a, b) => a - b);
  const p90R = sortedR[Math.floor(sortedR.length * 0.9)] || 1;
  const aspect = boxW / Math.max(1, boxH);

  // Circle / Ellipse fit
  if (ellipseError < 0.23 && (ellipseError <= rectError * 1.16 || p90R < 1.125)) {
    const isNearCircle = aspect >= 0.76 && aspect <= 1.32;
    const w = isNearCircle ? (boxW + boxH) / 2 : boxW;
    const h = isNearCircle ? (boxW + boxH) / 2 : boxH;
    return {
      ...draft,
      type: 'shape',
      shapeType: 'circle',
      x: cx - w / 2,
      y: cy - h / 2,
      width: w,
      height: h,
      points: undefined,
    };
  }

  // Square / Rectangle fit
  if (rectError < 0.24) {
    const isNearSquare = aspect >= 0.80 && aspect <= 1.25;
    const w = isNearSquare ? (boxW + boxH) / 2 : boxW;
    const h = isNearSquare ? (boxW + boxH) / 2 : boxH;
    return {
      ...draft,
      type: 'shape',
      shapeType: 'rectangle',
      x: cx - w / 2,
      y: cy - h / 2,
      width: w,
      height: h,
      points: undefined,
    };
  }

  return draft;
}

export function hitTestElement(el: CanvasElement, point: Point, tolerance: number) {
  const b = localBounds(el), p = rotatePoint(point, b, -(el.rotation || 0));
  const threshold = tolerance + (el.strokeWidth || 1) / 2;
  if (el.type === 'drawing') {
    const points = el.points || [];
    return points.length === 1 ? Math.hypot(p.x - points[0].x, p.y - points[0].y) <= threshold
      : points.slice(1).some((q, i) => distToSegment(p, points[i], q) <= threshold);
  }
  if (el.type !== 'shape') return p.x >= b.left - tolerance && p.x <= b.right + tolerance && p.y >= b.top - tolerance && p.y <= b.bottom + tolerance;
  if (el.shapeType === 'line' || el.shapeType === 'arrow') {
    const end = { x: el.endX ?? el.x + (el.width || 100), y: el.endY ?? el.y };
    if (distToSegment(p, el, end) <= threshold) return true;
    if (el.shapeType === 'arrow') return pointInPolygon(p, arrowHead(el, end, el.strokeWidth || 3));
    return false;
  }
  if (el.shapeType === 'circle') {
    const rx = Math.max(1, (b.right - b.left) / 2), ry = Math.max(1, (b.bottom - b.top) / 2);
    return Math.abs(Math.hypot((p.x - b.left - rx) / rx, (p.y - b.top - ry) / ry) - 1) * Math.min(rx, ry) <= threshold;
  }
  return [{ x: b.left, y: b.top }, { x: b.right, y: b.top }, { x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }].some((q, i, corners) => distToSegment(p, q, corners[(i + 1) % 4]) <= threshold);
}

export function pointInPolygon(p: Point, polygon: Point[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function arrowHead(start: Point, end: Point, width: number) {
  const angle = Math.atan2(end.y - start.y, end.x - start.x), length = Math.max(12, width * 3.5);
  return [end, { x: end.x - length * Math.cos(angle - Math.PI / 6), y: end.y - length * Math.sin(angle - Math.PI / 6) }, { x: end.x - length * Math.cos(angle + Math.PI / 6), y: end.y - length * Math.sin(angle + Math.PI / 6) }];
}

export function screenPoint(p: Point, rect: Pick<DOMRect, 'left' | 'top'>, viewport: Viewport): Point {
  return { x: (p.x - rect.left - viewport.panX) / viewport.zoom, y: (p.y - rect.top - viewport.panY) / viewport.zoom };
}

export type PressureCurve = 'soft' | 'balanced' | 'firm';

export function applyPressureCurve(raw: number, curve: PressureCurve = 'balanced'): number {
  const clamped = Math.max(0.02, Math.min(1, Number.isFinite(raw) ? raw : 0.5));
  if (curve === 'soft') return Math.pow(clamped, 0.62);
  if (curve === 'firm') return Math.pow(clamped, 1.45);
  return Math.pow(clamped, 0.85);
}

export function isWidePalmContact(event: Pick<PointerEvent, 'pointerType' | 'width' | 'height'>): boolean {
  const w = event.width || 0;
  const h = event.height || 0;
  return event.pointerType === 'touch' && (w > 58 || h > 58 || w * h > 2800);
}

export function pointerSample(event: Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerType' | 'pressure' | 'tiltX' | 'tiltY' | 'twist'>, rect: Pick<DOMRect, 'left' | 'top'>, viewport: Viewport): StrokePoint {
  const p = screenPoint({ x: event.clientX, y: event.clientY }, rect, viewport);
  return event.pointerType === 'pen' ? { ...p, ...(event.pressure > 0 ? { pressure: event.pressure } : {}), tiltX: event.tiltX, tiltY: event.tiltY, twist: event.twist } : p;
}

export function pointerSamples(event: PointerEvent): PointerEvent[] {
  const samples = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
  return samples.length ? samples : [event];
}

export function predictedPointerSamples(event: PointerEvent): PointerEvent[] {
  if (typeof event.getPredictedEvents !== 'function') return [];
  try {
    const predicted = event.getPredictedEvents();
    return Array.isArray(predicted) ? predicted : [];
  } catch {
    return [];
  }
}

export function isPenEraser(event: Pick<PointerEvent, 'pointerType' | 'buttons' | 'button'>) {
  return event.pointerType === 'pen' && ((event.buttons & 32) !== 0 || (event.buttons & 2) !== 0 || event.button === 5);
}

export type LaserPoint = { x: number; y: number; t: number; strokeId: number };
export const LASER_TTL_MS = 1200;

function traceLaserQuadraticChunk(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number; life: number }[],
  startIdx: number,
  endIdx: number,
) {
  const p0 = pts[startIdx];
  const p1 = pts[Math.min(pts.length - 1, startIdx + 1)];
  const startX = startIdx === 0 ? p0.x : (p0.x + p1.x) * 0.5;
  const startY = startIdx === 0 ? p0.y : (p0.y + p1.y) * 0.5;
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  for (let i = startIdx + 1; i < endIdx; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  if (endIdx >= pts.length - 1) {
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
  } else {
    const curr = pts[endIdx];
    const next = pts[endIdx + 1];
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
}

export function drawLaserTrail(ctx: CanvasRenderingContext2D, trail: LaserPoint[], now: number, viewport: Viewport, dpr: number) {
  if (!trail.length) return;
  ctx.save();
  ctx.setTransform(dpr * viewport.zoom, 0, 0, dpr * viewport.zoom, dpr * viewport.panX, dpr * viewport.panY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const invZoom = 1 / Math.max(0.08, viewport.zoom);

  // Partition active points into contiguous strokes by strokeId
  const strokes: { x: number; y: number; life: number }[][] = [];
  let currentId = -1;
  let bucket: { x: number; y: number; life: number }[] = [];
  for (let i = 0; i < trail.length; i++) {
    const pt = trail[i];
    const age = now - pt.t;
    if (age >= LASER_TTL_MS) continue;
    const life = Math.max(0, 1 - age / LASER_TTL_MS);
    if (pt.strokeId !== currentId) {
      if (bucket.length) strokes.push(bucket);
      bucket = [{ x: pt.x, y: pt.y, life }];
      currentId = pt.strokeId;
    } else {
      bucket.push({ x: pt.x, y: pt.y, life });
    }
  }
  if (bucket.length) strokes.push(bucket);

  // Smooth stroke-based rendering (round caps/joins, quadratic curves) eliminates bowtie self-intersections
  for (const rawStroke of strokes) {
    if (rawStroke.length < 2) continue;

    // 1-pass midpoint stabilizer for fluid curvature without lag
    const smooth: { x: number; y: number; life: number }[] = [rawStroke[0]];
    for (let i = 1; i < rawStroke.length - 1; i++) {
      const prev = rawStroke[i - 1];
      const curr = rawStroke[i];
      const next = rawStroke[i + 1];
      smooth.push({
        x: 0.25 * prev.x + 0.5 * curr.x + 0.25 * next.x,
        y: 0.25 * prev.y + 0.5 * curr.y + 0.25 * next.y,
        life: curr.life,
      });
    }
    smooth.push(rawStroke[rawStroke.length - 1]);

    const segCount = smooth.length - 1;
    const bandCount = Math.min(14, segCount);
    const step = segCount / bandCount;

    // Pass 1: soft glowing outer crimson trail
    for (let b = 0; b < bandCount; b++) {
      const startIdx = Math.floor(b * step);
      const endIdx = b === bandCount - 1 ? segCount : Math.max(startIdx + 1, Math.floor((b + 1) * step));
      const life = smooth[Math.min(smooth.length - 1, Math.round((startIdx + endIdx) * 0.5))].life;
      if (life <= 0.01) continue;
      const taper = Math.pow(life, 1.15);
      traceLaserQuadraticChunk(ctx, smooth, startIdx, endIdx);
      ctx.lineWidth = (1.8 + 10.6 * taper) * invZoom;
      ctx.strokeStyle = `rgba(239, 68, 68, ${(life * life * 0.44).toFixed(3)})`;
      ctx.stroke();
    }

    // Pass 2: crisp bright inner core
    for (let b = 0; b < bandCount; b++) {
      const startIdx = Math.floor(b * step);
      const endIdx = b === bandCount - 1 ? segCount : Math.max(startIdx + 1, Math.floor((b + 1) * step));
      const life = smooth[Math.min(smooth.length - 1, Math.round((startIdx + endIdx) * 0.5))].life;
      if (life <= 0.02) continue;
      const taper = Math.pow(life, 1.05);
      traceLaserQuadraticChunk(ctx, smooth, startIdx, endIdx);
      ctx.lineWidth = (0.8 + 3.2 * taper) * invZoom;
      ctx.strokeStyle = `rgba(255, 244, 244, ${(Math.min(1, life * 1.12) * 0.94).toFixed(3)})`;
      ctx.stroke();
    }
  }

  // Glowing head dot at the freshest laser sample
  const head = trail[trail.length - 1];
  const headAge = now - head.t;
  if (headAge < LASER_TTL_MS) {
    const life = Math.max(0, 1 - headAge / LASER_TTL_MS);
    ctx.beginPath();
    ctx.fillStyle = `rgba(239, 68, 68, ${(life * 0.52).toFixed(3)})`;
    ctx.arc(head.x, head.y, (7.4 * life + 1.8) * invZoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = `rgba(255, 255, 255, ${(life * 0.98).toFixed(3)})`;
    ctx.arc(head.x, head.y, (2.7 * life + 0.8) * invZoom, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function interpolateStrokePoint(a: StrokePoint, b: StrokePoint, t: number): StrokePoint {
  const out: StrokePoint = {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
  if (a.pressure !== undefined || b.pressure !== undefined) {
    const pa = a.pressure ?? b.pressure ?? 0.5;
    const pb = b.pressure ?? a.pressure ?? 0.5;
    out.pressure = pa + (pb - pa) * t;
  }
  if (a.tiltX !== undefined || b.tiltX !== undefined) {
    const ta = a.tiltX ?? b.tiltX ?? 0;
    const tb = b.tiltX ?? a.tiltX ?? 0;
    out.tiltX = ta + (tb - ta) * t;
  }
  if (a.tiltY !== undefined || b.tiltY !== undefined) {
    const ta = a.tiltY ?? b.tiltY ?? 0;
    const tb = b.tiltY ?? a.tiltY ?? 0;
    out.tiltY = ta + (tb - ta) * t;
  }
  return out;
}

function polylineLength(pts: StrokePoint[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}

/**
 * Partial stroke eraser: splits a freehand drawing element by removing the portions
 * falling inside the eraser circle `(point, radius)` while preserving pressure/tilt & metadata.
 * Returns `null` if untouched, `[]` if completely erased, or the surviving fragment elements.
 */
export function splitDrawingByEraser(
  el: CanvasElement,
  point: Point,
  radius: number,
  makeId: () => string = () => `${el.id}-s-${Math.random().toString(36).slice(2, 8)}`,
): CanvasElement[] | null {
  if (el.type !== 'drawing' || !el.points?.length) return null;
  const r = Math.max(0.5, radius + (el.strokeWidth || 1) / 2);
  const rSq = r * r;
  const hasRotation = Math.abs(el.rotation || 0) > 0.001;
  const origBounds = localBounds(el);

  // Fast AABB rejection against eraser circle
  const hitBounds = hasRotation ? elementBounds(el) : origBounds;
  if (
    point.x + r < hitBounds.left ||
    point.x - r > hitBounds.right ||
    point.y + r < hitBounds.top ||
    point.y - r > hitBounds.bottom
  ) {
    return null;
  }

  // Evaluate in local unrotated space when rotated
  const localEraser = hasRotation ? rotatePoint(point, origBounds, -(el.rotation || 0)) : point;
  const srcPts = el.points;

  if (srcPts.length === 1) {
    const p0 = srcPts[0];
    const distSq = (p0.x - localEraser.x) ** 2 + (p0.y - localEraser.y) ** 2;
    return distSq <= rSq ? [] : null;
  }

  const runs: StrokePoint[][] = [];
  let current: StrokePoint[] | null = null;
  let changed = false;

  const pushUnique = (run: StrokePoint[], pt: StrokePoint) => {
    const last = run[run.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.05) {
      run.push(pt);
    }
  };

  for (let i = 0; i < srcPts.length - 1; i++) {
    const a = srcPts[i];
    const b = srcPts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const fx = a.x - localEraser.x;
    const fy = a.y - localEraser.y;
    const A = dx * dx + dy * dy;

    if (A < 1e-8) {
      const inside = fx * fx + fy * fy <= rSq;
      if (inside) {
        changed = true;
        if (current) {
          if (current.length) runs.push(current);
          current = null;
        }
      } else {
        if (!current) current = [];
        pushUnique(current, a);
      }
      continue;
    }

    const B = 2 * (fx * dx + fy * dy);
    const C = fx * fx + fy * fy - rSq;
    const disc = B * B - 4 * A * C;

    if (disc <= 0) {
      // No crossing (unless degenerate tangent)
      if (C <= 0 && (dx + fx) ** 2 + (dy + fy) ** 2 <= rSq) {
        changed = true;
        if (current) {
          if (current.length) runs.push(current);
          current = null;
        }
      } else {
        if (!current) current = [];
        pushUnique(current, a);
        pushUnique(current, b);
      }
      continue;
    }

    const sqrtD = Math.sqrt(disc);
    const t0 = (-B - sqrtD) / (2 * A);
    const t1 = (-B + sqrtD) / (2 * A);

    if (t1 <= 0 || t0 >= 1) {
      // Whole segment outside circle
      if (!current) current = [];
      pushUnique(current, a);
      pushUnique(current, b);
    } else if (t0 <= 0 && t1 >= 1) {
      // Whole segment inside circle
      changed = true;
      if (current) {
        if (current.length) runs.push(current);
        current = null;
      }
    } else if (t0 > 0 && t1 < 1) {
      // Segment punches cleanly through circle -> split into before & after
      changed = true;
      const enterPt = interpolateStrokePoint(a, b, t0);
      const exitPt = interpolateStrokePoint(a, b, t1);
      if (!current) current = [];
      pushUnique(current, a);
      pushUnique(current, enterPt);
      if (current.length) runs.push(current);
      current = [exitPt];
      pushUnique(current, b);
    } else if (t0 > 0 && t1 >= 1) {
      // Segment enters circle -> trim tail and close run
      changed = true;
      const enterPt = interpolateStrokePoint(a, b, t0);
      if (!current) current = [];
      pushUnique(current, a);
      pushUnique(current, enterPt);
      if (current.length) runs.push(current);
      current = null;
    } else {
      // t0 <= 0 && t1 < 1: Segment exits circle -> start fresh run
      changed = true;
      if (current) {
        if (current.length) runs.push(current);
      }
      const exitPt = interpolateStrokePoint(a, b, t1);
      current = [exitPt];
      pushUnique(current, b);
    }
  }
  if (current && current.length) runs.push(current);

  if (!changed) return null;

  const validRuns = runs.filter(run => run.length >= 2 && polylineLength(run) >= 1.5);
  if (!validRuns.length) return [];

  return validRuns.map((run, idx) => {
    const finalPts = hasRotation
      ? run.map(pt => {
          const rp = rotatePoint(pt, origBounds, el.rotation!);
          return { ...pt, x: rp.x, y: rp.y };
        })
      : run;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const pt of finalPts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    return {
      ...el,
      id: idx === 0 ? el.id : makeId(),
      rotation: hasRotation ? undefined : el.rotation,
      x: minX,
      y: minY,
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
      points: finalPts,
    };
  });
}

/** Symmetric 3-point (0.25, 0.5, 0.25) stabilizer — zero lag, zero endpoint kink. */
function stabilizeStrokePoints(raw: StrokePoint[], smoothing: number): StrokePoint[] {
  if (smoothing <= 0 || raw.length < 3) return raw;
  const passes = smoothing >= 2 ? 2 : 1;
  let current = raw;
  for (let pass = 0; pass < passes; pass++) {
    const n = current.length;
    const next: StrokePoint[] = new Array(n);
    next[0] = current[0];
    for (let i = 1; i < n - 1; i++) {
      const a = current[i - 1];
      const b = current[i];
      const c = current[i + 1];
      const x = 0.25 * a.x + 0.5 * b.x + 0.25 * c.x;
      const y = 0.25 * a.y + 0.5 * b.y + 0.25 * c.y;
      if (b.pressure !== undefined) {
        const pa = a.pressure ?? b.pressure;
        const pc = c.pressure ?? b.pressure;
        next[i] = { ...b, x, y, pressure: 0.25 * pa + 0.5 * b.pressure + 0.25 * pc };
      } else {
        next[i] = { ...b, x, y };
      }
    }
    next[n - 1] = current[n - 1];
    current = next;
  }
  return current;
}

const MAX_GRAPHITE_CACHE = 24;
const GRAPHITE_STAMP_SIZE = 48;
const GRAPHITE_STAMP_VARIANTS = 3;
type GraphiteStampSet = [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
const graphiteStampSets = new Map<string, GraphiteStampSet>();

type CachedPencilBitmap = {
  pointsRef: StrokePoint[];
  pointsLen: number;
  color: string;
  width: number;
  pressureEnabled: boolean;
  canvas: HTMLCanvasElement;
  worldX: number;
  worldY: number;
  worldW: number;
  worldH: number;
};
const pencilBitmapCache = new WeakMap<CanvasElement, CachedPencilBitmap>();

type GraphiteStampState = {
  lastIdx: number;
  lastMid: Point | null;
  lastPt: Point | null;
  carriedDist: number;
  stampIndex: number;
  lastAngle: number;
};

function createGraphiteStampState(): GraphiteStampState {
  return { lastIdx: 0, lastMid: null, lastPt: null, carriedDist: 0, stampIndex: 0, lastAngle: 0 };
}

function hashStamp(index: number, salt: number): number {
  let h = Math.imul((index + 1) | 0, 0x27d4eb2d) ^ Math.imul(salt | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const MAX_DOT_GRID_CACHE = 16;
const dotGridPatterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

function parseStrokeRgb(color: string): [number, number, number] {
  const trimmed = (color || '').trim();
  const hex6 = /^#([\da-f]{6})(?:[\da-f]{2})?$/i.exec(trimmed);
  if (hex6) {
    const h = hex6[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const hex3 = /^#([\da-f]{3})$/i.exec(trimmed);
  if (hex3) {
    const h = hex3[1];
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(trimmed);
  if (rgbMatch) {
    return [
      Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1])))),
      Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2])))),
      Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3])))),
    ];
  }
  return [28, 25, 23];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleTiledNoise(grid: Float32Array, gridSize: number, u: number, v: number): number {
  const gu = ((u % 1) + 1) % 1;
  const gv = ((v % 1) + 1) % 1;
  const gx = gu * gridSize;
  const gy = gv * gridSize;
  const x0 = Math.floor(gx) % gridSize;
  const y0 = Math.floor(gy) % gridSize;
  const x1 = (x0 + 1) % gridSize;
  const y1 = (y0 + 1) % gridSize;
  const fx = gx - Math.floor(gx);
  const fy = gy - Math.floor(gy);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = grid[y0 * gridSize + x0];
  const n10 = grid[y0 * gridSize + x1];
  const n01 = grid[y1 * gridSize + x0];
  const n11 = grid[y1 * gridSize + x1];
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

let sharedPaperToothGrids: {
  coarse: Float32Array;
  med: Float32Array;
  fine: Float32Array;
} | null = null;

function getPaperToothGrids() {
  if (sharedPaperToothGrids) return sharedPaperToothGrids;
  const rand = mulberry32(0x6b2f91);
  const coarse = new Float32Array(8 * 8);
  const med = new Float32Array(16 * 16);
  const fine = new Float32Array(32 * 32);
  for (let i = 0; i < coarse.length; i++) coarse[i] = rand();
  for (let i = 0; i < med.length; i++) med[i] = rand();
  for (let i = 0; i < fine.length; i++) fine[i] = rand();
  sharedPaperToothGrids = { coarse, med, fine };
  return sharedPaperToothGrids;
}

/**
 * Synthesizes and caches 3 grain-rotated 48x48 RGBA graphite tip stamps per color (max 24 colors).
 * Dense solid core (r <= 0.58) keeps HB/2B graphite rich and dark with tiny paper pores;
 * outer zone (0.58 < r <= 1.0) breaks organically along the multi-octave paper-tooth heightfield.
 */
function getGraphiteTipStamp(colorKey: string, variant: 0 | 1 | 2): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = (colorKey || '#1C1917').trim().toUpperCase();
  const existing = graphiteStampSets.get(key);
  if (existing) {
    // Refresh LRU position
    graphiteStampSets.delete(key);
    graphiteStampSets.set(key, existing);
    return existing[variant];
  }

  const [r, g, b] = parseStrokeRgb(key);
  const { coarse, med, fine } = getPaperToothGrids();
  const size = GRAPHITE_STAMP_SIZE;
  const half = (size - 1) * 0.5;
  const radius = half - 1.5;

  const set: HTMLCanvasElement[] = [];
  for (let v = 0; v < GRAPHITE_STAMP_VARIANTS; v++) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const tctx = canvas.getContext('2d');
    if (!tctx) return null;

    const img = tctx.createImageData(size, size);
    const data = img.data;
    const angle = v * ((Math.PI * 2) / 3) + 0.31;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const offU = v * 0.371;
    const offV = v * 0.619;
    const speckRand = mulberry32(0x4f91b3 + v * 0x9e3779);

    for (let y = 0; y < size; y++) {
      const ny = (y - half) / radius;
      for (let x = 0; x < size; x++) {
        const nx = (x - half) / radius;
        const dist = Math.hypot(nx, ny);
        if (dist >= 1.0) continue;

        const ru = nx * cosA - ny * sinA;
        const rv = nx * sinA + ny * cosA;
        const u = ru * 0.5 + 0.5 + offU;
        const vCoord = rv * 0.5 + 0.5 + offV;

        // Multi-octave cold-press paper-tooth heightfield H(x,y) in [0, 1]
        const h1 = sampleTiledNoise(coarse, 8, u, vCoord);
        const h2 = sampleTiledNoise(med, 16, u, vCoord);
        const h3 = sampleTiledNoise(fine, 32, u, vCoord);
        const fiber = sampleTiledNoise(med, 16, u + vCoord * 0.35, vCoord * 0.7 - u * 0.15);
        const jitter = (speckRand() - 0.5) * 0.08;
        const H = Math.max(0, Math.min(1, h1 * 0.28 + h2 * 0.36 + h3 * 0.24 + fiber * 0.12 + jitter));

        let alpha: number;
        if (dist <= 0.58) {
          // Dense solid core: rich graphite density (0.88–0.99) with tiny crisp paper pores
          const poreDip = H < 0.20 ? (0.20 - H) * 0.55 : 0;
          alpha = Math.max(0.76, Math.min(0.99, 0.88 + H * 0.11 - poreDip));
        } else {
          // Granular breaking edge: organic speckled dust driven by paper-tooth peaks
          const edgeT = (dist - 0.58) / 0.42;
          const radialFalloff = Math.pow(Math.max(0, 1 - edgeT), 0.92);
          const threshold = edgeT * 0.74;
          const catchMask = Math.max(0, Math.min(1, (H + 0.14 - threshold) / 0.28));
          alpha = radialFalloff * (0.22 + 0.78 * catchMask) * (0.78 + H * 0.22);
        }

        const idx = (y * size + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
      }
    }
    tctx.putImageData(img, 0, 0);
    set.push(canvas);
  }

  const stampSet = set as GraphiteStampSet;
  if (graphiteStampSets.size >= MAX_GRAPHITE_CACHE) {
    const oldest = graphiteStampSets.keys().next().value;
    if (oldest !== undefined) graphiteStampSets.delete(oldest);
  }
  graphiteStampSets.set(key, stampSet);
  return stampSet[variant];
}

function getGraphiteStampSet(colorKey: string): GraphiteStampSet | null {
  const stamp0 = getGraphiteTipStamp(colorKey, 0);
  if (!stamp0) return null;
  const key = (colorKey || '#1C1917').trim().toUpperCase();
  return graphiteStampSets.get(key) || null;
}

function emitSingleGraphiteStamp(
  ctx: CanvasRenderingContext2D,
  stamps: GraphiteStampSet,
  x: number,
  y: number,
  angle: number,
  width: number,
  step: number,
  pressure: number,
  hasPressure: boolean,
  tiltX: number,
  tiltY: number,
  taper: number,
  stampIndex: number,
  isSingleDot: boolean,
) {
  const pr = hasPressure ? Math.max(0.02, Math.min(1, pressure)) : 0.5;
  const tiltDeg = Math.hypot(tiltX, tiltY);
  const tiltMag = Math.min(1, tiltDeg / 65);
  const isTilted = tiltMag > 0.22;

  // Width responds naturally to pressure (light finer, firm slightly wider) and taper
  const widthP = hasPressure
    ? (pr < 0.3 ? 0.82 + (pr / 0.3) * 0.16 : pr > 0.7 ? 1.0 + ((pr - 0.7) / 0.3) * 0.28 : 0.98 + ((pr - 0.3) / 0.4) * 0.04)
    : 1.0;
  const baseDiam = Math.max(0.9, width * 1.18 * widthP * taper);

  // Target composite darkness calibrated for realistic HB/2B graphite (never ghostly!)
  let targetOpacity: number;
  if (!hasPressure) {
    targetOpacity = 0.90;
  } else if (pr < 0.3) {
    targetOpacity = 0.60 + (pr / 0.3) * 0.22; // 0.60..0.82 soft light sketch
  } else if (pr <= 0.7) {
    targetOpacity = 0.82 + ((pr - 0.3) / 0.4) * 0.13; // 0.82..0.95 rich HB graphite (~0.885 at 0.5)
  } else {
    targetOpacity = 0.95 + ((pr - 0.7) / 0.3) * 0.04; // 0.95..0.99 deep 2B graphite
  }

  let longDiam = baseDiam;
  let shortDiam = baseDiam;
  let stampAngle = angle + (hashStamp(stampIndex, 3) - 0.5) * 0.45;

  if (isTilted) {
    const tiltT = (tiltMag - 0.22) / 0.78;
    const stretch = 1 + tiltT * 1.4; // Up to 2.4x oval contact patch
    longDiam = baseDiam * stretch;
    shortDiam = baseDiam * (1 + tiltT * 0.18);
    stampAngle = Math.atan2(tiltY, tiltX);
    // Soften tilted strokes into authentic side-lead shading on paper tooth (0.52..0.72)
    targetOpacity = 0.52 + Math.min(1, pr) * 0.20;
  }

  // Compensate alpha for overlapping stamp accumulation so center reaches exact targetOpacity
  const overlap = isSingleDot ? 1 : Math.max(1, Math.min(12, baseDiam / Math.max(0.35, step)));
  const stampAlpha = isSingleDot
    ? Math.min(1, targetOpacity)
    : Math.max(0.16, Math.min(0.96, 1 - Math.pow(1 - Math.min(0.985, targetOpacity), 1 / overlap)));

  // Deterministic perpendicular micro-jitter (±0.10 * width)
  const jitterOffset = (hashStamp(stampIndex, 1) - 0.5) * 0.20 * width * taper;
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  const sx = x + nx * jitterOffset;
  const sy = y + ny * jitterOffset;

  const variant = ((stampIndex + (hashStamp(stampIndex, 2) > 0.65 ? 1 : 0)) % GRAPHITE_STAMP_VARIANTS) as 0 | 1 | 2;
  const stamp = stamps[variant];

  ctx.globalAlpha = stampAlpha;
  if (isTilted || Math.abs(stampAngle) > 0.01) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(stampAngle);
    ctx.drawImage(stamp, -longDiam * 0.5, -shortDiam * 0.5, longDiam, shortDiam);
    ctx.restore();
  } else {
    ctx.drawImage(stamp, sx - longDiam * 0.5, sy - shortDiam * 0.5, longDiam, shortDiam);
  }
}

/**
 * Deterministic heightfield graphite stamp renderer shared identically by LiveInkRenderer
 * (incremental O(1)) and committed stroke bitmap caching (zero jump on pen-up).
 */
function renderGraphiteStamps(
  ctx: CanvasRenderingContext2D,
  points: StrokePoint[],
  color: string,
  width: number,
  hasPressure: boolean,
  state: GraphiteStampState,
  isFinal: boolean,
  isCoarse: boolean,
): void {
  const len = points.length;
  if (!len) return;
  const stamps = getGraphiteStampSet(color);
  if (!stamps) return;

  const step = isCoarse ? Math.max(0.85, width * 0.30) : Math.max(0.65, width * 0.24);
  const prevAlpha = ctx.globalAlpha;

  const walkSubSegment = (
    ax: number, ay: number, ap: number, atx: number, aty: number, ataper: number,
    bx: number, by: number, bp: number, btx: number, bty: number, btaper: number,
  ) => {
    const dx = bx - ax;
    const dy = by - ay;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1e-4) return;
    const angle = Math.atan2(dy, dx);
    state.lastAngle = angle;

    let dist = state.carriedDist;
    while (dist <= segLen) {
      const t = dist / segLen;
      const sx = ax + dx * t;
      const sy = ay + dy * t;
      const sp = ap + (bp - ap) * t;
      const stx = atx + (btx - atx) * t;
      const sty = aty + (bty - aty) * t;
      const staper = ataper + (btaper - ataper) * t;
      emitSingleGraphiteStamp(ctx, stamps, sx, sy, angle, width, step, sp, hasPressure, stx, sty, staper, state.stampIndex, false);
      state.stampIndex++;
      dist += step;
    }
    state.carriedDist = dist - segLen;
    state.lastPt = { x: bx, y: by };
  };

  const walkQuadratic = (
    pStart: Point, prStart: number, txStart: number, tyStart: number, tapStart: number,
    pCtrl: StrokePoint, tapCtrl: number,
    pEnd: Point, prEnd: number, txEnd: number, tyEnd: number, tapEnd: number,
  ) => {
    const chord = Math.hypot(pEnd.x - pStart.x, pEnd.y - pStart.y) + Math.hypot(pCtrl.x - pStart.x, pCtrl.y - pStart.y);
    const subs = Math.max(1, Math.min(8, Math.ceil(chord / Math.max(2, step * 3))));
    let ax = pStart.x, ay = pStart.y, ap = prStart, atx = txStart, aty = tyStart, atap = tapStart;
    const prCtrl = pCtrl.pressure ?? 0.5;
    const txCtrl = pCtrl.tiltX || 0;
    const tyCtrl = pCtrl.tiltY || 0;
    for (let s = 1; s <= subs; s++) {
      const t = s / subs;
      const omt = 1 - t;
      const bx = omt * omt * pStart.x + 2 * omt * t * pCtrl.x + t * t * pEnd.x;
      const by = omt * omt * pStart.y + 2 * omt * t * pCtrl.y + t * t * pEnd.y;
      const bp = omt * omt * prStart + 2 * omt * t * prCtrl + t * t * prEnd;
      const btx = omt * omt * txStart + 2 * omt * t * txCtrl + t * t * txEnd;
      const bty = omt * omt * tyStart + 2 * omt * t * tyCtrl + t * t * tyEnd;
      const btap = omt * omt * tapStart + 2 * omt * t * tapCtrl + t * t * tapEnd;
      walkSubSegment(ax, ay, ap, atx, aty, atap, bx, by, bp, btx, bty, btap);
      ax = bx; ay = by; ap = bp; atx = btx; aty = bty; atap = btap;
    }
  };

  // Entry dot (point 0) — emitted exactly once for both live and committed strokes
  if (state.lastIdx === 0) {
    const p0 = points[0];
    const pNext = points[1];
    const initAngle = pNext ? Math.atan2(pNext.y - p0.y, pNext.x - p0.x) : 0;
    const isTap = len === 1;
    const tapTaper = len === 1 ? 1.0 : 0.76;
    emitSingleGraphiteStamp(
      ctx,
      stamps,
      p0.x,
      p0.y,
      initAngle,
      width,
      step,
      p0.pressure ?? 0.5,
      hasPressure,
      p0.tiltX || 0,
      p0.tiltY || 0,
      tapTaper,
      state.stampIndex,
      isTap,
    );
    state.stampIndex++;
    state.lastAngle = initAngle;
    state.lastMid = { x: p0.x, y: p0.y };
    state.lastPt = { x: p0.x, y: p0.y };
    state.carriedDist = step;
    state.lastIdx = 1;
  }

  // First half-segment: p0 -> midpoint(p0, p1) with natural entry taper on first 2 points
  if (len >= 2 && state.lastIdx === 1) {
    const p0 = points[0];
    const p1 = points[1];
    const m01 = { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 };
    walkSubSegment(
      p0.x, p0.y, p0.pressure ?? 0.5, p0.tiltX || 0, p0.tiltY || 0, 0.76,
      m01.x, m01.y, ((p0.pressure ?? 0.5) + (p1.pressure ?? 0.5)) * 0.5,
      ((p0.tiltX || 0) + (p1.tiltX || 0)) * 0.5,
      ((p0.tiltY || 0) + (p1.tiltY || 0)) * 0.5,
      0.92,
    );
    state.lastMid = m01;
    state.lastIdx = 2;
  }

  // Interior quadratic spans: mid(i-1, i) -> p_i -> mid(i, i+1)
  for (let i = state.lastIdx - 1; i < len - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    const startPt = state.lastMid || { x: (prev.x + curr.x) * 0.5, y: (prev.y + curr.y) * 0.5 };
    const endPt = { x: (curr.x + next.x) * 0.5, y: (curr.y + next.y) * 0.5 };
    const tapStart = i === 1 ? 0.92 : 1;
    const tapCtrl = i === 1 ? 0.98 : 1;
    const tapEnd = 1;
    walkQuadratic(
      startPt, ((prev.pressure ?? 0.5) + (curr.pressure ?? 0.5)) * 0.5,
      ((prev.tiltX || 0) + (curr.tiltX || 0)) * 0.5,
      ((prev.tiltY || 0) + (curr.tiltY || 0)) * 0.5,
      tapStart,
      curr, tapCtrl,
      endPt, ((curr.pressure ?? 0.5) + (next.pressure ?? 0.5)) * 0.5,
      ((curr.tiltX || 0) + (next.tiltX || 0)) * 0.5,
      ((curr.tiltY || 0) + (next.tiltY || 0)) * 0.5,
      tapEnd,
    );
    state.lastMid = endPt;
    state.lastIdx = i + 2;
  }

  // Final exit tail segment: lastMid -> p_{len-1} with subtle natural lift taper
  if (isFinal && len >= 2) {
    const prev = points[len - 2];
    const last = points[len - 1];
    const startPt = state.lastMid || { x: (prev.x + last.x) * 0.5, y: (prev.y + last.y) * 0.5 };
    walkSubSegment(
      startPt.x, startPt.y, ((prev.pressure ?? 0.5) + (last.pressure ?? 0.5)) * 0.5,
      ((prev.tiltX || 0) + (last.tiltX || 0)) * 0.5,
      ((prev.tiltY || 0) + (last.tiltY || 0)) * 0.5,
      1.0,
      last.x, last.y, last.pressure ?? 0.5,
      last.tiltX || 0, last.tiltY || 0,
      len > 2 ? 0.62 : 0.78,
    );
  }

  ctx.globalAlpha = prevAlpha;
}

/** Rasterizes a committed pencil stroke once into a tight offscreen bitmap (up to ~2x scale, 2048px cap). */
function getOrBuildPencilBitmap(el: CanvasElement, color: string): CachedPencilBitmap | null {
  if (typeof document === 'undefined') return null;
  const rawPoints = el.points || [];
  if (!rawPoints.length) return null;
  const width = el.strokeWidth || 1.8;
  const hasPressure = el.pressureEnabled !== false && (rawPoints[0]?.pressure !== undefined || rawPoints[rawPoints.length - 1]?.pressure !== undefined);

  const cached = pencilBitmapCache.get(el);
  if (
    cached &&
    cached.pointsRef === rawPoints &&
    cached.pointsLen === rawPoints.length &&
    cached.color === color &&
    cached.width === width &&
    cached.pressureEnabled === hasPressure
  ) {
    return cached;
  }

  let minX = rawPoints[0].x, maxX = rawPoints[0].x;
  let minY = rawPoints[0].y, maxY = rawPoints[0].y;
  for (let i = 1; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const pad = Math.max(8, width * 2.8 + 4);
  const worldX = minX - pad;
  const worldY = minY - pad;
  const worldW = Math.max(1, maxX - minX + pad * 2);
  const worldH = Math.max(1, maxY - minY + pad * 2);
  const maxSide = Math.max(worldW, worldH);
  const scale = Math.min(2, 2048 / Math.max(1, maxSide));
  const pixelW = Math.max(1, Math.ceil(worldW * scale));
  const pixelH = Math.max(1, Math.ceil(worldH * scale));

  const offscreen = document.createElement('canvas');
  offscreen.width = pixelW;
  offscreen.height = pixelH;
  const octx = offscreen.getContext('2d');
  if (!octx) return null;

  octx.setTransform(scale, 0, 0, scale, -worldX * scale, -worldY * scale);
  const state = createGraphiteStampState();
  const isCoarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
  renderGraphiteStamps(octx, rawPoints, color, width, hasPressure, state, true, isCoarse);

  const entry: CachedPencilBitmap = {
    pointsRef: rawPoints,
    pointsLen: rawPoints.length,
    color,
    width,
    pressureEnabled: hasPressure,
    canvas: offscreen,
    worldX,
    worldY,
    worldW,
    worldH,
  };
  pencilBitmapCache.set(el, entry);
  return entry;
}

function getDotGridPattern(
  ctx: CanvasRenderingContext2D,
  tilePx: number,
  dpr: number,
  dotColor: string,
): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  const key = `${tilePx}:${dpr.toFixed(2)}:${dotColor}`;
  let ctxMap = dotGridPatterns.get(ctx);
  if (!ctxMap) {
    ctxMap = new Map<string, CanvasPattern>();
    dotGridPatterns.set(ctx, ctxMap);
  }
  const cached = ctxMap.get(key);
  if (cached) return cached;

  const tile = document.createElement('canvas');
  tile.width = tilePx;
  tile.height = tilePx;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  tctx.fillStyle = dotColor;
  tctx.beginPath();
  tctx.arc(tilePx / 2, tilePx / 2, 1.25 * dpr, 0, Math.PI * 2);
  tctx.fill();

  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return null;
  if (ctxMap.size >= MAX_DOT_GRID_CACHE) {
    const oldest = ctxMap.keys().next().value;
    if (oldest !== undefined) ctxMap.delete(oldest);
  }
  ctxMap.set(key, pattern);
  return pattern;
}

type RibbonSample = { x: number; y: number; hw: number };

/** Builds a smooth GPU-stroked Path2D using quadraticCurveTo midpoints. */
function buildSmoothStrokePath2D(pts: StrokePoint[], smoothing: number): Path2D {
  const path = new Path2D();
  const n = pts.length;
  if (!n) return path;
  path.moveTo(pts[0].x, pts[0].y);
  if (n === 1) {
    path.lineTo(pts[0].x + 0.01, pts[0].y);
    return path;
  }
  if (smoothing > 0 && n > 2) {
    for (let i = 1; i < n - 1; i++) {
      path.quadraticCurveTo(
        pts[i].x,
        pts[i].y,
        (pts[i].x + pts[i + 1].x) * 0.5,
        (pts[i].y + pts[i + 1].y) * 0.5,
      );
    }
    path.lineTo(pts[n - 1].x, pts[n - 1].y);
  } else {
    for (let i = 1; i < n; i++) path.lineTo(pts[i].x, pts[i].y);
  }
  return path;
}

/** Deduplicates near-coincident points and adaptively subdivides quadratic curves for silky ribbons. */
function resampleRibbonPoints(raw: StrokePoint[], smoothing: number): StrokePoint[] {
  const dedup: StrokePoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (!dedup.length) {
      dedup.push(p);
      continue;
    }
    const prev = dedup[dedup.length - 1];
    if (Math.hypot(p.x - prev.x, p.y - prev.y) >= 0.35 || i === raw.length - 1) {
      dedup.push(p);
    }
  }
  if (dedup.length < 3) return dedup;

  const out: StrokePoint[] = [dedup[0]];
  const divisor = smoothing > 0 ? 2.5 : 4.0;
  const maxSteps = smoothing > 0 ? 8 : 5;
  for (let i = 1; i < dedup.length - 1; i++) {
    const prev = dedup[i - 1];
    const curr = dedup[i];
    const next = dedup[i + 1];
    const sx = i === 1 ? prev.x : (prev.x + curr.x) * 0.5;
    const sy = i === 1 ? prev.y : (prev.y + curr.y) * 0.5;
    const ex = i === dedup.length - 2 ? next.x : (curr.x + next.x) * 0.5;
    const ey = i === dedup.length - 2 ? next.y : (curr.y + next.y) * 0.5;
    const span = Math.hypot(ex - sx, ey - sy);
    const steps = Math.max(2, Math.min(maxSteps, Math.ceil(span / divisor)));
    const pStart = i === 1 ? (prev.pressure ?? 0.5) : ((prev.pressure ?? 0.5) + (curr.pressure ?? 0.5)) * 0.5;
    const pEnd = i === dedup.length - 2 ? (next.pressure ?? 0.5) : ((curr.pressure ?? 0.5) + (next.pressure ?? 0.5)) * 0.5;
    const pCtrl = curr.pressure ?? 0.5;
    const tx = curr.tiltX || 0;
    const ty = curr.tiltY || 0;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const omt = 1 - t;
      const x = omt * omt * sx + 2 * omt * t * curr.x + t * t * ex;
      const y = omt * omt * sy + 2 * omt * t * curr.y + t * t * ey;
      const pressure = omt * omt * pStart + 2 * omt * t * pCtrl + t * t * pEnd;
      out.push({ x, y, pressure, tiltX: tx, tiltY: ty });
    }
  }
  return out;
}

/**
 * Builds a single closed variable-width ribbon Path2D with curved quadraticCurveTo outlines,
 * sharp-turn bow-tie protection, and true circular arc() start/end caps.
 */
function buildVariableWidthRibbonPath(samples: RibbonSample[]): Path2D {
  const path = new Path2D();
  const n = samples.length;
  if (n < 2) return path;

  // 3-point smoothing pass on half-widths for organic width transitions
  const smoothHw = new Float32Array(n);
  smoothHw[0] = samples[0].hw;
  for (let i = 1; i < n - 1; i++) {
    smoothHw[i] = 0.25 * samples[i - 1].hw + 0.5 * samples[i].hw + 0.25 * samples[i + 1].hw;
  }
  smoothHw[n - 1] = samples[n - 1].hw;

  // Compute per-segment unit tangents
  const segTx = new Float32Array(n - 1);
  const segTy = new Float32Array(n - 1);
  let lastValidTx = 1;
  let lastValidTy = 0;
  for (let i = 0; i < n - 1; i++) {
    const dx = samples[i + 1].x - samples[i].x;
    const dy = samples[i + 1].y - samples[i].y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-4) {
      lastValidTx = dx / len;
      lastValidTy = dy / len;
    }
    segTx[i] = lastValidTx;
    segTy[i] = lastValidTy;
  }

  const left: Point[] = new Array(n);
  const right: Point[] = new Array(n);
  let firstNx = -segTy[0];
  let firstNy = segTx[0];
  let lastNx = -segTy[n - 2];
  let lastNy = segTx[n - 2];

  for (let i = 0; i < n; i++) {
    let tx: number;
    let ty: number;
    let hw = smoothHw[i];

    if (i === 0) {
      tx = segTx[0];
      ty = segTy[0];
    } else if (i === n - 1) {
      tx = segTx[n - 2];
      ty = segTy[n - 2];
    } else {
      const ptx = segTx[i - 1];
      const pty = segTy[i - 1];
      const ntx = segTx[i];
      const nty = segTy[i];
      const dot = ptx * ntx + pty * nty;
      if (dot < 0.3) {
        // Guard sharp turns against bow-tie folds / normal inversion
        const bx = ptx + ntx;
        const by = pty + nty;
        const bLen = Math.hypot(bx, by);
        if (bLen > 0.25) {
          tx = bx / bLen;
          ty = by / bLen;
        } else {
          tx = ptx;
          ty = pty;
        }
        // Gently clamp offset on extreme hairpins to prevent inner edge self-intersection
        const prevSegLen = Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
        const nextSegLen = Math.hypot(samples[i + 1].x - samples[i].x, samples[i + 1].y - samples[i].y);
        const minSeg = Math.max(0.4, Math.min(prevSegLen, nextSegLen));
        const turnFactor = Math.max(0.55, (dot + 1) * 0.5);
        hw = Math.min(hw, Math.max(hw * turnFactor, minSeg * 0.95));
      } else {
        const bx = ptx + ntx;
        const by = pty + nty;
        const bLen = Math.hypot(bx, by) || 1;
        tx = bx / bLen;
        ty = by / bLen;
      }
    }

    const nx = -ty;
    const ny = tx;
    if (i === 0) { firstNx = nx; firstNy = ny; }
    if (i === n - 1) { lastNx = nx; lastNy = ny; }
    left[i] = { x: samples[i].x + nx * hw, y: samples[i].y + ny * hw };
    right[i] = { x: samples[i].x - nx * hw, y: samples[i].y - ny * hw };
  }

  // Start rounded cap (true circular arc from right[0] around back to left[0])
  const startPt = samples[0];
  const startR = Math.max(0.2, smoothHw[0]);
  const startAngle = Math.atan2(-firstNy, -firstNx);
  path.arc(startPt.x, startPt.y, startR, startAngle, startAngle - Math.PI, true);

  // Left edge forward with smooth quadraticCurveTo midpoints
  if (n === 2) {
    path.lineTo(left[1].x, left[1].y);
  } else {
    for (let i = 1; i < n - 1; i++) {
      path.quadraticCurveTo(
        left[i].x,
        left[i].y,
        (left[i].x + left[i + 1].x) * 0.5,
        (left[i].y + left[i + 1].y) * 0.5,
      );
    }
    path.lineTo(left[n - 1].x, left[n - 1].y);
  }

  // End rounded cap (true circular arc from left[n-1] around front to right[n-1])
  const endPt = samples[n - 1];
  const endR = Math.max(0.2, smoothHw[n - 1]);
  const endAngle = Math.atan2(lastNy, lastNx);
  path.arc(endPt.x, endPt.y, endR, endAngle, endAngle - Math.PI, true);

  // Right edge backward with smooth quadraticCurveTo midpoints
  if (n === 2) {
    path.lineTo(right[0].x, right[0].y);
  } else {
    for (let i = n - 2; i >= 1; i--) {
      path.quadraticCurveTo(
        right[i].x,
        right[i].y,
        (right[i].x + right[i - 1].x) * 0.5,
        (right[i].y + right[i - 1].y) * 0.5,
      );
    }
    path.lineTo(right[0].x, right[0].y);
  }

  path.closePath();
  return path;
}

const FIXED_FOUNTAIN_NIB = (-40 * Math.PI) / 180;

function computeSampleHalfWidth(
  kind: NonNullable<CanvasElement['penKind']>,
  width: number,
  hasPressure: boolean,
  p: StrokePoint,
  dx: number,
  dy: number,
  taper = 1,
): { hw: number; tiltMag: number } {
  const pr = hasPressure ? (p.pressure ?? 0.5) : 0.5;
  const tiltDeg = Math.hypot(p.tiltX || 0, p.tiltY || 0);
  const tiltMag = Math.min(1, tiltDeg / 65);
  const segLen = Math.hypot(dx, dy);
  let w = width;
  if (kind === 'pencil') {
    const tiltBoost = tiltMag > 0.2 ? 1 + (tiltMag - 0.2) * 1.45 : 1;
    const pFactor = hasPressure ? 0.50 + pr * 0.85 : 1.0;
    w = Math.max(0.55, width * pFactor * tiltBoost * taper);
  } else if (kind === 'ballpoint') {
    // Subtle rollerball velocity variation so strokes breathe naturally unlike uniform fineliners
    const velFactor = 1.06 - Math.min(0.22, segLen * 0.006);
    const pFactor = hasPressure ? 0.86 + pr * 0.28 : 1.0;
    w = Math.max(0.5, width * pFactor * velFactor * taper);
  } else if (kind === 'fountain') {
    // Steady natural calligraphy nib angle (-39°), nudged only when real stylus twist is reported
    const nibAngle = typeof p.twist === 'number' && p.twist > 0
      ? FIXED_FOUNTAIN_NIB + (p.twist * Math.PI) / 180
      : FIXED_FOUNTAIN_NIB;
    const cross = segLen > 0.15 ? Math.abs(Math.sin(Math.atan2(dy, dx) - nibAngle)) : 0.65;
    const nibFactor = 0.28 + 0.96 * cross;
    const velFactor = 1.05 - Math.min(0.18, segLen * 0.005);
    const pFactor = hasPressure ? 0.72 + pr * 0.56 : 1.0;
    w = Math.max(0.42, width * pFactor * nibFactor * velFactor * taper);
  } else if (kind === 'brush') {
    const velFactor = 1.10 - Math.min(0.28, segLen * 0.007);
    const pFactor = hasPressure ? 0.20 + pr * 1.38 : 0.95;
    w = Math.max(0.32, width * pFactor * velFactor * taper);
  }
  return { hw: w * 0.5, tiltMag };
}

function getOrBuildStrokeGeometry(el: CanvasElement, final: boolean, forcePressure: boolean): CachedStrokeGeometry | null {
  const rawPoints = el.points || [];
  if (!rawPoints.length) return null;

  if (final) {
    const cached = strokePathCache.get(el);
    if (cached && cached.pointsRef === rawPoints && cached.pointsLen === rawPoints.length) {
      return cached;
    }
  }

  const width = el.strokeWidth || (el.isHighlighter ? 14 : 1.5);
  const smoothing = el.smoothing ?? 1;
  const stabilized = stabilizeStrokePoints(rawPoints, smoothing);

  let geom: CachedStrokeGeometry;

  if (el.isHighlighter) {
    // Chisel-tip (flat butt) highlighter ends for crisp marker feel
    geom = {
      pointsRef: rawPoints,
      pointsLen: rawPoints.length,
      path: buildSmoothStrokePath2D(stabilized, smoothing),
      mode: 'stroke',
      avgTilt: 0,
      lineWidth: width,
      lineCap: 'butt',
      alpha: 1,
    };
  } else {
    const kind = el.penKind || 'fineliner';
    // Keep fineliner on ultra-crisp uniform GPU Path2D stroke; route ballpoint through lightweight dynamic ribbon
    if (kind === 'fineliner') {
      geom = {
        pointsRef: rawPoints,
        pointsLen: rawPoints.length,
        path: buildSmoothStrokePath2D(stabilized, smoothing),
        mode: 'stroke',
        avgTilt: 0,
        lineWidth: width,
        lineCap: 'round',
        alpha: 1,
      };
    } else {
      const hasPressure = forcePressure || (el.pressureEnabled !== false && (stabilized[0]?.pressure !== undefined || stabilized[stabilized.length - 1]?.pressure !== undefined));
      const pts = resampleRibbonPoints(stabilized, smoothing);
      const totalLen = pts.length;

      if (totalLen < 2 || (Math.hypot(pts[totalLen - 1].x - pts[0].x, pts[totalLen - 1].y - pts[0].y) < 0.45 && totalLen <= 2)) {
        const p = pts[0];
        const pr = hasPressure ? (p.pressure ?? 0.5) : 0.5;
        const radius = Math.max(0.45, width * 0.5 * (kind === 'brush' ? 0.55 + pr * 0.65 : 0.85 + pr * 0.25));
        const dotPath = new Path2D();
        if (kind === 'fountain') {
          const nibAngle = typeof p.twist === 'number' && p.twist > 0
            ? FIXED_FOUNTAIN_NIB + (p.twist * Math.PI) / 180
            : FIXED_FOUNTAIN_NIB;
          dotPath.ellipse(p.x, p.y, radius * 1.15, Math.max(0.35, radius * 0.45), nibAngle, 0, Math.PI * 2);
        } else {
          dotPath.arc(p.x, p.y, radius, 0, Math.PI * 2);
        }
        const tiltMag = Math.min(1, Math.hypot(p.tiltX || 0, p.tiltY || 0) / 65);
        geom = {
          pointsRef: rawPoints,
          pointsLen: rawPoints.length,
          path: dotPath,
          mode: 'fill',
          avgTilt: tiltMag,
          lineWidth: width,
          lineCap: 'round',
          alpha: kind === 'fountain' ? 0.96 : kind === 'ballpoint' ? 0.90 : kind === 'pencil' ? 0.88 : 1,
        };
      } else {
        const samples: RibbonSample[] = new Array(totalLen);
        let tiltSum = 0;
        let pressureSum = 0;
        for (let i = 0; i < totalLen; i++) {
          const p = pts[i];
          const prev = pts[Math.max(0, i - 1)];
          const next = pts[Math.min(totalLen - 1, i + 1)];
          pressureSum += hasPressure ? (p.pressure ?? 0.5) : 0.55;
          let taper = 1;
          if (kind === 'pencil' && totalLen > 4) {
            if (i < 2) taper = 0.72 + i * 0.14;
            else if (final && i >= totalLen - 3) taper = 0.55 + (totalLen - 1 - i) * 0.18;
          } else if (kind === 'fountain' && totalLen > 4) {
            if (i < 2) taper = 0.62 + i * 0.19;
            else if (final && i >= totalLen - 3) taper = 0.45 + (totalLen - 1 - i) * 0.22;
          } else if (kind === 'brush' && totalLen > 4) {
            if (i < 3) taper = 0.42 + (i / 3) * 0.58;
            else if (final && i >= totalLen - 4) taper = 0.28 + ((totalLen - 1 - i) / 4) * 0.72;
          } else if (kind === 'ballpoint' && totalLen > 4) {
            if (i < 1) taper = 0.82;
            else if (final && i === totalLen - 1) taper = 0.78;
          }
          const { hw, tiltMag } = computeSampleHalfWidth(kind, width, hasPressure, p, next.x - prev.x, next.y - prev.y, taper);
          tiltSum += tiltMag;
          samples[i] = { x: p.x, y: p.y, hw };
        }
        const avgTilt = tiltSum / totalLen;
        const avgPressure = pressureSum / totalLen;
        const shadingAlpha = kind === 'pencil'
          ? Math.max(0.46, Math.min(0.92, 0.62 + avgPressure * 0.34 - avgTilt * 0.22))
          : kind === 'fountain'
            ? 0.96
            : kind === 'ballpoint'
              ? 0.90
              : 1;
        geom = {
          pointsRef: rawPoints,
          pointsLen: rawPoints.length,
          path: buildVariableWidthRibbonPath(samples),
          mode: 'fill',
          avgTilt,
          lineWidth: width,
          lineCap: 'round',
          alpha: shadingAlpha,
        };
      }
    }
  }

  if (final) strokePathCache.set(el, geom);
  return geom;
}

function drawStroke(ctx: CanvasRenderingContext2D, el: CanvasElement, _start = 0, _end = el.points?.length || 0, final = true, forcePressure = false) {
  const kind = el.penKind || 'fineliner';
  if (!el.isHighlighter && kind === 'pencil') {
    const rawPoints = el.points || [];
    if (!rawPoints.length) return;
    const strokeColor = typeof ctx.fillStyle === 'string' ? ctx.fillStyle : el.color || '#1C1917';
    if (final) {
      const bitmap = getOrBuildPencilBitmap(el, strokeColor);
      if (bitmap) {
        ctx.drawImage(bitmap.canvas, bitmap.worldX, bitmap.worldY, bitmap.worldW, bitmap.worldH);
        return;
      }
    }
    const width = el.strokeWidth || 1.8;
    const hasPressure = forcePressure || (el.pressureEnabled !== false && (rawPoints[0]?.pressure !== undefined || rawPoints[rawPoints.length - 1]?.pressure !== undefined));
    const isCoarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
    renderGraphiteStamps(ctx, rawPoints, strokeColor, width, hasPressure, createGraphiteStampState(), final, isCoarse);
    return;
  }

  const geom = getOrBuildStrokeGeometry(el, final, forcePressure);
  if (!geom) return;
  const baseAlpha = ctx.globalAlpha;

  if (geom.mode === 'stroke') {
    ctx.lineCap = geom.lineCap;
    ctx.lineJoin = 'round';
    ctx.lineWidth = geom.lineWidth;
    ctx.globalAlpha = baseAlpha * geom.alpha;
    ctx.stroke(geom.path);
    ctx.globalAlpha = baseAlpha;
    return;
  }

  const prevFill = ctx.fillStyle;
  ctx.globalAlpha = baseAlpha * geom.alpha;
  ctx.fill(geom.path);
  ctx.fillStyle = prevFill;
  ctx.globalAlpha = baseAlpha;
}

/** Stamps a single smooth tapered capsule between two ribbon samples (O(1) live ink). */
function stampTaperedCapsule(ctx: CanvasRenderingContext2D, a: RibbonSample, b: RibbonSample, includeStartCap: boolean) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const ra = Math.max(0.25, a.hw);
  const rb = Math.max(0.25, b.hw);
  if (dist < 0.05) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, Math.max(ra, rb), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const angle = Math.atan2(ny, nx);
  ctx.beginPath();
  if (includeStartCap) {
    ctx.arc(a.x, a.y, ra, angle - Math.PI, angle, true);
  } else {
    ctx.moveTo(a.x - nx * ra, a.y - ny * ra);
    ctx.lineTo(a.x + nx * ra, a.y + ny * ra);
  }
  ctx.lineTo(b.x + nx * rb, b.y + ny * rb);
  ctx.arc(b.x, b.y, rb, angle, angle - Math.PI, true);
  ctx.closePath();
  ctx.fill();
}

/** Ephemeral low-latency predicted ink preview drawn on liveCanvas; never persisted to stroke. */
export function drawPredictedStrokeTail(
  ctx: CanvasRenderingContext2D,
  stroke: CanvasElement,
  predictedPoints: StrokePoint[],
  options: SceneOptions,
  parent?: CanvasElement,
) {
  const realPoints = stroke.points;
  if (!realPoints?.length || !predictedPoints.length) return;
  const anchor = realPoints[realPoints.length - 1];
  const tailElement: CanvasElement = {
    ...stroke,
    points: [anchor, ...predictedPoints],
  };
  const { dpr, viewport: v } = options;
  ctx.save();
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY);
  const region = stroke.notebookClip ? options.notebookRegions?.find(r => r.pageNumber === stroke.notebookPageNumber) : undefined;
  if (region) { ctx.beginPath(); ctx.rect(region.x, region.y, region.width, region.height); ctx.clip(); }
  if (parent) { const layout = textLayout(parent); roundedRectPath(ctx, parent.x, parent.y, layout.width, layout.height, 9); ctx.clip(); }
  ctx.fillStyle = ctx.strokeStyle = stroke.color || options.textColor;
  if (stroke.isHighlighter) ctx.globalAlpha = 0.28;
  drawStroke(ctx, tailElement, 0, tailElement.points!.length, true);
  ctx.restore();
}

/**
 * O(1) incremental live ink renderer — zero offscreen surfaces, zero full-stroke rebuilds.
 * Translucent pens (highlighter, ballpoint, fountain, pencil) apply opacity/blend via CSS on
 * liveCanvas so incremental segments never double-darken at joints or self-overlaps.
 */
export class LiveInkRenderer {
  private strokeId: string | null = null;
  private drawnCount = 0;
  private lastMid: Point | null = null;
  private lastSample: RibbonSample | null = null;
  private graphiteState: GraphiteStampState = createGraphiteStampState();
  private lastViewportKey = '';
  private lastCanvasW = 0;
  private lastCanvasH = 0;
  private lastBlendMode = '';
  private lastOpacity = '';

  reset(canvas?: HTMLCanvasElement | null) {
    this.strokeId = null;
    this.drawnCount = 0;
    this.lastMid = null;
    this.lastSample = null;
    this.graphiteState = createGraphiteStampState();
    this.lastViewportKey = '';
    this.lastCanvasW = 0;
    this.lastCanvasH = 0;
    if (canvas && (this.lastBlendMode !== '' || this.lastOpacity !== '')) {
      canvas.style.mixBlendMode = '';
      canvas.style.opacity = '';
    }
    this.lastBlendMode = '';
    this.lastOpacity = '';
  }

  private syncCanvasStyle(canvas: HTMLCanvasElement, blendMode: string, opacity: string) {
    if (this.lastBlendMode !== blendMode) {
      canvas.style.mixBlendMode = blendMode;
      this.lastBlendMode = blendMode;
    }
    if (this.lastOpacity !== opacity) {
      canvas.style.opacity = opacity;
      this.lastOpacity = opacity;
    }
  }

  draw(ctx: CanvasRenderingContext2D, stroke: CanvasElement, options: SceneOptions, parent?: CanvasElement): boolean {
    const points = stroke.points || [];
    if (!points.length) return true;
    const { dpr, viewport: v } = options;
    const canvas = ctx.canvas;
    const vpKey = `${dpr}|${v.zoom}|${v.panX}|${v.panY}`;
    const needsFresh =
      this.strokeId !== stroke.id ||
      this.lastViewportKey !== vpKey ||
      this.lastCanvasW !== canvas.width ||
      this.lastCanvasH !== canvas.height ||
      points.length < this.drawnCount;

    if (needsFresh) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      this.strokeId = stroke.id;
      this.drawnCount = 0;
      this.lastMid = null;
      this.lastSample = null;
      this.graphiteState = createGraphiteStampState();
      this.lastViewportKey = vpKey;
      this.lastCanvasW = canvas.width;
      this.lastCanvasH = canvas.height;
    }

    const kind = stroke.penKind || 'fineliner';
    const isDark = options.isDarkBg ?? isDarkColor(options.notebookPages?.[0]?.paperColor || options.background, false);
    // Set live canvas opacity & blend mode ONCE per stroke (never mutate per pointermove frame)
    if (this.drawnCount === 0) {
      if (stroke.isHighlighter) {
        this.syncCanvasStyle(canvas, isDark ? 'normal' : 'multiply', isDark ? '0.36' : '0.32');
      } else if (kind === 'ballpoint') {
        this.syncCanvasStyle(canvas, 'normal', '0.9');
      } else if (kind === 'fountain') {
        this.syncCanvasStyle(canvas, 'normal', '0.96');
      } else if (kind === 'pencil') {
        this.syncCanvasStyle(canvas, 'normal', '1');
      } else {
        this.syncCanvasStyle(canvas, 'normal', '1');
      }
    }

    if (points.length === this.drawnCount) return true;

    const width = stroke.strokeWidth || (stroke.isHighlighter ? 14 : 1.5);
    const color = stroke.color || options.textColor;

    ctx.save();
    ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY);
    const region = stroke.notebookClip ? options.notebookRegions?.find(r => r.pageNumber === stroke.notebookPageNumber) : undefined;
    if (region) { ctx.beginPath(); ctx.rect(region.x, region.y, region.width, region.height); ctx.clip(); }
    if (parent) { const layout = textLayout(parent); roundedRectPath(ctx, parent.x, parent.y, layout.width, layout.height, 9); ctx.clip(); }
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.globalAlpha = 1;

    // Fast native GPU incremental stroke for highlighter and fineliner
    if (stroke.isHighlighter || kind === 'fineliner') {
      ctx.lineCap = stroke.isHighlighter ? 'butt' : 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = width;
      ctx.beginPath();
      if (this.drawnCount === 0) {
        const p0 = points[0];
        if (points.length === 1) {
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p0.x + 0.01, p0.y);
          this.lastMid = p0;
        } else if (points.length === 2) {
          const mid = { x: (p0.x + points[1].x) * 0.5, y: (p0.y + points[1].y) * 0.5 };
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(mid.x, mid.y);
          this.lastMid = mid;
        } else {
          ctx.moveTo(p0.x, p0.y);
          let mid = p0;
          for (let i = 1; i < points.length - 1; i++) {
            mid = { x: (points[i].x + points[i + 1].x) * 0.5, y: (points[i].y + points[i + 1].y) * 0.5 };
            ctx.quadraticCurveTo(points[i].x, points[i].y, mid.x, mid.y);
          }
          this.lastMid = mid;
        }
      } else {
        const startIdx = Math.max(1, this.drawnCount - 1);
        const startPt = this.lastMid || points[startIdx - 1];
        ctx.moveTo(startPt.x, startPt.y);
        if (points.length === 2) {
          const mid = { x: (points[0].x + points[1].x) * 0.5, y: (points[0].y + points[1].y) * 0.5 };
          ctx.lineTo(mid.x, mid.y);
          this.lastMid = mid;
        } else {
          let mid = startPt;
          for (let i = startIdx; i < points.length - 1; i++) {
            mid = { x: (points[i].x + points[i + 1].x) * 0.5, y: (points[i].y + points[i + 1].y) * 0.5 };
            ctx.quadraticCurveTo(points[i].x, points[i].y, mid.x, mid.y);
          }
          this.lastMid = mid;
        }
      }
      ctx.stroke();
      this.drawnCount = points.length;
      ctx.restore();
      return true;
    }

    // Variable-width O(1) incremental stamping for pencil (heightfield tip stamps) and capsules for fountain/brush/ballpoint
    const hasPressure = stroke.pressureEnabled !== false && (points[0]?.pressure !== undefined || points[points.length - 1]?.pressure !== undefined);
    if (kind === 'pencil') {
      const isCoarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
      renderGraphiteStamps(ctx, points, color, width, hasPressure, this.graphiteState, false, isCoarse);
      this.drawnCount = points.length;
      ctx.restore();
      return true;
    }

    if (this.drawnCount === 0 && points.length === 1) {
      const p0 = points[0];
      const { hw } = computeSampleHalfWidth(kind, width, hasPressure, p0, 1, 0, kind === 'brush' ? 0.55 : 0.7);
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, Math.max(0.35, hw), 0, Math.PI * 2);
      ctx.fill();
      this.lastSample = { x: p0.x, y: p0.y, hw };
      this.drawnCount = 1;
      ctx.restore();
      return true;
    }

    const startIdx = this.drawnCount === 0 ? 1 : Math.max(1, this.drawnCount - 1);
    if (!this.lastSample) {
      const p0 = points[0];
      const p1 = points[1] || p0;
      const { hw } = computeSampleHalfWidth(kind, width, hasPressure, p0, p1.x - p0.x, p1.y - p0.y, kind === 'brush' ? 0.55 : 0.72);
      this.lastSample = { x: p0.x, y: p0.y, hw };
    }

    let prevS = this.lastSample;
    let firstSeg = this.drawnCount <= 1;

    for (let i = startIdx; i < points.length; i++) {
      const p = points[i];
      const prev = points[i - 1];
      const next = i < points.length - 1 ? points[i + 1] : p;
      const sx = prevS.x;
      const sy = prevS.y;
      const ex = i < points.length - 1 ? (p.x + next.x) * 0.5 : p.x;
      const ey = i < points.length - 1 ? (p.y + next.y) * 0.5 : p.y;
      const taper = i < 2 ? (kind === 'brush' ? 0.55 + i * 0.22 : 0.75 + i * 0.12) : 1;
      const { hw: targetHw } = computeSampleHalfWidth(kind, width, hasPressure, p, next.x - prev.x, next.y - prev.y, taper);
      const span = Math.hypot(ex - sx, ey - sy);
      const maxSteps = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 2 : 4;
      const steps = Math.max(1, Math.min(maxSteps, Math.ceil(span / 4.5)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const omt = 1 - t;
        const x = omt * omt * sx + 2 * omt * t * p.x + t * t * ex;
        const y = omt * omt * sy + 2 * omt * t * p.y + t * t * ey;
        const hw = prevS.hw + (targetHw - prevS.hw) * t;
        const currS: RibbonSample = { x, y, hw };
        stampTaperedCapsule(ctx, prevS, currS, firstSeg);
        prevS = currS;
        firstSeg = false;
      }
    }

    this.lastSample = prevS;
    this.drawnCount = points.length;
    ctx.restore();
    return true;
  }
}

export type PdfTileRenderInfo = { bitmap: ImageBitmap; crop: { rx: number; ry: number; rw: number; rh: number }; fullWidth: number; fullHeight: number };
export type SceneOptions = { isDarkBg?: boolean; notebookSpreadCurve?: boolean; notebookPageSide?: 'single' | 'left' | 'right'; notebookRenderZoom?: number; notebookCoverColor?: string; notebookStart?: number; notebookTotalPages?: number; notebookSurfaceOnly?: boolean; notebookRegions?: { pageNumber: number; x: number; y: number; width: number; height: number }[]; notebookPageTexts?: ReadonlyMap<number, { content?: string; richContent?: string }>; notebookTypography?: { fontFamily: string; fontSize: number; fontScale?: number; textColor?: string | null }; viewport: Viewport; dpr: number; width: number; height: number; textColor: string; images: Map<string, CanvasImageSource>; pdfTiles?: ReadonlyMap<string, PdfTileRenderInfo>; paperTexture?: CanvasImageSource | null; editingId?: string | null; background?: string; gridColor?: string; gridOpacity?: number; paper?: 'dots' | 'blank' | 'ruled' | 'grid'; pdfPages?: CanvasElement[]; notebookPages?: { x: number; y: number; width: number; height: number; paperColor: string; ruleColor: string; paper: 'dots' | 'blank' | 'ruled' | 'grid' }[]; pdfStates?: Map<string, 'opening' | 'rendering' | 'ready' | 'missing' | 'error'>; pdfErrors?: Map<string, string>; layer?: 'all' | 'background' | 'pdf' | 'content'; stickyParents?: CanvasElement[] };

export function stickyTextColor(color: string): string {
  const hex = /^#[\da-f]{6}$/i.test(color) ? color.slice(1) : 'FEF08A';
  const channels = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 > 0.38 ? '#292524' : '#FFFDF8';
}

const isOpenBitmap = (source: CanvasImageSource | undefined): source is ImageBitmap =>
  !!source && typeof (source as ImageBitmap).width === 'number' && (source as ImageBitmap).width > 0 && typeof (source as ImageBitmap).height === 'number' && (source as ImageBitmap).height > 0;

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + width - r, y); ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r); ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height); ctx.quadraticCurveTo(x, y + height, x, y + height - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

/** Screen-sized backing store, world-space scene. No world-coordinate bitmap clipping. */
export function renderScene(ctx: CanvasRenderingContext2D, elements: CanvasElement[], options: SceneOptions) {
  const { viewport: v, dpr } = options;
  const layer = options.layer || 'all';
  if (layer === 'all' || layer === 'background') {
    if (options.background) {
      if (options.notebookPages?.length) {
        if (!options.notebookSurfaceOnly) {
          drawNotebookDeskBackdrop(ctx, options.width, options.height, options.background, options.notebookPages, v, dpr);
        }
      } else {
        ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = options.background; ctx.fillRect(0, 0, options.width, options.height);
        const gridAlpha = Math.max(0.06, Math.min(1, options.gridOpacity ?? 0.34));
        const zoom = Math.max(0.01, v.zoom);
        const WORLD_STEP = 28;
        const screenStep = WORLD_STEP * zoom;
        const wLeft = -v.panX / zoom;
        const wRight = (options.width - v.panX) / zoom;
        const wTop = -v.panY / zoom;
        const wBottom = (options.height - v.panY) / zoom;
        const MAX_LINES = 240;

        if (options.paper === 'dots' || !options.paper) {
          const dotColor = options.gridColor || 'rgba(127,127,127,.36)';
          ctx.fillStyle = dotColor;
          // Draw minor dots locked strictly to world coordinates (0, 0) so they scale identically to ink.
          if (screenStep >= 6) {
            const fade = Math.min(1, Math.max(0, (screenStep - 6) / 8));
            const startX = Math.floor(wLeft / WORLD_STEP) * WORLD_STEP;
            const startY = Math.floor(wTop / WORLD_STEP) * WORLD_STEP;
            const cols = (wRight - startX) / WORLD_STEP;
            const rows = (wBottom - startY) / WORLD_STEP;
            if (cols * rows <= 12000) {
              const r = Math.max(0.65, Math.min(2.6, 1.15 * Math.sqrt(Math.max(0.2, zoom))));
              ctx.globalAlpha = gridAlpha * fade;
              ctx.beginPath();
              for (let wx = startX; wx <= wRight + WORLD_STEP; wx += WORLD_STEP) {
                const sx = wx * zoom + v.panX;
                for (let wy = startY; wy <= wBottom + WORLD_STEP; wy += WORLD_STEP) {
                  const sy = wy * zoom + v.panY;
                  ctx.rect(sx - r, sy - r, r * 2, r * 2);
                }
              }
              ctx.fill();
            }
          }
          // Gently fade in 4x major world dots when zoomed far out so spatial scale never jumps or disappears.
          const majorStep = WORLD_STEP * 4;
          const majorScreenStep = majorStep * zoom;
          if (screenStep < 12 && majorScreenStep >= 6) {
            const majorFade = Math.min(1, Math.max(0, (12 - screenStep) / 6)) * Math.min(1, Math.max(0, (majorScreenStep - 6) / 6));
            const startX = Math.floor(wLeft / majorStep) * majorStep;
            const startY = Math.floor(wTop / majorStep) * majorStep;
            const r = Math.max(0.9, Math.min(2.0, 1.3));
            ctx.globalAlpha = gridAlpha * majorFade * 0.75;
            ctx.beginPath();
            for (let wx = startX; wx <= wRight + majorStep; wx += majorStep) {
              const sx = wx * zoom + v.panX;
              for (let wy = startY; wy <= wBottom + majorStep; wy += majorStep) {
                const sy = wy * zoom + v.panY;
                ctx.rect(sx - r, sy - r, r * 2, r * 2);
              }
            }
            ctx.fill();
          }
        } else if (options.paper === 'ruled' || options.paper === 'grid') {
          const snap = (coord: number) => (Math.round(coord * dpr) + 0.5) / dpr;
          const lineColor = options.gridColor || 'rgba(127,127,127,.34)';
          const scaledLineW = Math.max(0.75 / dpr, Math.min(2.2, 0.9 * Math.sqrt(Math.max(0.35, zoom))));
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = scaledLineW;

          if (screenStep >= 5) {
            const fade = Math.min(1, Math.max(0, (screenStep - 5) / 7));
            const startX = Math.floor(wLeft / WORLD_STEP) * WORLD_STEP;
            const startY = Math.floor(wTop / WORLD_STEP) * WORLD_STEP;
            const xCount = Math.ceil((wRight - startX) / WORLD_STEP);
            const yCount = Math.ceil((wBottom - startY) / WORLD_STEP);
            ctx.globalAlpha = gridAlpha * fade;
            ctx.beginPath();
            if (options.paper === 'grid' && xCount <= MAX_LINES) {
              for (let wx = startX; wx <= wRight + WORLD_STEP; wx += WORLD_STEP) {
                const sx = snap(wx * zoom + v.panX);
                ctx.moveTo(sx, 0);
                ctx.lineTo(sx, options.height);
              }
            }
            if (yCount <= MAX_LINES) {
              for (let wy = startY; wy <= wBottom + WORLD_STEP; wy += WORLD_STEP) {
                const sy = snap(wy * zoom + v.panY);
                ctx.moveTo(0, sy);
                ctx.lineTo(options.width, sy);
              }
            }
            ctx.stroke();
          }

          const majorStep = WORLD_STEP * 4;
          const majorScreenStep = majorStep * zoom;
          if (screenStep < 10 && majorScreenStep >= 5) {
            const majorFade = Math.min(1, Math.max(0, (10 - screenStep) / 5)) * Math.min(1, Math.max(0, (majorScreenStep - 5) / 6));
            const startX = Math.floor(wLeft / majorStep) * majorStep;
            const startY = Math.floor(wTop / majorStep) * majorStep;
            const xCount = Math.ceil((wRight - startX) / majorStep);
            const yCount = Math.ceil((wBottom - startY) / majorStep);
            ctx.globalAlpha = gridAlpha * majorFade * 0.72;
            ctx.beginPath();
            if (options.paper === 'grid' && xCount <= MAX_LINES) {
              for (let wx = startX; wx <= wRight + majorStep; wx += majorStep) {
                const sx = snap(wx * zoom + v.panX);
                ctx.moveTo(sx, 0);
                ctx.lineTo(sx, options.height);
              }
            }
            if (yCount <= MAX_LINES) {
              for (let wy = startY; wy <= wBottom + majorStep; wy += majorStep) {
                const sy = snap(wy * zoom + v.panY);
                ctx.moveTo(0, sy);
                ctx.lineTo(options.width, sy);
              }
            }
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }
    if (options.notebookPages?.length) {
      const paperZoom = options.notebookRenderZoom || v.zoom;
      const pageStart = options.notebookStart || 1;
      const totalPages = Math.max(pageStart + options.notebookPages.length - 1, options.notebookTotalPages || 2);
      const singlePage = options.notebookPageSide ? options.notebookPageSide === 'single' : options.notebookPages.length === 1;
      const texture = options.paperTexture || getSharedPaperTexture();
      ctx.save();
      ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY);
      drawCachedNotebookSpread(ctx, options.notebookPages, {
        coverColor: options.notebookCoverColor,
        singlePage,
        pageSide: options.notebookPageSide,
        pageStart,
        totalPages,
        paperZoom,
        drawZoom: v.zoom,
        dpr,
        surfaceOnly: options.notebookSurfaceOnly,
        paperTexture: texture,
        renderZoomOverride: options.notebookRenderZoom,
      });
      ctx.restore();
    }
  }
  const visible = { left: -v.panX / v.zoom, top: -v.panY / v.zoom, right: (options.width - v.panX) / v.zoom, bottom: (options.height - v.panY) / v.zoom };
  if (layer === 'all' || layer === 'pdf') {
  ctx.save(); ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY);
  for (const page of options.pdfPages || []) {
    const b = elementBounds(page);
    if (b.right < visible.left || b.left > visible.right || b.bottom < visible.top || b.top > visible.bottom) continue;
    ctx.save();
    const pw = page.width || 612, ph = page.height || 792;
    ctx.fillStyle = 'rgba(0,0,0,.09)'; ctx.fillRect(page.x + 2, page.y + 2, pw, ph);
    ctx.fillStyle = '#fff'; ctx.fillRect(page.x, page.y, pw, ph);
    ctx.strokeStyle = '#d4d4d8'; ctx.lineWidth = 1;
    ctx.strokeRect(page.x, page.y, pw, ph);
    const pdfKeyStr = 'pdf:' + page.pdfAssetId + ':' + page.pdfPageNumber;
    const full = options.images.get(pdfKeyStr);
    const preview = options.images.get('pdf-preview:' + pdfKeyStr);
    const bitmap = isOpenBitmap(full) ? full : isOpenBitmap(preview) ? preview : undefined;
    const tile = options.pdfTiles?.get(pdfKeyStr);
    const validTile = tile && isOpenBitmap(tile.bitmap) ? tile : undefined;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (bitmap) {
      const pw = page.width || 612, ph = page.height || 792;
      const ratio = Math.min(pw / bitmap.width, ph / bitmap.height);
      const width = bitmap.width * ratio, height = bitmap.height * ratio;
      const ox = page.x + (pw - width) / 2, oy = page.y + (ph - height) / 2;
      ctx.drawImage(bitmap, ox, oy, width, height);
      if (validTile) {
        ctx.drawImage(
          validTile.bitmap,
          ox + validTile.crop.rx * width,
          oy + validTile.crop.ry * height,
          validTile.crop.rw * width,
          validTile.crop.rh * height,
        );
      }
    } else if (validTile) {
      const pw = page.width || 612, ph = page.height || 792;
      const ratio = Math.min(pw / Math.max(1, validTile.fullWidth), ph / Math.max(1, validTile.fullHeight));
      const width = validTile.fullWidth * ratio, height = validTile.fullHeight * ratio;
      const ox = page.x + (pw - width) / 2, oy = page.y + (ph - height) / 2;
      ctx.drawImage(
        validTile.bitmap,
        ox + validTile.crop.rx * width,
        oy + validTile.crop.ry * height,
        validTile.crop.rw * width,
        validTile.crop.rh * height,
      );
    } else {
      ctx.fillStyle = '#64748b'; ctx.font = font(16); ctx.textAlign = 'center';
      const state = options.pdfStates?.get(page.id);
      const label = state === 'missing' ? 'PDF bu cihazda bulunamadı' : state === 'error' ? 'PDF sayfası çizilemedi' : state === 'opening' ? 'PDF açılıyor…' : 'Sayfa hazırlanıyor…';
      ctx.fillText(label, page.x + (page.width || 612) / 2, page.y + (page.height || 792) / 2);
      ctx.textAlign = 'start';
    }
    ctx.restore();
  }
  ctx.restore();
  }
  if (layer === 'all' || layer === 'content') {
  ctx.save(); ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY);
  if (options.notebookPageTexts && options.notebookTypography && options.notebookRegions && options.notebookPages) {
    options.notebookRegions.forEach((region, index) => {
      const pageMeta = options.notebookPages?.[index];
      const textData = options.notebookPageTexts?.get(region.pageNumber);
      if (!pageMeta || !textData || (!textData.richContent && !textData.content)) return;
      const side: 'single' | 'left' | 'right' =
        options.notebookPageSide ||
        (options.notebookRegions!.length === 2 ? (index === 0 ? 'left' : 'right') : 'single');
      renderNotebookPageText(
        ctx,
        region,
        {
          paper: pageMeta.paper,
          paperColor: pageMeta.paperColor,
          fontFamily: options.notebookTypography!.fontFamily,
          fontSize: options.notebookTypography!.fontSize,
          fontScale: options.notebookTypography!.fontScale,
          textColor: options.notebookTypography!.textColor,
        },
        textData.richContent,
        textData.content,
        side,
      );
    });
  }
  const stickyParents = new Map((options.stickyParents || elements).filter(el => el.type === 'sticky').map(el => [el.id, el]));
  for (const el of elements) {
    const b = elementBounds(el), margin = Math.max(24, (el.strokeWidth || 3) * 2);
    if (b.right + margin < visible.left || b.left - margin > visible.right || b.bottom + margin < visible.top || b.top - margin > visible.bottom) continue;
    if (el.id === options.editingId) continue;
    const notebookRegion = el.notebookClip ? options.notebookRegions?.find(r => r.pageNumber === el.notebookPageNumber) : undefined;
    ctx.save();
    if (notebookRegion) {
      ctx.beginPath();
      if (options.notebookSpreadCurve) {
        const steps = 28;
        const p0 = flatToSpreadPoint(notebookRegion.x, notebookRegion.y);
        ctx.moveTo(p0.x, p0.y);
        for (let s = 1; s <= steps; s++) {
          const p = flatToSpreadPoint(notebookRegion.x + (notebookRegion.width * s) / steps, notebookRegion.y);
          ctx.lineTo(p.x, p.y);
        }
        for (let s = steps; s >= 0; s--) {
          const p = flatToSpreadPoint(notebookRegion.x + (notebookRegion.width * s) / steps, notebookRegion.y + notebookRegion.height);
          ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
      } else {
        ctx.rect(notebookRegion.x, notebookRegion.y, notebookRegion.width, notebookRegion.height);
      }
      ctx.clip();
    }
    const parentSticky = el.parentId ? stickyParents.get(el.parentId) : undefined;
    if (parentSticky) { const parentLayout = textLayout(parentSticky); roundedRectPath(ctx, parentSticky.x, parentSticky.y, parentLayout.width, parentLayout.height, 9); ctx.clip(); }
    const local = localBounds(el), cx = (local.left + local.right) / 2, cy = (local.top + local.bottom) / 2;
    if (options.notebookSpreadCurve && el.type !== 'drawing') {
      const projectedCenter = flatToSpreadPoint(cx, cy);
      const sy = spreadScaleY(cx);
      const slope = spreadSlopeAt(cx, cy);
      ctx.translate(projectedCenter.x, projectedCenter.y);
      ctx.transform(1, slope, 0, sy, 0, 0);
      ctx.translate(-cx, -cy);
    }
    ctx.translate(cx, cy); ctx.rotate((el.rotation || 0) * Math.PI / 180); ctx.translate(-cx, -cy);
    ctx.strokeStyle = el.color || options.textColor; ctx.fillStyle = el.color || options.textColor;
    ctx.lineWidth = el.strokeWidth || 2.5;
    if (el.type === 'drawing') {
      const drawEl = options.notebookSpreadCurve && el.points?.length
        ? {
            ...el,
            points: el.points.map(pt => {
              const p = flatToSpreadPoint(pt.x, pt.y);
              return { ...pt, x: p.x, y: p.y };
            }),
          }
        : el;
      if (el.isHighlighter) {
        const darkPaper = options.isDarkBg ?? isDarkColor(options.notebookPages?.[0]?.paperColor || options.background, false);
        ctx.globalCompositeOperation = darkPaper ? 'source-over' : 'multiply';
        ctx.globalAlpha = darkPaper ? 0.36 : 0.32;
        drawStroke(ctx, drawEl);
      } else {
        ctx.globalAlpha = 1;
        drawStroke(ctx, drawEl);
      }
    } else if (el.type === 'shape') {
      if (el.shapeType === 'rectangle') ctx.strokeRect(el.x, el.y, local.right - local.left, local.bottom - local.top);
      else if (el.shapeType === 'circle') { ctx.beginPath(); ctx.ellipse(cx, cy, (local.right - local.left) / 2, (local.bottom - local.top) / 2, 0, 0, Math.PI * 2); ctx.stroke(); }
      else {
        const end = { x: el.endX ?? el.x + (el.width || 100), y: el.endY ?? el.y };
        ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(el.x, el.y); ctx.lineTo(end.x, end.y); ctx.stroke();
        if (el.shapeType === 'arrow') { ctx.beginPath(); arrowHead(el, end, el.strokeWidth || 3).forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fill(); }
      }
    } else if (el.type === 'text' || el.type === 'sticky') {
      const textFontFamily = el.type === 'sticky' ? 'sans-serif' : el.fontFamily || options.notebookTypography?.fontFamily || 'sans-serif';
      const l = textLayout(el, textFontFamily);
      if (el.type === 'sticky') {
        ctx.save();
        roundedRectPath(ctx, el.x + 2, el.y + 2, l.width, l.height, 9);
        ctx.fillStyle = 'rgba(20, 20, 25, .10)'; ctx.fill();
        roundedRectPath(ctx, el.x, el.y, l.width, l.height, 9);
        ctx.fillStyle = el.color || '#FEF08A'; ctx.fill();
        ctx.strokeStyle = 'rgba(20, 20, 25, .12)'; ctx.lineWidth = 1; ctx.stroke();
        roundedRectPath(ctx, el.x, el.y, l.width, l.height, 9); ctx.clip();
        if (options.paperTexture) { ctx.globalAlpha = .12; ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(options.paperTexture, el.x, el.y, l.width, l.height); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
        ctx.strokeStyle = 'rgba(255,255,255,.36)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(el.x + 12, el.y + 30); ctx.lineTo(el.x + l.width - 12, el.y + 30); ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.font = '700 9px sans-serif'; ctx.fillText('NOT', el.x + 13, el.y + 19);
        ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.beginPath(); ctx.arc(el.x + l.width - 15, el.y + 16, 3, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = el.type === 'sticky' ? stickyTextColor(el.color || '#FEF08A') : el.color || options.textColor;
      ctx.font = font(l.size, textFontFamily); ctx.textBaseline = 'top';
      l.lines.forEach((line, i) => ctx.fillText(line, el.x + l.padding, el.y + l.textTop + i * l.lineHeight));
    } else if (el.type === 'sticker') {
      ctx.font = `${Math.min(local.right - local.left, local.bottom - local.top) * 0.8}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(el.content || '🎀', cx, cy);
    } else if (el.type === 'image') {
      const image = options.images.get(el.imageData || '');
      const imageReady = !!image && (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement ? image.complete && image.naturalWidth > 0 && image.naturalHeight > 0 : isOpenBitmap(image));
      if (image && imageReady) ctx.drawImage(image, el.x, el.y, local.right - local.left, local.bottom - local.top);
      else { ctx.strokeStyle = '#ef4444'; ctx.strokeRect(el.x, el.y, local.right - local.left, local.bottom - local.top); ctx.font = font(12); ctx.fillText('Görsel bu cihazda yok', el.x + 8, el.y + 20); }
    }
    ctx.restore();
  }
  ctx.restore();
  }
}
