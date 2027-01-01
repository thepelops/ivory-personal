import type { ThemeType } from '../../types/note';
import type { GraphNode, GraphLink } from '../../utils/graphEngine';
import { drawIvoryGlyph, type IvoryGlyphKind } from '../../personal/icons/ivoryGlyphPaths';

export interface GraphThemeConfig {
  bgCanvas: string;
  gridColor: string;
  gridType: 'dots' | 'stars' | 'crosses' | 'terminal-grid' | 'kitty-sprinkles';
  edgeColor: string;
  edgeActiveColor: string;
  pulseColor: string;
  nodeDefaultFill: string;
  nodeBorder: string;
  nodeText: string;
  nodeTextMuted: string;
  nodeGhostFill: string;
  nodeGhostBorder: string;
  haloColor: string;
  fontFamily: string;
  fontFamilySub: string;
  tagNodeColor: string;
  accentPrimary: string;
  crtScanlines?: boolean;
}

const CANVAS_UI_FONT = "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans', sans-serif";

function readCssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function withAlpha(color: string, alpha: number, fallback: string): string {
  const c = color.trim();
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    const full = hex.length === 3 ? hex.split('').map((ch) => ch + ch).join('') : hex;
    if (full.length === 6) {
      const r = parseInt(full.slice(0, 2), 16);
      const g = parseInt(full.slice(2, 4), 16);
      const b = parseInt(full.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }
    }
  }
  return fallback;
}

export function getPersonalGraphTheme(
  _personalTheme: 'monochrome' | 'matrix' = 'monochrome',
  colorMode?: 'light' | 'dark'
): GraphThemeConfig {
  const mode =
    colorMode ||
    (typeof document !== 'undefined' && document.documentElement.dataset.colorMode === 'light'
      ? 'light'
      : 'dark');
  const isLight = mode === 'light';

  const bgCanvas = readCssVar('--bg-main', 'Canvas');
  const borderSubtle = readCssVar('--border-subtle', isLight ? 'rgba(28, 26, 34, 0.11)' : 'rgba(255, 255, 255, 0.10)');
  const borderStrong = readCssVar('--border-strong', isLight ? 'rgba(28, 26, 34, 0.22)' : 'rgba(255, 255, 255, 0.18)');
  const accentPrimary = readCssVar('--accent-primary', 'Highlight');
  const accentWarm = readCssVar('--accent-warm', accentPrimary);
  const bgCard = readCssVar('--bg-card', bgCanvas);
  const bgSidebar = readCssVar('--bg-sidebar', bgCanvas);
  const textPrimary = readCssVar('--text-primary', 'CanvasText');
  const textMuted = readCssVar('--text-muted', 'GrayText');

  return {
    bgCanvas,
    gridColor: isLight ? withAlpha(textPrimary, 0.08, borderSubtle) : withAlpha(textPrimary, 0.07, borderSubtle),
    gridType: 'dots',
    edgeColor: isLight ? withAlpha(textPrimary, 0.18, borderStrong) : withAlpha(textPrimary, 0.16, borderStrong),
    edgeActiveColor: accentPrimary,
    pulseColor: accentWarm,
    nodeDefaultFill: bgCard,
    nodeBorder: isLight ? withAlpha(textPrimary, 0.30, borderStrong) : withAlpha(textPrimary, 0.28, borderStrong),
    nodeText: textPrimary,
    nodeTextMuted: textMuted,
    nodeGhostFill: bgSidebar,
    nodeGhostBorder: isLight ? withAlpha(textPrimary, 0.22, borderSubtle) : withAlpha(textPrimary, 0.20, borderSubtle),
    haloColor: withAlpha(accentPrimary, isLight ? 0.18 : 0.22, borderSubtle),
    fontFamily: CANVAS_UI_FONT,
    fontFamilySub: CANVAS_UI_FONT,
    tagNodeColor: withAlpha(accentWarm, isLight ? 0.20 : 0.22, borderSubtle),
    accentPrimary,
    crtScanlines: false,
  };
}

