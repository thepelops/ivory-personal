import { STUDIO_THEMES, getStudioThemeVariant } from '../../utils/themeCatalog';
import type { ThemeType, ThemeMode } from '../../types/note';
import type { GraphNode, GraphLink } from '../../utils/graphEngine';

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

const CANVAS_UI_FONT = "'Inter', system-ui, -apple-system, sans-serif";

export function getPersonalGraphTheme(
  _personalTheme: 'monochrome' | 'matrix' = 'monochrome',
  colorMode?: 'light' | 'dark'
): GraphThemeConfig {
  const mode =
    colorMode ||
    (typeof document !== 'undefined' && document.documentElement.dataset.colorMode === 'light'
      ? 'light'
      : 'dark');
  if (mode === 'light') {
    return {
      bgCanvas: '#f5f2ec',
      gridColor: 'rgba(28, 26, 34, 0.11)',
      gridType: 'dots',
      edgeColor: 'rgba(28, 26, 34, 0.14)',
      edgeActiveColor: '#5e4b9c',
      pulseColor: '#8c6230',
      nodeDefaultFill: '#faf8f4',
      nodeBorder: 'rgba(28, 26, 34, 0.28)',
      nodeText: '#1c1a22',
      nodeTextMuted: '#6c6678',
      nodeGhostFill: '#eeebe3',
      nodeGhostBorder: 'rgba(28, 26, 34, 0.20)',
      haloColor: 'rgba(94, 75, 156, 0.16)',
      fontFamily: CANVAS_UI_FONT,
      fontFamilySub: CANVAS_UI_FONT,
      tagNodeColor: 'rgba(140, 98, 48, 0.18)',
      accentPrimary: '#5e4b9c',
      crtScanlines: false,
    };
  }
  return {
    bgCanvas: '#09090b',
    gridColor: 'rgba(255, 255, 255, 0.08)',
    gridType: 'dots',
    edgeColor: 'rgba(255, 255, 255, 0.14)',
    edgeActiveColor: '#c8bdff',
    pulseColor: '#d8b98e',
    nodeDefaultFill: '#111115',
    nodeBorder: 'rgba(255, 255, 255, 0.22)',
    nodeText: '#f2eee7',
    nodeTextMuted: '#8f8999',
    nodeGhostFill: '#101014',
    nodeGhostBorder: 'rgba(255, 255, 255, 0.16)',
    haloColor: 'rgba(200, 189, 255, 0.18)',
    fontFamily: CANVAS_UI_FONT,
    fontFamilySub: CANVAS_UI_FONT,
    tagNodeColor: 'rgba(216, 185, 142, 0.20)',
    accentPrimary: '#c8bdff',
    crtScanlines: false,
  };
}

export function getGraphTheme(id: ThemeType, mode?: ThemeMode): GraphThemeConfig {
  const theme = getStudioThemeVariant(id, mode);
  const c = theme.colors;
  return { bgCanvas: c['bg-main'], gridColor: c['border-subtle'], gridType: theme.dark ? 'dots' : 'dots', edgeColor: c['border-subtle'], edgeActiveColor: c['accent-primary'], pulseColor: c['accent-primary'], nodeDefaultFill: c['bg-card'], nodeBorder: c['accent-primary'], nodeText: c['text-primary'], nodeTextMuted: c['text-secondary'], nodeGhostFill: c['bg-hover'], nodeGhostBorder: c['border-subtle'], haloColor: c['accent-light'], fontFamily: CANVAS_UI_FONT, fontFamilySub: CANVAS_UI_FONT, tagNodeColor: c['accent-primary'], accentPrimary: c['accent-primary'], crtScanlines: false };
}

