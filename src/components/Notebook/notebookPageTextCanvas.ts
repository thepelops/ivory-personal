import type { Note } from '../../types/note';
import type { PageRegion } from './notebookModel';
import {
  notebookHtmlToPlainText,
  parseNotebookBlocks,
  resolveHighlightColor,
  type PageBlock,
  type TextRun,
} from './notebookRichText';
import {
  computeNotebookPageMetrics,
  resolveNotebookInkColor,
} from './notebookTypography';

export interface NotebookCanvasTextAppearance {
  paper: NonNullable<Note['notebookPaper']>;
  paperColor: string;
  fontFamily: string;
  fontSize: number;
  fontScale?: number;
  textColor?: string | null;
}

interface VisualLine {
  runs: TextRun[];
  blockKind: PageBlock['kind'];
  checked?: boolean;
  isFirstLineOfBlock: boolean;
}

function buildFontString(run: TextRun, fontSize: number, fontFamily: string): string {
  const style = run.italic ? 'italic' : 'normal';
  const weight = run.bold ? '700' : '400';
  return `${style} ${weight} ${fontSize}px ${fontFamily}`;
}

function wrapBlockRuns(
  ctx: CanvasRenderingContext2D,
  block: PageBlock,
  availWidth: number,
  fontSize: number,
  fontFamily: string,
): VisualLine[] {
  const lines: VisualLine[] = [];
  let currentRuns: TextRun[] = [];
  let currentWidth = 0;

  const pushLine = () => {
    lines.push({
      runs: currentRuns,
      blockKind: block.kind,
      checked: block.checked,
      isFirstLineOfBlock: lines.length === 0,
    });
    currentRuns = [];
    currentWidth = 0;
  };

  const appendSegment = (style: TextRun, text: string, width: number) => {
    const prev = currentRuns[currentRuns.length - 1];
    if (
      prev &&
      !!prev.bold === !!style.bold &&
      !!prev.italic === !!style.italic &&
      !!prev.underline === !!style.underline &&
      !!prev.strike === !!style.strike &&
      prev.color === style.color &&
      prev.highlight === style.highlight
    ) {
      prev.text += text;
    } else {
      currentRuns.push({ ...style, text });
    }
    currentWidth += width;
  };

  for (const run of block.runs) {
    if (!run.text) continue;
    ctx.font = buildFontString(run, fontSize, fontFamily);
    // Split into word + whitespace tokens while preserving spaces cleanly
    const tokens = run.text.match(/\S+|\s+/g) || [run.text];

    for (const token of tokens) {
      const tokenWidth = ctx.measureText(token).width;
      if (currentWidth + tokenWidth <= availWidth) {
        appendSegment(run, token, tokenWidth);
        continue;
      }

      const isWhitespace = /^\s+$/.test(token);
      if (isWhitespace) {
        if (currentRuns.length > 0) {
          pushLine();
        }
        continue;
      }

      if (currentRuns.length > 0 && tokenWidth <= availWidth) {
        pushLine();
        appendSegment(run, token, tokenWidth);
        continue;
      }

      // Single token wider than available line width: break by character
      for (const char of Array.from(token)) {
        const charWidth = ctx.measureText(char).width;
        if (currentWidth + charWidth > availWidth && currentRuns.length > 0) {
          pushLine();
        }
        appendSegment(run, char, charWidth);
      }
    }
  }

  pushLine();
  return lines;
}

