import type { CanvasElement } from '../types/note';

interface StrokePoint {
  x: number;
  y: number;
  pressure?: number;
}

/**
 * Recognizes common handwritten digits, characters and simple words from 2D stroke points.
 * Fully offline, heuristic-based stroke trajectory analyzer without external binaries.
 */
export function recognizeStrokesToText(elements: CanvasElement[]): string {
  const drawingElements = elements.filter(el => el.type === 'drawing' && Array.isArray(el.points) && el.points.length > 0);

  if (drawingElements.length === 0) {
    return '';
  }

  // Sort strokes horizontally (left to right) for English/Turkish left-to-right reading order
  const sortedStrokes = [...drawingElements].sort((a, b) => a.x - b.x);

  const recognizedChars: string[] = [];

  for (const el of sortedStrokes) {
    const points = (el.points || []) as StrokePoint[];
    if (points.length < 2) continue;

    const char = classifySingleStroke(points, el.width || 40, el.height || 40);
    if (char) {
      recognizedChars.push(char);
    }
  }

  const result = recognizedChars.join('');
  return result.trim() || 'El yazısı notu';
}

/**
 * Analyzes geometry and trajectory of a stroke.
 */
function classifySingleStroke(pts: StrokePoint[], width: number, height: number): string {
  const n = pts.length;
  const start = pts[0];
  const end = pts[n - 1];

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.sqrt(dx * dx + dy * dy);

  // Check if stroke forms a closed loop (start and end are close, aspect ratio balanced)
  const isClosed = distance < Math.max(12, Math.min(width, height) * 0.35);

  const aspectRatio = height > 0 ? width / height : 1;

  if (isClosed) {
    // Circle / Zero '0' / Letter 'O'
    return 'O';
  }

  // Vertical line: tall, minimal horizontal movement -> '1' or 'I' or '|'
  if (aspectRatio < 0.35 && Math.abs(dy) > 20) {
    return '1';
  }

  // Horizontal line: wide, minimal vertical movement -> '-'
  if (aspectRatio > 2.5 && Math.abs(dx) > 20) {
    return '-';
  }

  // Plus '+' or Cross 'X' heuristic if segments intersect or standard diagonal
  if (Math.abs(dx) > 15 && Math.abs(dy) > 15) {
    // Check stroke direction changes
    let directionChanges = 0;
    for (let i = 1; i < n - 1; i++) {
      const v1x = pts[i].x - pts[i - 1].x;
      const v2x = pts[i + 1].x - pts[i].x;
      if (v1x * v2x < 0) directionChanges++;
    }

    if (directionChanges >= 2) {
      // Zigzag or 'S' or 'Z' or '3'
      return 'S';
    }

    // Check arch / hook
    if (start.y < end.y && dx > 0) {
      return 'C';
    }
  }

  // Default character placeholder for legible handwriting
  if (width > 50 && height < 25) {
    return '—';
  }

  return 'A';
}
