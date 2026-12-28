import { isDarkColor } from './notebookPaperRenderer';
import { PAPER_SEGMENTS, paperFacing, paperPoint, projectPaper, turnPose, verticalStripRanges, type PaperPoint, type TurnGeometry } from './pageTurnGeometry';
import { PAGE_HEIGHT } from './notebookModel';
import type { PageTurnTexture } from './pageTurnTexture';
export interface PaperScene extends TurnGeometry {
    front: PageTurnTexture;
    back: PageTurnTexture;
    stationary?: PageTurnTexture;
    paperColor?: string;
}
type UV = {
    x: number;
    y: number;
};
export function sceneBounds(turn: TurnGeometry) {
    if (turn.axis === 'vertical') {
        // Reserve room above y=0 so strips folding around the Wire-O loops (VIEW_TOP = -27) are never clipped.
        const topPad = Math.max(32, turn.height * (34 / PAGE_HEIGHT));
        return { x: -turn.width * .12, y: -topPad, width: turn.width * 1.24, height: turn.height * 1.08 + topPad };
    }
    return { x: turn.direction === 'next' ? -turn.width - turn.gutter : 0, y: -turn.height * .08, width: turn.width * 2 + turn.gutter, height: turn.height * 1.16 };
}
/** Affine mapping per triangle keeps ink attached to the projected paper. */
function triangle(ctx: CanvasRenderingContext2D, image: HTMLImageElement, points: PaperPoint[], uv: UV[]) {
    const [a, b, c] = points, [s, t, r] = uv;
    const sx = t.x - s.x, sy = t.y - s.y, tx = r.x - s.x, ty = r.y - s.y, det = sx * ty - tx * sy;
    if (Math.abs(det) < .00001)
        return;
    const ax = b.x - a.x, ay = b.y - a.y, bx = c.x - a.x, by = c.y - a.y;
    const m0 = (ax * ty - bx * sy) / det, m1 = (ay * ty - by * sy) / det, m2 = (bx * sx - ax * tx) / det, m3 = (by * sx - ay * tx) / det;
    ctx.save();
    ctx.beginPath();
    // Offset every clip edge by the same distance, even for very thin triangles.
    const weights = [Math.hypot(b.x - c.x, b.y - c.y), Math.hypot(a.x - c.x, a.y - c.y), Math.hypot(a.x - b.x, a.y - b.y)];
    const perimeter = weights.reduce((sum, value) => sum + value, 0);
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    if (area < .001) { ctx.restore(); return; }
    const center = { x: points.reduce((sum, p, i) => sum + p.x * weights[i], 0) / perimeter, y: points.reduce((sum, p, i) => sum + p.y * weights[i], 0) / perimeter };
    const expansion = 1 + .6 * perimeter / area;
    for (const [i, p] of points.entries()) {
        const x = center.x + (p.x - center.x) * expansion, y = center.y + (p.y - center.y) * expansion;
        if (i === 0)
            ctx.moveTo(x, y);
        else
            ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.clip();
    ctx.transform(m0, m1, m2, m3, a.x - m0 * s.x - m2 * s.y, a.y - m1 * s.x - m3 * s.y);
    ctx.drawImage(image, 0, 0);
    ctx.restore();
}
export function paintPaper(ctx: CanvasRenderingContext2D, turn: PaperScene, progress: number, density: number) {
    const bounds = sceneBounds(turn), { lift } = turnPose(turn, progress);
    ctx.setTransform(density, 0, 0, density, -bounds.x * density, -bounds.y * density);
    ctx.clearRect(bounds.x, bounds.y, bounds.width, bounds.height);
    if (turn.stationary)
        ctx.drawImage(turn.stationary.image, 0, 0, turn.width, turn.height);
    // Exact endpoint blits avoid sampling changes during the live-canvas handoff.
    if (progress === 0 || progress === 1) {
        const front = turn.axis === 'vertical' ? (turn.direction === 'next' ? progress === 0 : progress === 1) : progress === 0;
        if (turn.axis === 'vertical' && !front)
            return;
        const x = front ? 0 : turn.direction === 'next' ? -turn.width - turn.gutter : turn.width + turn.gutter;
        ctx.drawImage((front ? turn.front : turn.back).image, x, 0, turn.width, turn.height);
        return;
    }
    const darkPaper = isDarkColor(turn.paperColor);
    const shadowRgb = darkPaper ? '0, 0, 0' : '36, 24, 14';
    const vertical = turn.axis === 'vertical';
    ctx.save();
    if (vertical) {
        const tipY = Math.max(
            turn.height * 0.08,
            Math.min(turn.height, Math.max(...[0.25, 0.5, 0.75, 1].map(v => projectPaper(turn, paperPoint(turn, progress, 0.5, v)).y))),
        );
        const reachY = Math.min(turn.height, tipY + turn.height * 0.16 * lift);
        const shadow = ctx.createLinearGradient(0, 0, 0, Math.max(24, reachY));
        shadow.addColorStop(0, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.34 : 0.22)).toFixed(4)})`);
        shadow.addColorStop(0.55, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.18 : 0.11)).toFixed(4)})`);
        shadow.addColorStop(0.84, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.05 : 0.035)).toFixed(4)})`);
        shadow.addColorStop(1, `rgba(${shadowRgb}, 0)`);
        ctx.fillStyle = shadow;
    } else {
        const samples = [0, 0.25, 0.5, 0.75, 1].map(u => projectPaper(turn, paperPoint(turn, progress, u, 0.5)).x);
        const isNext = turn.direction === 'next';
        const edgeX = isNext
            ? Math.min(turn.width, Math.max(0, Math.max(...samples)))
            : Math.min(turn.width, Math.max(0, Math.min(...samples)));
        const tail = turn.width * 0.16 * lift;
        const startX = isNext ? 0 : turn.width;
        const endX = isNext
            ? Math.max(turn.width * 0.14, Math.min(turn.width, edgeX + tail))
            : Math.min(turn.width * 0.86, Math.max(0, edgeX - tail));
        const shadow = ctx.createLinearGradient(startX, 0, endX, 0);
        shadow.addColorStop(0, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.36 : 0.24)).toFixed(4)})`);
        shadow.addColorStop(0.45, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.18 : 0.12)).toFixed(4)})`);
        shadow.addColorStop(0.82, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.05 : 0.035)).toFixed(4)})`);
        shadow.addColorStop(1, `rgba(${shadowRgb}, 0)`);
        ctx.fillStyle = shadow;
    }
    if (vertical && turn.stationary) {
        // Keep punched Wire-O slots transparent so the rear wire remains unobstructed.
        ctx.globalCompositeOperation = 'source-atop';
    }
    ctx.fillRect(0, 0, turn.width, turn.height);
    ctx.restore();
    const ranges: Array<[number, number]> = vertical
        ? verticalStripRanges(PAPER_SEGMENTS)
        : Array.from({ length: PAPER_SEGMENTS }, (_, i) => [i / PAPER_SEGMENTS, (i + 1) / PAPER_SEGMENTS]);
    const strips = ranges.map(([a, b]) => {
        const isVertical = turn.axis === 'vertical';
        const source: UV[] = isVertical ? [{ x: 0, y: a }, { x: 1, y: a }, { x: 1, y: b }, { x: 0, y: b }] : [{ x: a, y: 0 }, { x: b, y: 0 }, { x: b, y: 1 }, { x: a, y: 1 }];
        const points = source.map(p => projectPaper(turn, paperPoint(turn, progress, p.x, p.y)));
        return { points, source, front: paperFacing(turn, progress, (a + b) / 2) >= 0, depth: points.reduce((sum, p) => sum + p.z, 0) / 4 };
    }).sort((a, b) => a.depth - b.depth);
    for (const strip of strips) {
        const texture = strip.front ? turn.front : turn.back;
        const uv = strip.source.map(p => ({ x: (turn.axis === 'horizontal' && (strip.front ? turn.direction === 'previous' : turn.direction === 'next') ? 1 - p.x : p.x) * texture.width, y: p.y * texture.height }));
        triangle(ctx, texture.image, [strip.points[0], strip.points[1], strip.points[2]], [uv[0], uv[1], uv[2]]);
        triangle(ctx, texture.image, [strip.points[0], strip.points[2], strip.points[3]], [uv[0], uv[2], uv[3]]);
    }
    // Shade the silhouette once. Separate fills leave antialias bands at shared edges.
    const outline: PaperPoint[] = [];
    for (const side of [0, 1]) for (let i = 0; i <= PAPER_SEGMENTS; i++) {
        const s = (side ? PAPER_SEGMENTS - i : i) / PAPER_SEGMENTS;
        outline.push(projectPaper(turn, paperPoint(turn, progress, turn.axis === 'vertical' ? side : s, turn.axis === 'vertical' ? s : side)));
    }
    const hingePt = projectPaper(turn, paperPoint(turn, progress, vertical ? 0.5 : 0, vertical ? 0 : 0.5));
    const leadPt = projectPaper(turn, paperPoint(turn, progress, vertical ? 0.5 : 1, vertical ? 1 : 0.5));
    const span = Math.hypot(leadPt.x - hingePt.x, leadPt.y - hingePt.y);
    ctx.save(); ctx.beginPath();
    outline.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.closePath();
    if (span < 4) {
        ctx.fillStyle = `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.14 : 0.085)).toFixed(4)})`;
    } else {
        const sheen = ctx.createLinearGradient(hingePt.x, hingePt.y, leadPt.x, leadPt.y);
        const sheenRgb = darkPaper ? '255, 255, 255' : '255, 252, 244';
        sheen.addColorStop(0, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.24 : 0.14)).toFixed(4)})`);
        sheen.addColorStop(0.18, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.08 : 0.04)).toFixed(4)})`);
        sheen.addColorStop(0.48, `rgba(${sheenRgb}, ${(lift * (darkPaper ? 0.055 : 0.15)).toFixed(4)})`);
        sheen.addColorStop(0.76, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.04 : 0.02)).toFixed(4)})`);
        sheen.addColorStop(1, `rgba(${shadowRgb}, ${(lift * (darkPaper ? 0.14 : 0.085)).toFixed(4)})`);
        ctx.fillStyle = sheen;
    }
    ctx.fill(); ctx.restore();
}