export function renderNotebookPageText(
  ctx: CanvasRenderingContext2D,
  region: PageRegion,
  appearance: NotebookCanvasTextAppearance,
  richContent?: string,
  fallbackPlainText?: string,
  side: 'single' | 'left' | 'right' = 'single',
): void {
  const blocks = parseNotebookBlocks(
    richContent,
    fallbackPlainText || (richContent ? notebookHtmlToPlainText(richContent) : ''),
  );
  if (!blocks.length) return;

  const metrics = computeNotebookPageMetrics(
    appearance.paper,
    appearance.fontSize,
    appearance.fontFamily,
    appearance.fontScale,
    side,
  );
  const inkColor = resolveNotebookInkColor(appearance.paperColor, appearance.textColor);

  ctx.save();
  ctx.beginPath();
  ctx.rect(region.x, region.y, region.width, region.height);
  ctx.clip();

  const visualLines: VisualLine[] = [];
  for (const block of blocks) {
    const availWidth = Math.max(40, metrics.width - (block.kind !== 'paragraph' ? metrics.indent : 0));
    const wrapped = wrapBlockRuns(ctx, block, availWidth, metrics.effectiveFontSize, appearance.fontFamily);
    for (const line of wrapped) {
      visualLines.push(line);
      if (visualLines.length >= metrics.maxRows) break;
    }
    if (visualLines.length >= metrics.maxRows) break;
  }

  for (let row = 0; row < visualLines.length; row++) {
    const line = visualLines[row];
    const baselineY = region.y + metrics.top + row * metrics.lineHeight + metrics.baselineInBox;
    const isList = line.blockKind !== 'paragraph';
    const textStartX = region.x + metrics.left + (isList ? metrics.indent : 0);

    if (line.isFirstLineOfBlock && isList) {
      const markerCenterY = baselineY - metrics.effectiveFontSize * 0.34;
      if (line.blockKind === 'bullet') {
        ctx.fillStyle = inkColor;
        ctx.beginPath();
        ctx.arc(region.x + metrics.left + metrics.indent * 0.45, markerCenterY, Math.max(2.2, metrics.effectiveFontSize * 0.14), 0, Math.PI * 2);
        ctx.fill();
      } else if (line.blockKind === 'todo') {
        const boxSize = Math.min(14, Math.max(11, Math.round(metrics.effectiveFontSize * 0.82)));
        const boxX = region.x + metrics.left + 4;
        const boxY = markerCenterY - boxSize / 2;
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = inkColor;
        if (line.checked) {
          ctx.fillStyle = inkColor;
          ctx.fillRect(boxX, boxY, boxSize, boxSize);
          ctx.strokeStyle = appearance.paperColor;
          ctx.lineWidth = 1.8;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(boxX + boxSize * 0.22, boxY + boxSize * 0.52);
          ctx.lineTo(boxX + boxSize * 0.44, boxY + boxSize * 0.74);
          ctx.lineTo(boxX + boxSize * 0.78, boxY + boxSize * 0.28);
          ctx.stroke();
        } else {
          ctx.strokeRect(boxX, boxY, boxSize, boxSize);
        }
      }
    }

    let cursorX = textStartX;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';

    for (const run of line.runs) {
      if (!run.text) continue;
      ctx.font = buildFontString(run, metrics.effectiveFontSize, appearance.fontFamily);
      const width = ctx.measureText(run.text).width;

      if (run.highlight) {
        ctx.fillStyle = resolveHighlightColor(run.highlight) || 'rgba(250, 204, 21, 0.36)';
        ctx.fillRect(
          cursorX,
          baselineY - metrics.effectiveFontSize * 0.88,
          width,
          metrics.effectiveFontSize * 1.12,
        );
      }

      const runColor = run.color || inkColor;
      ctx.fillStyle = runColor;
      if (line.blockKind === 'todo' && line.checked) {
        ctx.globalAlpha = 0.62;
      }
      ctx.fillText(run.text, cursorX, baselineY);
      ctx.globalAlpha = 1;

      if (run.underline) {
        ctx.strokeStyle = runColor;
        ctx.lineWidth = Math.max(1, metrics.effectiveFontSize * 0.06);
        ctx.beginPath();
        ctx.moveTo(cursorX, baselineY + 2.5);
        ctx.lineTo(cursorX + width, baselineY + 2.5);
        ctx.stroke();
      }
      if (run.strike) {
        ctx.strokeStyle = runColor;
        ctx.lineWidth = Math.max(1, metrics.effectiveFontSize * 0.065);
        const strikeY = baselineY - metrics.effectiveFontSize * 0.30;
        ctx.beginPath();
        ctx.moveTo(cursorX, strikeY);
        ctx.lineTo(cursorX + width, strikeY);
        ctx.stroke();
      }

      cursorX += width;
    }
  }

  ctx.restore();
}