export const GRAPH_THEMES = Object.fromEntries(STUDIO_THEMES.map(theme => [theme.id, getGraphTheme(theme.id)])) as Record<ThemeType, GraphThemeConfig>;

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
      ctx.shadowBlur = 6;
    } else if (isDimmed) {
      ctx.strokeStyle = themeConfig.edgeColor;
      ctx.globalAlpha = 0.08;
      ctx.lineWidth = 0.6 / Math.max(0.5, zoom);
    } else {
      ctx.strokeStyle = themeConfig.edgeColor;
      ctx.lineWidth = link.type === 'tag' ? 0.75 / Math.max(0.5, zoom) : 0.9 / Math.max(0.5, zoom);
      ctx.globalAlpha = link.type === 'tag' ? 0.6 : 0.85;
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
        ctx.shadowBlur = isConnected ? 6 : 3;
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

/**
 * Draws mind network nodes with multi-theme personality and typography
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

  ctx.save();
  ctx.translate(node.x, node.y);

  if (isDimmed) {
    ctx.globalAlpha = 0.14;
  }

  // Determine node fill & border
  let nodeFill = node.color || themeConfig.nodeDefaultFill;
  let nodeStroke = themeConfig.nodeBorder;
  if (colorMode === 'theme') {
    nodeFill = themeConfig.nodeDefaultFill;
    nodeStroke = isSelected || isHovered || node.hopDistance === 0 ? themeConfig.edgeActiveColor : themeConfig.nodeBorder;
  } else if (colorMode === 'cluster') {
    const clusterPalette = ['#E59866', '#4E9A92', '#8CD9A1', '#D47385', '#647D68', '#D97706', '#A3B18A'];
    nodeFill = clusterPalette[node.clusterId % clusterPalette.length];
  }

  // 1. Subtle outer aura ring when selected or hovered
  if (isSelected || isHovered) {
    ctx.beginPath();
    ctx.arc(0, 0, r + (isSelected ? 5.5 : 3.5), 0, Math.PI * 2);
    ctx.fillStyle = themeConfig.haloColor;
    ctx.fill();
  }

  // 1b. Concentric focal center beacon ring for Yerel Ağ (hopDistance === 0)
  if (node.hopDistance === 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
    ctx.strokeStyle = themeConfig.edgeActiveColor;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 2]);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
    ctx.fillStyle = themeConfig.haloColor;
    ctx.fill();
    ctx.restore();
  }

  // 2. Crisp Node Geometry
  if (node.isGhost) {
    // Dashed ring for unwritten note
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = themeConfig.nodeGhostFill;
    ctx.fill();
    ctx.strokeStyle = isSelected || isHovered ? themeConfig.edgeActiveColor : themeConfig.nodeGhostBorder;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([2, 2]);
    ctx.stroke();
  } else if (node.isTag) {
    // Tag anchor dot
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = themeConfig.tagNodeColor;
    ctx.fill();
    ctx.strokeStyle = isSelected || isHovered ? themeConfig.edgeActiveColor : themeConfig.nodeBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else {
    // Differentiate entity geometry: circle = Not, diamond = Tuval, square = Defter, hexagon = PDF
    const kind = node.entityKind || 'note';
    ctx.beginPath();
    if (kind === 'canvas') {
      const d = r * 1.25;
      ctx.moveTo(0, -d);
      ctx.lineTo(d, 0);
      ctx.lineTo(0, d);
      ctx.lineTo(-d, 0);
      ctx.closePath();
    } else if (kind === 'notebook') {
      const s = r * 1.05;
      ctx.rect(-s, -s, s * 2, s * 2);
    } else if (kind === 'pdf') {
      const h = r * 1.18;
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        const px = Math.cos(angle) * h;
        const py = Math.sin(angle) * h;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.arc(0, 0, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = nodeFill;
    ctx.fill();

    if (colorMode === 'theme' || kind !== 'note' || isSelected || isHovered || node.hopDistance === 0) {
      ctx.strokeStyle = isSelected || isHovered || node.hopDistance === 0 ? themeConfig.edgeActiveColor : nodeStroke;
      ctx.lineWidth = isSelected || isHovered || node.hopDistance === 0 ? 1.6 : 1.2;
      ctx.stroke();
    }
  }

  // 3. Compact, High-Contrast Typography Label
  const isFocalCenter = node.hopDistance === 0;
  const isMajorHub = node.degree >= 4;
  const showLabel = isFocalCenter || isSelected || isHovered || isMajorHub || zoom >= 0.72;

  if (showLabel && !isDimmed) {
    const isPriority = isSelected || isHovered || isFocalCenter;
    const fontSize = isPriority ? 11.5 : isMajorHub ? 10.5 : 10;
    ctx.font = `${isPriority ? '600' : '500'} ${fontSize}px ${themeConfig.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const textY = r + 4;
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
      ctx.font = `600 8.5px ${themeConfig.fontFamilySub}`;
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