/**
 * Draws the atmospheric thematic canvas background pattern (dots, stars, grid, sprinkles)
 */
export function drawGraphBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  panX: number,
  panY: number,
  zoom: number,
  themeConfig: GraphThemeConfig
) {
  ctx.fillStyle = themeConfig.bgCanvas;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(panX, panY);
  ctx.scale(zoom, zoom);

  const gridSize = 48;
  const left = Math.floor((-panX / zoom) / gridSize) * gridSize - gridSize;
  const right = Math.ceil(((width - panX) / zoom) / gridSize) * gridSize + gridSize;
  const top = Math.floor((-panY / zoom) / gridSize) * gridSize - gridSize;
  const bottom = Math.ceil(((height - panY) / zoom) / gridSize) * gridSize + gridSize;

  ctx.strokeStyle = themeConfig.gridColor;
  ctx.fillStyle = themeConfig.gridColor;

  if (themeConfig.gridType === 'dots') {
    // Sharp individual dots without path triangulation
    const dotSize = Math.max(1, 1.3 / Math.max(0.5, zoom));
    for (let x = left; x <= right; x += gridSize) {
      for (let y = top; y <= bottom; y += gridSize) {
        ctx.fillRect(x - dotSize / 2, y - dotSize / 2, dotSize, dotSize);
      }
    }
  } else if (themeConfig.gridType === 'stars') {
    // Subtle architectural starfield using theme tokens
    for (let x = left; x <= right; x += gridSize) {
      for (let y = top; y <= bottom; y += gridSize) {
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const seed = hash - Math.floor(hash);
        if (seed > 0.65) {
          ctx.beginPath();
          ctx.arc(x + (seed * 20 - 10), y + (seed * 20 - 10), (seed > 0.9 ? 1.5 : 0.8) / Math.max(0.5, zoom), 0, Math.PI * 2);
          ctx.globalAlpha = seed > 0.9 ? 0.35 : 0.2;
          ctx.fillStyle = seed > 0.9 ? themeConfig.edgeActiveColor : themeConfig.gridColor;
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  } else if (themeConfig.gridType === 'crosses') {
    // Nordic architectural crosshairs
    const len = 3 / Math.max(0.6, zoom);
    ctx.lineWidth = 1 / Math.max(0.6, zoom);
    ctx.beginPath();
    for (let x = left; x <= right; x += gridSize) {
      for (let y = top; y <= bottom; y += gridSize) {
        ctx.moveTo(x - len, y);
        ctx.lineTo(x + len, y);
        ctx.moveTo(x, y - len);
        ctx.lineTo(x, y + len);
      }
    }
    ctx.stroke();
  } else if (themeConfig.gridType === 'terminal-grid') {
    // Retro CRT coordinate matrix
    ctx.lineWidth = 0.5 / Math.max(0.6, zoom);
    ctx.beginPath();
    for (let x = left; x <= right; x += gridSize) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = top; y <= bottom; y += gridSize) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
  } else if (themeConfig.gridType === 'kitty-sprinkles') {
    // Hello kitty pastel heart / sparkle dots
    ctx.fillStyle = 'rgba(255, 174, 192, 0.4)';
    for (let x = left; x <= right; x += gridSize) {
      for (let y = top; y <= bottom; y += gridSize) {
        const hash = Math.sin(x * 11.2 + y * 45.6) * 10000;
        const seed = hash - Math.floor(hash);
        if (seed > 0.7) {
          ctx.beginPath();
          ctx.arc(x, y, 1.4 / Math.max(0.5, zoom), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  ctx.restore();
}

/**
 * Draws synaptical links and traveling electrical action potentials
 */
export function drawGraphLinks(
  ctx: CanvasRenderingContext2D,
  links: GraphLink[],
  hoveredNodeId: string | null,
  selectedNodeId: string | null,
  themeConfig: GraphThemeConfig,
  zoom: number
) {
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const s = link.sourceNode;
    const t = link.targetNode;
    if (!s || !t) continue;

    const isConnected =
      s.id === hoveredNodeId ||
      t.id === hoveredNodeId ||
      s.id === selectedNodeId ||
      t.id === selectedNodeId;

    const isDimmed =
      (hoveredNodeId || selectedNodeId) && !isConnected;

    ctx.save();

    // 1. Line path
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(t.x, t.y);

    if (isConnected) {
      ctx.strokeStyle = themeConfig.edgeActiveColor;
      ctx.lineWidth = 1.6 / Math.max(0.5, zoom);
      ctx.shadowColor = themeConfig.edgeActiveColor;
      ctx.shadowBlur = 3;
    } else if (isDimmed) {
      ctx.strokeStyle = themeConfig.edgeColor;
      ctx.globalAlpha = 0.08;
      ctx.lineWidth = 0.6 / Math.max(0.5, zoom);
    } else {
      ctx.strokeStyle = themeConfig.edgeColor;
      ctx.lineWidth = link.type === 'tag' ? 0.75 / Math.max(0.5, zoom) : 1.0 / Math.max(0.5, zoom);
      ctx.globalAlpha = link.type === 'tag' ? 0.65 : 0.9;
    }

    if (link.type === 'tag') {
      ctx.setLineDash([3, 3]);
    }

    ctx.stroke();
    ctx.restore();

    // 2. Traveling Synaptic Action Potentials (Pulses)
    if (!isDimmed) {
      const dx = t.x - s.x;
      const dy = t.y - s.y;

      for (let p = 0; p < link.pulses.length; p++) {
        const pulse = link.pulses[p];
        const px = s.x + dx * pulse.progress;
        const py = s.y + dy * pulse.progress;

        ctx.save();
        ctx.beginPath();
        const pSize = Math.max(0.8, (isConnected ? pulse.size * 1.3 : pulse.size) / Math.max(0.6, zoom));
        ctx.arc(px, py, pSize, 0, Math.PI * 2);
        ctx.fillStyle = isConnected ? themeConfig.edgeActiveColor : themeConfig.pulseColor;
        ctx.shadowColor = themeConfig.pulseColor;
        ctx.shadowBlur = isConnected ? 3 : 0;
        ctx.fill();
        ctx.restore();
      }
    }
  }
}

export type LabelCollisionRect = { left: number; top: number; right: number; bottom: number };

function labelRectIntersects(a: LabelCollisionRect, b: LabelCollisionRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Draws mind network nodes with unified rounded editorial badges and IvoryGlyph icons.
 * At low zoom, simplifies non-priority nodes into crisp dots for performance & clarity.
 */
export function drawGraphNode(
  ctx: CanvasRenderingContext2D,
  node: GraphNode,
  isHovered: boolean,
  isSelected: boolean,
  isDimmed: boolean,
  _themeType: ThemeType,
  themeConfig: GraphThemeConfig,
  zoom: number,
  colorMode: 'folder' | 'tag' | 'cluster' | 'theme',
  placedLabels?: LabelCollisionRect[]
) {
  const r = node.radius;
  const isFocalCenter = node.hopDistance === 0;
  const isPriority = isSelected || isHovered || isFocalCenter;
  const useSimplifiedDot = zoom < 0.62 && !isPriority;

  ctx.save();
  ctx.translate(node.x, node.y);

  if (isDimmed) {
    ctx.globalAlpha = 0.14;
  }

  // Resolve semantic tint color for node accents
  let tintColor = themeConfig.accentPrimary;
  if (colorMode === 'cluster') {
    const clusterPalette = [
      readCssVar('--accent-primary', themeConfig.accentPrimary),
      readCssVar('--accent-warm', themeConfig.pulseColor),
      readCssVar('--good', themeConfig.accentPrimary),
      readCssVar('--bad', themeConfig.pulseColor),
      readCssVar('--text-secondary', themeConfig.nodeTextMuted),
    ];
    tintColor = clusterPalette[node.clusterId % clusterPalette.length];
  } else if (colorMode !== 'theme' && node.color) {
    tintColor = node.color;
  }

  const badgeHalf = node.isTag
    ? Math.max(9.5, r * 0.96)
    : node.isGhost
      ? Math.max(10.5, r * 1.08)
      : Math.max(12, Math.min(20, r * 1.24));
  const badgeSize = badgeHalf * 2;
  const badgeRadius = Math.round(badgeHalf * 0.56);
  const dotRadius = node.isTag ? Math.max(4, r * 0.62) : Math.max(5.5, r * 0.72);
  const visualHalf = useSimplifiedDot ? dotRadius : badgeHalf;

  // 1. Subtle outer aura when selected or hovered
  if (isSelected || isHovered) {
    const auraPad = isSelected ? 5.5 : 3.5;
    roundedRectPath(
      ctx,
      -(badgeHalf + auraPad),
      -(badgeHalf + auraPad),
      badgeSize + auraPad * 2,
      badgeSize + auraPad * 2,
      badgeRadius + auraPad * 0.7,
    );
    ctx.fillStyle = themeConfig.haloColor;
    ctx.fill();
  }

  // 1b. Focal center beacon frame for Yerel Ağ (hopDistance === 0)
  if (isFocalCenter) {
    ctx.save();
    const focalPad = 7;
    roundedRectPath(
      ctx,
      -(badgeHalf + focalPad),
      -(badgeHalf + focalPad),
      badgeSize + focalPad * 2,
      badgeSize + focalPad * 2,
      badgeRadius + focalPad * 0.7,
    );
    ctx.strokeStyle = themeConfig.edgeActiveColor;
    ctx.lineWidth = 1.45;
    ctx.setLineDash([3, 2]);
    ctx.stroke();

    const innerPad = 3.5;
    roundedRectPath(
      ctx,
      -(badgeHalf + innerPad),
      -(badgeHalf + innerPad),
      badgeSize + innerPad * 2,
      badgeSize + innerPad * 2,
      badgeRadius + innerPad * 0.7,
    );
    ctx.fillStyle = themeConfig.haloColor;
    ctx.fill();
    ctx.restore();
  }

  // 2. Crisp Rounded Badge Geometry + IvoryGlyph
  if (useSimplifiedDot) {
    ctx.beginPath();
    ctx.arc(0, 0, dotRadius, 0, Math.PI * 2);
    if (node.isGhost) {
      ctx.fillStyle = themeConfig.nodeGhostFill;
      ctx.fill();
      ctx.strokeStyle = themeConfig.nodeGhostBorder;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2, 2]);
      ctx.stroke();
    } else if (node.isTag) {
      ctx.fillStyle = themeConfig.tagNodeColor;
      ctx.fill();
      ctx.strokeStyle = themeConfig.nodeBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      ctx.fillStyle = colorMode === 'theme' ? themeConfig.accentPrimary : tintColor;
      ctx.fill();
      ctx.strokeStyle = themeConfig.bgCanvas;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else if (node.isGhost) {
    roundedRectPath(ctx, -badgeHalf, -badgeHalf, badgeSize, badgeSize, badgeRadius);
    ctx.fillStyle = themeConfig.nodeGhostFill;
    ctx.fill();
    ctx.strokeStyle = isPriority ? themeConfig.edgeActiveColor : themeConfig.nodeGhostBorder;
    ctx.lineWidth = isPriority ? 1.5 : 1.15;
    ctx.setLineDash([3, 2]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Minimal plus mark for unwritten ideas
    const arm = Math.max(3.5, badgeHalf * 0.34);
    ctx.beginPath();
    ctx.moveTo(-arm, 0);
    ctx.lineTo(arm, 0);
    ctx.moveTo(0, -arm);
    ctx.lineTo(0, arm);
    ctx.strokeStyle = isPriority ? themeConfig.edgeActiveColor : themeConfig.nodeTextMuted;
    ctx.lineWidth = 1.45;
    ctx.lineCap = 'round';
    ctx.stroke();
  } else if (node.isTag) {
    roundedRectPath(ctx, -badgeHalf, -badgeHalf, badgeSize, badgeSize, badgeRadius);
    ctx.fillStyle = themeConfig.tagNodeColor;
    ctx.fill();
    ctx.strokeStyle = isPriority ? themeConfig.edgeActiveColor : themeConfig.nodeBorder;
    ctx.lineWidth = isPriority ? 1.55 : 1.1;
    ctx.stroke();

    drawIvoryGlyph(
      ctx,
      'tag',
      0,
      0,
      Math.round(badgeSize * 0.62),
      themeConfig.nodeText,
      themeConfig.pulseColor,
    );
  } else {
    const entityKind = node.entityKind || 'note';
    const glyphKind: IvoryGlyphKind =
      entityKind === 'notebook' || entityKind === 'canvas' || entityKind === 'pdf'
        ? entityKind
        : 'note';

    roundedRectPath(ctx, -badgeHalf, -badgeHalf, badgeSize, badgeSize, badgeRadius);
    ctx.fillStyle = themeConfig.nodeDefaultFill;
    ctx.fill();

    ctx.strokeStyle = isPriority
      ? themeConfig.edgeActiveColor
      : colorMode === 'theme'
        ? themeConfig.nodeBorder
        : tintColor;
    ctx.lineWidth = isPriority ? 1.75 : 1.25;
    ctx.stroke();

    drawIvoryGlyph(
      ctx,
      glyphKind,
      0,
      0,
      Math.round(badgeSize * 0.64),
      themeConfig.nodeText,
      isPriority || colorMode === 'theme' ? themeConfig.accentPrimary : tintColor,
    );
  }

  // 3. Compact, High-Contrast Typography Label
  const isMajorHub = node.degree >= 4;
  const showLabel = isFocalCenter || isSelected || isHovered || isMajorHub || zoom >= 0.72;

  if (showLabel && !isDimmed) {
    const fontSize = isPriority ? 12 : isMajorHub ? 11 : 10.5;
    ctx.font = `${isPriority ? '600' : '500'} ${fontSize}px ${themeConfig.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const textY = visualHalf + 5;
    const label = node.title.length > 24 ? node.title.slice(0, 22) + '…' : node.title;
    const labelW = ctx.measureText(label).width + 8;
    const labelH = fontSize + (isPriority ? 14 : 4);
    const worldRect: LabelCollisionRect = {
      left: node.x - labelW / 2,
      top: node.y + textY - 2,
      right: node.x + labelW / 2,
      bottom: node.y + textY + labelH,
    };

    if (placedLabels && !isPriority && placedLabels.some((r2) => labelRectIntersects(worldRect, r2))) {
      ctx.restore();
      return;
    }
    if (placedLabels) {
      placedLabels.push(worldRect);
    }

    // Background text stroke (halo outline) for razor-sharp legibility
    const bgStrokeColor = themeConfig.bgCanvas;

    ctx.strokeStyle = bgStrokeColor;
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    ctx.strokeText(label, 0, textY);

    ctx.fillStyle = isSelected || isHovered || isFocalCenter
      ? themeConfig.edgeActiveColor
      : node.isGhost
      ? themeConfig.nodeTextMuted
      : themeConfig.nodeText;
    ctx.fillText(label, 0, textY);

    // Degree or Focal badge on hover/select/focal
    if (isHovered || isSelected || isFocalCenter) {
      ctx.font = `600 9.5px ${themeConfig.fontFamilySub}`;
      const subLabel = isFocalCenter
        ? 'Merkez Düşünce'
        : node.isGhost
        ? 'Yazılmadı'
        : `${node.degree} bağ`;
      ctx.strokeStyle = bgStrokeColor;
      ctx.lineWidth = 3;
      ctx.strokeText(subLabel, 0, textY + fontSize + 2);

      ctx.fillStyle = isFocalCenter ? themeConfig.edgeActiveColor : themeConfig.nodeTextMuted;
      ctx.fillText(subLabel, 0, textY + fontSize + 2);
    }
  }

  ctx.restore();
}
