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
const smooth = (p: number) => p * p * p * (p * (p * 6 - 15) + 10);
export function turnPose(turn: TurnGeometry, progress: number) {
    const p = Math.max(0, Math.min(1, progress));
    const travel = smooth(p);
    const returning = turn.axis === 'vertical' && turn.direction === 'previous';
    return { progress: p, angle: Math.PI * (returning ? 1 - travel : travel), curl: Math.sin(Math.PI * p) ** 2 * .055, lift: Math.sin(Math.PI * travel) };
}
export function paperPoint(turn: TurnGeometry, progress: number, u: number, v: number): PaperPoint {
    const { angle, curl } = turnPose(turn, progress);
    const vertical = turn.axis === 'vertical', length = vertical ? turn.height : turn.width;
    const s = vertical ? v : u;
    const hinge = vertical ? 14 / 842 * length : -turn.gutter / 2;
    const distance = s * length - hinge;
    // The bound edge stays fixed. The middle of the paper bows, then settles flat.
    const free = Math.max(0, (s * length - Math.max(0, hinge)) / (length - Math.max(0, hinge)));
    const bow = Math.sin(Math.PI * free) * curl * length;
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
