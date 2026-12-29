/** One continuous paper surface, shared by playback, painting and inspection. */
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
export const PAPER_SEGMENTS = 32;
/** Splits vertical turn strips right at the Wire-O hinge (y=14) and below the punch slots (y=22). */
export function verticalStripRanges(segments = PAPER_SEGMENTS): Array<[number, number]> {
    const hinge = 14 / 842;
    const holeBottom = 22 / 842;
    const stops: number[] = [0, hinge, holeBottom];
    const remaining = Math.max(1, segments - 2);
    for (let i = 1; i <= remaining; i++) {
        stops.push(holeBottom + (1 - holeBottom) * (i / remaining));
    }
    return stops.slice(0, -1).map((a, i) => [a, stops[i + 1]]);
}
const easeInOutCubic = (p: number) =>
    p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
export function turnPose(turn: TurnGeometry, progress: number) {
    const p = Math.max(0, Math.min(1, progress));
    const travel = easeInOutCubic(p);
    const vertical = turn.axis === 'vertical';
    const returning = vertical && turn.direction === 'previous';
    const curlPeak = vertical ? 0.068 : 0.055;
    // Asymmetric bell synced to travel so curl builds smoothly as the sheet threads through the Wire-O loops.
    const curl = Math.sin(Math.PI * travel) ** 2 * curlPeak;
    return { progress: p, angle: Math.PI * (returning ? 1 - travel : travel), curl, lift: Math.sin(Math.PI * travel) };
}
export function paperPoint(turn: TurnGeometry, progress: number, u: number, v: number): PaperPoint {
    const { angle, curl } = turnPose(turn, progress);
    const vertical = turn.axis === 'vertical', length = vertical ? turn.height : turn.width;
    const s = vertical ? v : u;
    const hinge = vertical ? 14 / 842 * length : -turn.gutter / 2;
    const distance = s * length - hinge;
    // The bound edge stays fixed. The middle of the paper bows, then settles flat.
    const free = Math.max(0, (s * length - Math.max(0, hinge)) / (length - Math.max(0, hinge)));
    const bowProfile = vertical ? Math.sin(Math.PI * Math.pow(free, 0.88)) : Math.sin(Math.PI * free);
    const bow = bowProfile * curl * length;
    const along = hinge + distance * Math.cos(angle) - bow * Math.sin(angle);
    const z = distance * Math.sin(angle) + bow * Math.cos(angle);
    if (vertical)
        return { x: u * turn.width, y: along, z };
    return { x: turn.direction === 'next' ? along : turn.width - along, y: v * turn.height, z };
}
export function projectPaper(turn: TurnGeometry, point: PaperPoint): PaperPoint {
    const distance = Math.max(turn.width, turn.height) * 8;
    const scale = distance / (distance - point.z);
    const originX = turn.axis === 'vertical' ? turn.width / 2 : turn.direction === 'next' ? -turn.gutter / 2 : turn.width + turn.gutter / 2;
    const originY = turn.axis === 'vertical' ? turn.height * 14 / 842 : turn.height / 2;
    return { x: originX + (point.x - originX) * scale, y: originY + (point.y - originY) * scale, z: point.z };
}
export function paperFacing(turn: TurnGeometry, progress: number, s: number) {
    const a = paperPoint(turn, progress, turn.axis === 'vertical' ? .5 : s, turn.axis === 'vertical' ? s : .5);
    const b = paperPoint(turn, progress, turn.axis === 'vertical' ? .5 : s + .0001, turn.axis === 'vertical' ? s + .0001 : .5);
    return turn.axis === 'vertical' ? b.y - a.y : (b.x - a.x) * (turn.direction === 'next' ? 1 : -1);
}
