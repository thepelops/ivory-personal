const BASE_PAGE_WIDTH = 595;
const BINDING_Y = 14;
const BINDING_CENTERS = Array.from({ length: 18 }, (_, i) => 34 + (i * (BASE_PAGE_WIDTH - 68)) / 17);

export interface NotebookPageRenderSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  paperColor: string;
  ruleColor: string;
  paper: 'dots' | 'blank' | 'ruled' | 'grid';
}

type Rgb = [number, number, number];

let sharedPaperTexture: CanvasImageSource | null = null;
let sharedTexturePromise: Promise<CanvasImageSource | null> | null = null;
const textureListeners = new Set<() => void>();

let bookclothTileCanvas: HTMLCanvasElement | null = null;
const bookclothPatterns = new WeakMap<CanvasRenderingContext2D, CanvasPattern>();
const paperPatterns = new WeakMap<CanvasRenderingContext2D, WeakMap<object, CanvasPattern>>();

let proceduralLightGrainTile: HTMLCanvasElement | null = null;
let proceduralDarkGrainTile: HTMLCanvasElement | null = null;
const proceduralGrainPatterns = new WeakMap<
  CanvasRenderingContext2D,
  { light?: CanvasPattern; dark?: CanvasPattern }
>();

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

function getProceduralGrainTile(darkPaper: boolean): HTMLCanvasElement | null {
  if (darkPaper && proceduralDarkGrainTile) return proceduralDarkGrainTile;
  if (!darkPaper && proceduralLightGrainTile) return proceduralLightGrainTile;
  if (typeof document === 'undefined') return null;

  const size = 256;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  const rand = mulberry32(darkPaper ? 0x51a9d3 : 0x7c3b91);
  const img = tctx.createImageData(size, size);
  const data = img.data;

  // Layer 1: Fine cellulose micro-tooth speckle
  const base = darkPaper ? 128 : 246;
  const amp = darkPaper ? 26 : 18;
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 2;
    const fine = (rand() - 0.5) * 0.6;
    const delta = (n * 0.72 + fine * 0.28) * amp;
    if (darkPaper) {
      const v = clampByte(base + delta);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = clampByte(v + 2);
      data[i + 3] = 255;
    } else {
      data[i] = clampByte(base + delta);
      data[i + 1] = clampByte(base - 2 + delta * 0.96);
      data[i + 2] = clampByte(base - 6 + delta * 0.92);
      data[i + 3] = 255;
    }
  }
  tctx.putImageData(img, 0, 0);

  // Layer 2: Soft low-frequency cotton press clouds (tile-wrapped)
  for (let i = 0; i < 36; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 18 + rand() * 32;
    const warm = rand() > 0.45;
    const color = darkPaper
      ? warm
        ? 'rgba(210, 214, 220, 0.045)'
        : 'rgba(30, 32, 36, 0.055)'
      : warm
        ? 'rgba(168, 146, 118, 0.045)'
        : 'rgba(255, 252, 246, 0.05)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
        const grad = tctx.createRadialGradient(px, py, 0, px, py, r);
        grad.addColorStop(0, color);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        tctx.fillStyle = grad;
        tctx.beginPath();
        tctx.arc(px, py, r, 0, Math.PI * 2);
        tctx.fill();
      }
    }
  }

  // Layer 3: Subtle organic short paper fibers
  tctx.lineCap = 'round';
  for (let i = 0; i < 34; i++) {
    const x1 = rand() * size;
    const y1 = rand() * size;
    const angle = rand() * Math.PI * 2;
    const len = 4 + rand() * 9;
    const x2 = x1 + Math.cos(angle) * len;
    const y2 = y1 + Math.sin(angle) * len;
    tctx.lineWidth = 0.55 + rand() * 0.55;
    tctx.strokeStyle = darkPaper
      ? rand() > 0.5
        ? 'rgba(220, 224, 230, 0.09)'
        : 'rgba(20, 22, 26, 0.11)'
      : rand() > 0.35
        ? 'rgba(138, 118, 92, 0.11)'
        : 'rgba(255, 253, 248, 0.12)';
    tctx.beginPath();
    tctx.moveTo(x1, y1);
    tctx.lineTo(x2, y2);
    tctx.stroke();
  }

  if (darkPaper) proceduralDarkGrainTile = tile;
  else proceduralLightGrainTile = tile;
  return tile;
}

export function getProceduralPaperGrainPattern(
  ctx: CanvasRenderingContext2D,
  darkPaper: boolean,
): CanvasPattern | null {
  let entry = proceduralGrainPatterns.get(ctx);
  if (!entry) {
    entry = {};
    proceduralGrainPatterns.set(ctx, entry);
  }
  const existing = darkPaper ? entry.dark : entry.light;
  if (existing) return existing;
  const tile = getProceduralGrainTile(darkPaper);
  if (!tile) return null;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return null;
  if (darkPaper) entry.dark = pattern;
  else entry.light = pattern;
  return pattern;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function parseColorRgb(color?: string | null): Rgb | null {
  if (!color) return null;
  const trimmed = color.trim();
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
      clampByte(Number(rgbMatch[1])),
      clampByte(Number(rgbMatch[2])),
      clampByte(Number(rgbMatch[3])),
    ];
  }
  return null;
}

function rgbToHex([r, g, b]: Rgb): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function relativeLuminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Matches `isDarkPaper` threshold (<= 0.38) across hex and CSS rgb/rgba strings. */
export function isDarkColor(color?: string | null, fallback = false): boolean {
  const rgb = parseColorRgb(color);
  if (!rgb) return fallback;
  return relativeLuminance(rgb) <= 0.38;
}

function isMatrixGreenPaper(color?: string | null): boolean {
  const rgb = parseColorRgb(color);
  if (!rgb) return false;
  return isDarkColor(color) && rgb[1] > rgb[0] + 4 && rgb[1] >= rgb[2];
}

export function mixHex(a: string, b: string, t: number): string {
  const rgbA = parseColorRgb(a) ?? [255, 254, 250];
  const rgbB = parseColorRgb(b) ?? [58, 45, 32];
  const k = clamp01(t);
  return rgbToHex([
    rgbA[0] + (rgbB[0] - rgbA[0]) * k,
    rgbA[1] + (rgbB[1] - rgbA[1]) * k,
    rgbA[2] + (rgbB[2] - rgbA[2]) * k,
  ]);
}

function adjustLightness(color: string, delta: number): string {
  const rgb = parseColorRgb(color);
  if (!rgb) return color;
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const nextL = clamp01(l + delta);
  if (s === 0) {
    const v = Math.round(nextL * 255);
    return rgbToHex([v, v, v]);
  }
  const q = nextL < 0.5 ? nextL * (1 + s) : nextL + s - nextL * s;
  const p = 2 * nextL - q;
  const hue2rgb = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return rgbToHex([hue2rgb(h + 1 / 3) * 255, hue2rgb(h) * 255, hue2rgb(h - 1 / 3) * 255]);
}

function shadowRgba(dark: boolean, alpha: number): string {
  const a = clamp01(alpha).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  return dark ? `rgba(0, 0, 0, ${a})` : `rgba(36, 24, 14, ${a})`;
}

function withAlpha(color: string, alpha: number): string {
  const rgb = parseColorRgb(color);
  if (!rgb) return color;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp01(alpha)})`;
}

function harmonizeRibbonColor(coverColor: string): { base: string; highlight: string; shadow: string } {
  const dark = isDarkColor(coverColor);
  const rgb = parseColorRgb(coverColor) ?? [49, 92, 80];
  const isWarmRed = rgb[0] > rgb[1] + 24 && rgb[0] > rgb[2] + 18;
  const base = dark
    ? isWarmRed
      ? '#C8A46A'
      : '#B9935B'
    : '#762735';
  return {
    base,
    highlight: mixHex(base, '#FFF7E8', 0.34),
    shadow: mixHex(base, '#120B08', 0.44),
  };
}

function isUsableTexture(source: CanvasImageSource | null | undefined): source is CanvasImageSource {
  if (!source) return false;
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return source.complete && source.naturalWidth > 0 && source.naturalHeight > 0;
  }
  const w = (source as { width?: number }).width;
  const h = (source as { height?: number }).height;
  return typeof w === 'number' && w > 0 && typeof h === 'number' && h > 0;
}

export function getSharedPaperTexture(): CanvasImageSource | null {
  return isUsableTexture(sharedPaperTexture) ? sharedPaperTexture : null;
}

export function loadSharedPaperTexture(onLoad?: () => void): Promise<CanvasImageSource | null> {
  const existing = getSharedPaperTexture();
  if (existing) {
    if (onLoad) queueMicrotask(onLoad);
    return Promise.resolve(existing);
  }
  if (typeof Image === 'undefined') return Promise.resolve(null);
  if (onLoad) textureListeners.add(onLoad);
  if (!sharedTexturePromise) {
    sharedTexturePromise = new Promise<CanvasImageSource | null>(resolve => {
      const img = new Image();
      let settled = false;
      const finish = (result: CanvasImageSource | null) => {
        if (settled) return;
        settled = true;
        if (result) {
          sharedPaperTexture = result;
        } else {
          sharedTexturePromise = null;
        }
        const listeners = Array.from(textureListeners);
        textureListeners.clear();
        if (result) {
          for (const listener of listeners) {
            try {
              listener();
            } catch {
              /* Listener failure must not break texture caching. */
            }
          }
        }
        resolve(result);
      };
      img.onload = async () => {
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            /* onload already delivered image data. */
          }
        }
        finish(img.naturalWidth > 0 ? img : null);
      };
      img.onerror = () => finish(null);
      img.src = '/canvas/paper-texture.png';
    });
  }
  return sharedTexturePromise;
}

function getBookclothTile(): HTMLCanvasElement | null {
  if (bookclothTileCanvas) return bookclothTileCanvas;
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 32;
  tile.height = 32;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  // Fine linen crosshatch warp & weft weave + subtle organic slub variation.
  for (let y = 0; y < 32; y += 2) {
    const slub = ((y * 37) % 5) === 0 ? 0.08 : 0.05;
    tctx.fillStyle = y % 4 === 0 ? `rgba(255, 250, 238, ${slub})` : 'rgba(10, 8, 6, 0.072)';
    tctx.fillRect(0, y, 32, 1);
  }
  for (let x = 0; x < 32; x += 2) {
    const slub = ((x * 29) % 7) === 0 ? 0.07 : 0.045;
    tctx.fillStyle = x % 4 === 0 ? 'rgba(10, 8, 6, 0.062)' : `rgba(255, 250, 238, ${slub})`;
    tctx.fillRect(x, 0, 1, 32);
  }
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const hash = ((x * 73 + y * 151 + x * y * 19) & 31);
      if (hash < 4) {
        tctx.fillStyle = 'rgba(255, 252, 245, 0.075)';
        tctx.fillRect(x, y, 1, 1);
      } else if (hash > 27) {
        tctx.fillStyle = 'rgba(8, 6, 5, 0.09)';
        tctx.fillRect(x, y, 1, 1);
      }
    }
  }
  bookclothTileCanvas = tile;
  return tile;
}

function getBookclothPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const cached = bookclothPatterns.get(ctx);
  if (cached) return cached;
  const tile = getBookclothTile();
  if (!tile) return null;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return null;
  if (typeof pattern.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
    pattern.setTransform(new DOMMatrix().scale(0.5, 0.5));
  }
  bookclothPatterns.set(ctx, pattern);
  return pattern;
}

function getPaperPattern(ctx: CanvasRenderingContext2D, source: CanvasImageSource): CanvasPattern | null {
  if (typeof source !== 'object' || source === null) return null;
  let perCtx = paperPatterns.get(ctx);
  if (!perCtx) {
    perCtx = new WeakMap<object, CanvasPattern>();
    paperPatterns.set(ctx, perCtx);
  }
  const existing = perCtx.get(source);
  if (existing) return existing;
  const pattern = ctx.createPattern(source, 'repeat');
  if (!pattern) return null;
  if (typeof pattern.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
    pattern.setTransform(new DOMMatrix().scale(0.75, 0.75));
  }
  perCtx.set(source, pattern);
  return pattern;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function asymmetricRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  tl: number,
  tr: number,
  br: number,
  bl: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + width - tr, y);
  if (tr > 0) ctx.quadraticCurveTo(x + width, y, x + width, y + tr);
  else ctx.lineTo(x + width, y);
  ctx.lineTo(x + width, y + height - br);
  if (br > 0) ctx.quadraticCurveTo(x + width, y + height, x + width - br, y + height);
  else ctx.lineTo(x + width, y + height);
  ctx.lineTo(x + bl, y + height);
  if (bl > 0) ctx.quadraticCurveTo(x, y + height, x, y + height - bl);
  else ctx.lineTo(x, y + height);
  ctx.lineTo(x, y + tl);
  if (tl > 0) ctx.quadraticCurveTo(x, y, x + tl, y);
  else ctx.lineTo(x, y);
  ctx.closePath();
}

function applyPaperGrain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  paperTexture: CanvasImageSource | null | undefined,
  darkPaper: boolean,
  alphaScale = 1,
) {
  const procedural = getProceduralPaperGrainPattern(ctx, darkPaper);
  if (procedural) {
    ctx.save();
    ctx.globalCompositeOperation = darkPaper ? 'soft-light' : 'multiply';
    ctx.globalAlpha = (darkPaper ? 0.18 : 0.24) * alphaScale;
    ctx.fillStyle = procedural;
    ctx.fillRect(x, y, width, height);
    ctx.restore();
    return;
  }
  if (!isUsableTexture(paperTexture)) return;
  ctx.save();
  ctx.globalCompositeOperation = darkPaper ? 'soft-light' : 'multiply';
  ctx.globalAlpha = (darkPaper ? 0.16 : 0.22) * alphaScale;
  const pattern = getPaperPattern(ctx, paperTexture);
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(x, y, width, height);
  } else {
    const step = 384;
    for (let tx = Math.floor(x / step) * step; tx < x + width; tx += step) {
      for (let ty = Math.floor(y / step) * step; ty < y + height; ty += step) {
        ctx.drawImage(paperTexture, tx, ty, step, step);
      }
    }
  }
  ctx.restore();
}

export function drawNotebookDeskBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  background: string,
  pages: NotebookPageRenderSpec[],
  viewport: { zoom: number; panX: number; panY: number },
  dpr: number,
): void {
  if (width <= 0 || height <= 0) return;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  let cx = width * 0.5;
  let cy = height * 0.34;
  let centerY = height * 0.5;
  let spanW = width * 0.7;

  if (pages.length) {
    const minX = Math.min(...pages.map(p => p.x));
    const maxX = Math.max(...pages.map(p => p.x + p.width));
    const minY = Math.min(...pages.map(p => p.y));
    const maxY = Math.max(...pages.map(p => p.y + p.height));
    const zoom = Math.max(0.05, viewport.zoom || 1);
    const sx = ((minX + maxX) * 0.5) * zoom + viewport.panX;
    const syTop = (minY + (maxY - minY) * 0.28) * zoom + viewport.panY;
    const syMid = ((minY + maxY) * 0.5) * zoom + viewport.panY;
    if (Number.isFinite(sx) && Number.isFinite(syTop) && Number.isFinite(syMid)) {
      cx = sx;
      cy = syTop;
      centerY = syMid;
      spanW = (maxX - minX) * zoom;
    }
  }

  const dark = isDarkColor(background);
  const outerR = Math.max(180, Math.max(width, height, spanW) * 0.78);

  if (dark) {
    const lamp = ctx.createRadialGradient(cx, cy, outerR * 0.04, cx, cy, outerR);
    lamp.addColorStop(0, 'rgba(255, 250, 240, 0.045)');
    lamp.addColorStop(0.5, 'rgba(255, 248, 232, 0.018)');
    lamp.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, width, height);

    const vignette = ctx.createRadialGradient(cx, centerY, Math.min(width, height) * 0.32, cx, centerY, Math.max(width, height) * 0.92);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  } else {
    const lamp = ctx.createRadialGradient(cx, cy, 0, cx, cy, outerR * 0.78);
    lamp.addColorStop(0, 'rgba(255, 253, 246, 0.22)');
    lamp.addColorStop(0.6, 'rgba(255, 252, 242, 0.07)');
    lamp.addColorStop(1, 'rgba(255, 252, 242, 0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, width, height);

    const vignette = ctx.createRadialGradient(cx, centerY, Math.min(width, height) * 0.36, cx, centerY, Math.max(width, height) * 0.9);
    vignette.addColorStop(0, 'rgba(42, 30, 18, 0)');
    vignette.addColorStop(0.68, 'rgba(42, 30, 18, 0.025)');
    vignette.addColorStop(1, 'rgba(42, 30, 18, 0.075)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.restore();
}

function drawEndband(
  ctx: CanvasRenderingContext2D,
  spineX: number,
  yTop: number,
  width: number,
  height: number,
  coverColor: string,
  position: 'top' | 'bottom',
) {
  const x = spineX - width / 2;
  const accentTone = isDarkColor(coverColor)
    ? mixHex(coverColor, '#C8A46A', 0.42)
    : mixHex(coverColor, '#7E3539', 0.46);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = position === 'top' ? 1.5 : -1.5;

  ctx.beginPath();
  if (position === 'top') {
    ctx.moveTo(x, yTop + height);
    ctx.lineTo(x, yTop + 3);
    ctx.quadraticCurveTo(spineX, yTop - 1.5, x + width, yTop + 3);
    ctx.lineTo(x + width, yTop + height);
  } else {
    ctx.moveTo(x, yTop);
    ctx.lineTo(x, yTop + height - 3);
    ctx.quadraticCurveTo(spineX, yTop + height + 1.5, x + width, yTop + height - 3);
    ctx.lineTo(x + width, yTop);
  }
  ctx.closePath();
  ctx.fillStyle = '#E8DFCF';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.clip();

  // Alternating fine diagonal woven silk stripes.
  ctx.lineWidth = 1.6;
  for (let offset = -height - 6; offset < width + height + 6; offset += 4.2) {
    ctx.strokeStyle = Math.round(offset / 4.2) % 2 === 0 ? '#F7F2E7' : accentTone;
    ctx.beginPath();
    ctx.moveTo(x + offset, yTop - 2);
    ctx.lineTo(x + offset + height + 4, yTop + height + 2);
    ctx.stroke();
  }

  // Cylindrical depth shading across the spine arch.
  const cylinder = ctx.createLinearGradient(x, 0, x + width, 0);
  cylinder.addColorStop(0, 'rgba(0, 0, 0, 0.38)');
  cylinder.addColorStop(0.22, 'rgba(0, 0, 0, 0.08)');
  cylinder.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)');
  cylinder.addColorStop(0.78, 'rgba(0, 0, 0, 0.10)');
  cylinder.addColorStop(1, 'rgba(0, 0, 0, 0.40)');
  ctx.fillStyle = cylinder;
  ctx.fillRect(x - 1, yTop - 2, width + 2, height + 4);
  ctx.restore();
}

function drawBookmarkRibbon(
  ctx: CanvasRenderingContext2D,
  spineX: number,
  topY: number,
  coverBottomY: number,
  coverColor: string,
) {
  const palette = harmonizeRibbonColor(coverColor);
  const startX = spineX - 2;
  const endX = spineX + 6;
  const tipY = coverBottomY + 28;
  const notchY = tipY - 7;
  const halfW = 5.4;

  const traceRibbon = () => {
    ctx.beginPath();
    ctx.moveTo(startX - halfW, topY);
    ctx.bezierCurveTo(
      startX - halfW + 1.5,
      topY + 18,
      endX - halfW - 1,
      tipY - 22,
      endX - halfW,
      tipY,
    );
    ctx.lineTo(endX, notchY);
    ctx.lineTo(endX + halfW, tipY);
    ctx.bezierCurveTo(
      endX + halfW - 1,
      tipY - 22,
      startX + halfW + 1.5,
      topY + 18,
      startX + halfW,
      topY,
    );
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = 'rgba(12, 8, 5, 0.38)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 4;
  traceRibbon();
  ctx.fillStyle = palette.base;
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  traceRibbon();
  ctx.clip();

  const sheen = ctx.createLinearGradient(startX - halfW, 0, endX + halfW, 0);
  sheen.addColorStop(0, palette.shadow);
  sheen.addColorStop(0.24, palette.base);
  sheen.addColorStop(0.42, palette.highlight);
  sheen.addColorStop(0.64, palette.base);
  sheen.addColorStop(1, palette.shadow);
  ctx.fillStyle = sheen;
  ctx.fillRect(startX - halfW - 4, topY, halfW * 2 + 16, tipY - topY + 2);

  // Fine horizontal satin weave threads.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  for (let y = topY; y < tipY; y += 2) {
    ctx.fillRect(startX - halfW - 4, y, halfW * 2 + 16, 1);
  }
  ctx.restore();
}

export function drawNotebookCoverAndSpine(
  ctx: CanvasRenderingContext2D,
  pages: NotebookPageRenderSpec[],
  coverColor: string,
  singlePage: boolean,
  _pageStart: number,
  _totalPages: number,
  paperZoom: number,
): void {
  if (!pages.length) return;
  const first = pages[0];
  const last = pages[pages.length - 1];
  const safeZoom = Math.max(0.05, paperZoom);
  const darkCover = isDarkColor(coverColor);

  const coverX = singlePage ? first.x - 14 : first.x - 16;
  const coverY = singlePage ? first.y - 15 : first.y - 14;
  const coverW = singlePage ? first.width + 28 : (last.x + last.width) - first.x + 32;
  const coverH = singlePage ? first.height + 35 : first.height + 34;
  const radius = singlePage ? 10 : 11;

  // Two-tier drop shadow under cover board.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 16;
  roundedRect(ctx, coverX, coverY, coverW, coverH, radius);
  ctx.fillStyle = coverColor;
  ctx.fill();

  ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  ctx.fill();
  ctx.restore();

  // Hardcover board body, cloth texture, inner turn-in, and bevel rim.
  ctx.save();
  roundedRect(ctx, coverX, coverY, coverW, coverH, radius);
  ctx.clip();

  const boardGrad = ctx.createLinearGradient(coverX, coverY, coverX + coverW, coverY + coverH);
  boardGrad.addColorStop(0, adjustLightness(coverColor, 0.07));
  boardGrad.addColorStop(0.48, coverColor);
  boardGrad.addColorStop(1, adjustLightness(coverColor, -0.12));
  ctx.fillStyle = boardGrad;
  ctx.fillRect(coverX, coverY, coverW, coverH);

  const cloth = getBookclothPattern(ctx);
  if (cloth) {
    ctx.save();
    ctx.globalAlpha = darkCover ? 0.68 : 0.82;
    ctx.fillStyle = cloth;
    ctx.fillRect(coverX, coverY, coverW, coverH);
    ctx.restore();
  }

  // Subtle recessed inner turn-in / endpaper inset + editorial blind-stitched linen seam.
  const inset = 6;
  roundedRect(ctx, coverX + inset, coverY + inset, coverW - inset * 2, coverH - inset * 2, Math.max(4, radius - 5));
  ctx.fillStyle = darkCover ? 'rgba(0, 0, 0, 0.11)' : 'rgba(42, 30, 18, 0.05)';
  ctx.fill();
  ctx.strokeStyle = darkCover ? 'rgba(0, 0, 0, 0.30)' : 'rgba(42, 30, 18, 0.16)';
  ctx.lineWidth = 1 / safeZoom;
  ctx.stroke();

  // Delicate blind saddle-stitch framing along inner hardcover board.
  ctx.save();
  roundedRect(ctx, coverX + 3.5, coverY + 3.5, coverW - 7, coverH - 7, Math.max(3, radius - 3));
  ctx.setLineDash([3.5, 3]);
  ctx.strokeStyle = darkCover ? 'rgba(246, 241, 231, 0.11)' : 'rgba(42, 30, 18, 0.12)';
  ctx.lineWidth = 0.8 / safeZoom;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  if (singlePage) {
    // Top-edge linen-wrapped beveled lip where Wire-O loops emerge (y = -15..-11 relative to page.y).
    const lipGrad = ctx.createLinearGradient(0, coverY, 0, coverY + 5);
    lipGrad.addColorStop(0, 'rgba(255, 252, 244, 0.22)');
    lipGrad.addColorStop(0.5, 'rgba(255, 252, 244, 0.04)');
    lipGrad.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    ctx.fillStyle = lipGrad;
    ctx.fillRect(coverX, coverY, coverW, 5);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.30)';
    ctx.lineWidth = 1 / safeZoom;
    ctx.beginPath();
    ctx.moveTo(coverX + 4, coverY + 5);
    ctx.lineTo(coverX + coverW - 4, coverY + 5);
    ctx.stroke();

    // Soft inner shadow cradling the paper pad on the linen backing board.
    roundedRect(ctx, first.x - 3, first.y - 2, first.width + 6, first.height + 15, 3);
    ctx.strokeStyle = darkCover ? 'rgba(0, 0, 0, 0.38)' : 'rgba(36, 24, 14, 0.18)';
    ctx.lineWidth = 2.2 / safeZoom;
    ctx.stroke();
  } else if (pages.length >= 2) {
    const gapLeft = first.x + first.width;
    const gapRight = pages[1].x;
    const spineX = (gapLeft + gapRight) * 0.5;

    // Recessed spine board valley behind gutter with layered cloth depth.
    const valleyGrad = ctx.createLinearGradient(spineX - 24, 0, spineX + 24, 0);
    valleyGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    valleyGrad.addColorStop(0.18, 'rgba(0, 0, 0, 0.20)');
    valleyGrad.addColorStop(0.42, 'rgba(0, 0, 0, 0.42)');
    valleyGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0.52)');
    valleyGrad.addColorStop(0.58, 'rgba(0, 0, 0, 0.42)');
    valleyGrad.addColorStop(0.82, 'rgba(0, 0, 0, 0.20)');
    valleyGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = valleyGrad;
    ctx.fillRect(spineX - 24, coverY, 48, coverH);

    // Subtle bookbinder French-groove hinge score lines flanking the spine.
    ctx.lineWidth = 1 / safeZoom;
    for (const gx of [spineX - 23, spineX + 23]) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.beginPath();
      ctx.moveTo(gx, coverY);
      ctx.lineTo(gx, coverY + coverH);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.beginPath();
      ctx.moveTo(gx + 1, coverY);
      ctx.lineTo(gx + 1, coverY + coverH);
      ctx.stroke();
    }
  }

  // Crisp top-left specular bevel + bottom-right dark rim inside cover edge.
  const bevelStroke = ctx.createLinearGradient(coverX, coverY, coverX + coverW, coverY + coverH);
  bevelStroke.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  bevelStroke.addColorStop(0.35, 'rgba(255, 255, 255, 0.03)');
  bevelStroke.addColorStop(0.65, 'rgba(0, 0, 0, 0.06)');
  bevelStroke.addColorStop(1, 'rgba(0, 0, 0, 0.30)');
  roundedRect(ctx, coverX + 0.5, coverY + 0.5, coverW - 1, coverH - 1, Math.max(2, radius - 0.5));
  ctx.strokeStyle = bevelStroke;
  ctx.lineWidth = 1.2 / safeZoom;
  ctx.stroke();
  ctx.restore();

  // Outer hairline rim around cover board.
  ctx.save();
  roundedRect(ctx, coverX, coverY, coverW, coverH, radius);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.26)';
  ctx.lineWidth = 1 / safeZoom;
  ctx.stroke();
  ctx.restore();

  // Double-page spine accents: woven headband/tailband, ribbon, and paper gutter bridge.
  if (!singlePage && pages.length >= 2) {
    const leftPage = first;
    const rightPage = pages[1];
    const gapLeft = leftPage.x + leftPage.width;
    const gapRight = rightPage.x;
    const spineX = (gapLeft + gapRight) * 0.5;
    const topY = leftPage.y;
    const bottomY = leftPage.y + leftPage.height;
    const darkPaper = isDarkColor(leftPage.paperColor);

    // Ribbon extends 28px below bottom cover edge; drawn behind the paper gutter bridge.
    drawBookmarkRibbon(ctx, spineX, bottomY - 4, coverY + coverH, coverColor);

    // Woven Headband & Tailband (şiraze).
    drawEndband(ctx, spineX, topY - 5, 36, 8, coverColor, 'top');
    drawEndband(ctx, spineX, bottomY - 3, 36, 8, coverColor, 'bottom');

    // Curved Continuous Paper Gutter Bridge spanning x = 595..629, y = 0..842.
    ctx.save();
    ctx.fillStyle = leftPage.paperColor;
    ctx.fillRect(gapLeft - 0.5, topY, gapRight - gapLeft + 1, leftPage.height);

    applyPaperGrain(ctx, gapLeft, topY, gapRight - gapLeft, leftPage.height, getSharedPaperTexture(), darkPaper, 0.85);

    const crease = ctx.createLinearGradient(gapLeft, 0, gapRight, 0);
    crease.addColorStop(0, shadowRgba(darkPaper, darkPaper ? 0.34 : 0.25));
    crease.addColorStop(0.14, shadowRgba(darkPaper, darkPaper ? 0.20 : 0.14));
    crease.addColorStop(0.24, darkPaper ? 'rgba(255, 255, 255, 0.015)' : 'rgba(255, 253, 246, 0.10)');
    crease.addColorStop(0.42, shadowRgba(darkPaper, darkPaper ? 0.42 : 0.30));
    crease.addColorStop(0.5, shadowRgba(darkPaper, darkPaper ? 0.58 : 0.42));
    crease.addColorStop(0.58, shadowRgba(darkPaper, darkPaper ? 0.42 : 0.30));
    crease.addColorStop(0.76, darkPaper ? 'rgba(255, 255, 255, 0.015)' : 'rgba(255, 253, 246, 0.10)');
    crease.addColorStop(0.86, shadowRgba(darkPaper, darkPaper ? 0.20 : 0.14));
    crease.addColorStop(1, shadowRgba(darkPaper, darkPaper ? 0.34 : 0.25));
    ctx.fillStyle = crease;
    ctx.fillRect(gapLeft - 0.5, topY, gapRight - gapLeft + 1, leftPage.height);

    // Subtle top/bottom gutter edge shadow separating paper bridge from endbands.
    ctx.strokeStyle = shadowRgba(darkPaper, darkPaper ? 0.55 : 0.28);
    ctx.lineWidth = 1 / safeZoom;
    ctx.beginPath();
    ctx.moveTo(gapLeft, topY + 0.5);
    ctx.lineTo(gapRight, topY + 0.5);
    ctx.moveTo(gapLeft, bottomY - 0.5);
    ctx.lineTo(gapRight, bottomY - 0.5);
    ctx.stroke();

    // 5 delicate sewn-signature thread dimple ticks along spineX.
    const stitchBaseYs = [110, 270, 420, 570, 730];
    const scaleY = leftPage.height / 842;
    const threadColor = darkPaper ? 'rgba(130, 134, 128, 0.65)' : 'rgba(232, 222, 200, 0.85)';
    for (const rawY of stitchBaseYs) {
      const ty = topY + rawY * scaleY;
      // Soft indented pinch dimple around stitch.
      const pinch = ctx.createRadialGradient(spineX, ty, 0, spineX, ty, 7);
      pinch.addColorStop(0, shadowRgba(darkPaper, darkPaper ? 0.42 : 0.22));
      pinch.addColorStop(1, shadowRgba(darkPaper, 0));
      ctx.fillStyle = pinch;
      ctx.beginPath();
      ctx.ellipse(spineX, ty, 3.2, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Thread shadow offset + waxed linen thread tick.
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(0.9, 1.1 / safeZoom);
      ctx.strokeStyle = shadowRgba(darkPaper, darkPaper ? 0.65 : 0.36);
      ctx.beginPath();
      ctx.moveTo(spineX + 0.7, ty - 5.5);
      ctx.lineTo(spineX + 0.7, ty + 5.5);
      ctx.stroke();

      ctx.strokeStyle = threadColor;
      ctx.beginPath();
      ctx.moveTo(spineX, ty - 5.5);
      ctx.lineTo(spineX, ty + 5.5);
      ctx.stroke();

      // Needle-entry dimples.
      ctx.fillStyle = shadowRgba(darkPaper, darkPaper ? 0.7 : 0.42);
      ctx.beginPath();
      ctx.arc(spineX, ty - 6, 0.85, 0, Math.PI * 2);
      ctx.arc(spineX, ty + 6, 0.85, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function drawNotebookPageStack(
  ctx: CanvasRenderingContext2D,
  page: NotebookPageRenderSpec,
  side: 'single' | 'left' | 'right',
  paperZoom: number,
  pageNumber: number,
  totalPages: number,
): void {
  const safeZoom = Math.max(0.05, paperZoom);
  const dark = isDarkColor(page.paperColor);
  const mixTarget = dark ? (isMatrixGreenPaper(page.paperColor) ? '#080d0a' : '#090b0c') : '#3a2d20';
  const span = Math.max(1, totalPages - 1);
  const progressRatio = side === 'left'
    ? clamp01((pageNumber - 1) / span)
    : clamp01(Math.max(0, totalPages - pageNumber) / span);
  const leaves = Math.max(7, Math.min(12, Math.round(7 + progressRatio * 5)));
  const dividerColor = dark ? 'rgba(0, 0, 0, 0.50)' : 'rgba(64, 49, 32, 0.22)';
  const dividerWidth = Math.max(0.55, 0.72 / safeZoom);

  ctx.save();
  if (side === 'single') {
    const totalY = 11;
    const stepY = totalY / leaves;
    for (let i = leaves; i >= 1; i--) {
      const depthT = i / leaves;
      const alternate = i % 2 === 0 ? (dark ? 0.045 : 0.025) : (dark ? -0.035 : -0.018);
      const mixAmount = clamp01((dark ? 0.14 + depthT * 0.28 : 0.06 + depthT * 0.15) + alternate);
      const leafColor = mixHex(page.paperColor, mixTarget, mixAmount);
      const inset = 1 + (i - 1) * 0.12;
      const lx = page.x + inset;
      const lw = Math.max(1, page.width - inset * 2);
      const ly = page.y + 4;
      const lh = page.height - 4 + i * stepY;

      ctx.save();
      if (i === leaves) {
        ctx.shadowColor = shadowRgba(dark, dark ? 0.48 : 0.28);
        ctx.shadowBlur = 10;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 3;
      }
      asymmetricRoundedRect(ctx, lx, ly, lw, lh, 0, 0, 2, 2);
      ctx.fillStyle = leafColor;
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = dividerColor;
      ctx.lineWidth = dividerWidth;
      ctx.beginPath();
      ctx.moveTo(lx, page.y + page.height - 6);
      ctx.lineTo(lx, ly + lh);
      ctx.lineTo(lx + lw, ly + lh);
      ctx.lineTo(lx + lw, page.y + page.height - 6);
      ctx.stroke();
    }

    // Subtle edge aging gradient across the bottom exposed pad stack.
    const aging = ctx.createLinearGradient(page.x, 0, page.x + page.width, 0);
    aging.addColorStop(0, shadowRgba(dark, dark ? 0.22 : 0.08));
    aging.addColorStop(0.14, shadowRgba(dark, 0));
    aging.addColorStop(0.86, shadowRgba(dark, 0));
    aging.addColorStop(1, shadowRgba(dark, dark ? 0.22 : 0.08));
    ctx.fillStyle = aging;
    ctx.fillRect(page.x + 1, page.y + page.height, page.width - 2, totalY);
  } else {
    const totalX = 9;
    const totalY = 9;
    const stepX = totalX / leaves;
    const stepY = totalY / leaves;
    const isLeft = side === 'left';

    for (let i = leaves; i >= 1; i--) {
      const depthT = i / leaves;
      const alternate = i % 2 === 0 ? (dark ? 0.045 : 0.024) : (dark ? -0.035 : -0.018);
      const mixAmount = clamp01((dark ? 0.14 + depthT * 0.28 : 0.06 + depthT * 0.15) + alternate);
      const leafColor = mixHex(page.paperColor, mixTarget, mixAmount);
      const dx = i * stepX;
      const dy = i * stepY;
      const topOffset = dy * 0.3;
      const spineDrop = i * 0.22;

      ctx.save();
      if (i === leaves) {
        ctx.shadowColor = shadowRgba(dark, dark ? 0.48 : 0.28);
        ctx.shadowBlur = 10;
        ctx.shadowOffsetX = isLeft ? -2 : 2;
        ctx.shadowOffsetY = 3;
      }

      ctx.beginPath();
      if (isLeft) {
        const outerX = page.x - dx;
        const spineEdge = page.x + page.width;
        const bottomOuterY = page.y + page.height + dy;
        const bottomSpineY = page.y + page.height + spineDrop;
        ctx.moveTo(outerX, page.y + topOffset);
        ctx.lineTo(spineEdge, page.y + spineDrop * 0.4);
        ctx.lineTo(spineEdge, bottomSpineY);
        ctx.quadraticCurveTo(spineEdge - 14, bottomOuterY, spineEdge - 32, bottomOuterY);
        ctx.lineTo(outerX + 2, bottomOuterY);
        ctx.quadraticCurveTo(outerX, bottomOuterY, outerX, bottomOuterY - 2);
      } else {
        const spineEdge = page.x;
        const outerX = page.x + page.width + dx;
        const bottomOuterY = page.y + page.height + dy;
        const bottomSpineY = page.y + page.height + spineDrop;
        ctx.moveTo(spineEdge, page.y + spineDrop * 0.4);
        ctx.lineTo(outerX, page.y + topOffset);
        ctx.lineTo(outerX, bottomOuterY - 2);
        ctx.quadraticCurveTo(outerX, bottomOuterY, outerX - 2, bottomOuterY);
        ctx.lineTo(spineEdge + 32, bottomOuterY);
        ctx.quadraticCurveTo(spineEdge + 14, bottomOuterY, spineEdge, bottomSpineY);
      }
      ctx.closePath();
      ctx.fillStyle = leafColor;
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = dividerColor;
      ctx.lineWidth = dividerWidth;
      ctx.stroke();
    }
  }

  // Contact shadow cast by the top active sheet onto the stack directly underneath.
  ctx.save();
  ctx.shadowColor = shadowRgba(dark, dark ? 0.36 : 0.16);
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = side === 'left' ? -1 : side === 'right' ? 1 : 0;
  ctx.shadowOffsetY = 2.5;
  ctx.fillStyle = page.paperColor;
  ctx.fillRect(page.x + 1, page.y + 1, page.width - 2, page.height - 2);
  ctx.restore();

  ctx.restore();
}

export function drawNotebookSheetSurface(
  ctx: CanvasRenderingContext2D,
  page: NotebookPageRenderSpec,
  side: 'single' | 'left' | 'right',
  pageNumber: number,
  paperZoom: number,
  paperTexture: CanvasImageSource | null | undefined,
  options?: { showFolio?: boolean; drawZoom?: number; renderZoomOverride?: number },
): void {
  const safeZoom = Math.max(0.05, paperZoom);
  const safeDrawZoom = Math.max(0.05, options?.drawZoom ?? safeZoom);
  const dark = isDarkColor(page.paperColor);

  const traceSheet = () => {
    if (side === 'left') {
      asymmetricRoundedRect(ctx, page.x, page.y, page.width, page.height, 2, 0, 0, 2);
    } else if (side === 'right') {
      asymmetricRoundedRect(ctx, page.x, page.y, page.width, page.height, 0, 2, 2, 0);
    } else {
      asymmetricRoundedRect(ctx, page.x, page.y, page.width, page.height, 1, 1, 2, 2);
    }
  };

  ctx.save();
  traceSheet();
  ctx.fillStyle = page.paperColor;
  ctx.fill();
  ctx.clip();

  // Cotton paper fiber texture + subtle directional ambient wash.
  applyPaperGrain(ctx, page.x, page.y, page.width, page.height, paperTexture, dark, 1);

  const wash = ctx.createLinearGradient(page.x, page.y, page.x + page.width, page.y + page.height);
  if (dark) {
    wash.addColorStop(0, 'rgba(255, 255, 255, 0.025)');
    wash.addColorStop(1, 'rgba(0, 0, 0, 0.035)');
  } else {
    wash.addColorStop(0, 'rgba(255, 252, 244, 0.035)');
    wash.addColorStop(1, 'rgba(130, 102, 70, 0.03)');
  }
  ctx.fillStyle = wash;
  ctx.fillRect(page.x, page.y, page.width, page.height);

  // Refined stationery rulings (exact geometry invariants preserved).
  if (page.paper !== 'blank') {
    const spacing = 28;
    const left = page.x + 32;
    const right = page.x + page.width - 20;
    const top = page.y + 28;
    const bottom = page.y + page.height - 24;
    // Keep turning snapshot rules at least 2 source pixels wide so 3D mesh filtering cannot drop them.
    const lineWidth = Math.max(
      0.95 / safeZoom,
      options?.renderZoomOverride && side === 'single' ? 2 / safeDrawZoom : 0,
    );

    ctx.save();
    ctx.strokeStyle = page.ruleColor;
    ctx.fillStyle = page.ruleColor;
    ctx.lineWidth = lineWidth;

    if (page.paper === 'dots') {
      const dotRadius = Math.max(
        Math.min(1.45, 1.15 / safeZoom),
        options?.renderZoomOverride && side === 'single' ? 1.5 / safeDrawZoom : 0,
      );
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      for (let x = left; x < right; x += spacing) {
        for (let y = top; y < bottom; y += spacing) {
          ctx.moveTo(x + dotRadius, y);
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    } else if (page.paper === 'ruled') {
      ctx.globalAlpha = 0.90;
      ctx.beginPath();
      for (let y = top; y < bottom; y += spacing) {
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
      }
      ctx.stroke();

      // Delicate header double-hairline above first rule.
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = lineWidth * 0.85;
      ctx.beginPath();
      ctx.moveTo(left, page.y + 24.5);
      ctx.lineTo(right, page.y + 24.5);
      ctx.stroke();

      // Subtle vertical margin rule clear of text column (text starts at x=36).
      ctx.globalAlpha = 1;
      ctx.strokeStyle = dark ? withAlpha(page.ruleColor, 0.52) : 'rgba(196, 98, 92, 0.34)';
      ctx.lineWidth = lineWidth * 0.92;
      ctx.beginPath();
      ctx.moveTo(page.x + 27.5, page.y + 24.5);
      ctx.lineTo(page.x + 27.5, page.y + page.height - 26);
      ctx.stroke();
    } else if (page.paper === 'grid') {
      ctx.globalAlpha = 0.74;
      ctx.beginPath();
      for (let i = 0, x = left; x < right; i++, x += spacing) {
        if (i % 5 !== 0) {
          ctx.moveTo(x, top);
          ctx.lineTo(x, bottom);
        }
      }
      for (let i = 0, y = top; y < bottom; i++, y += spacing) {
        if (i % 5 !== 0) {
          ctx.moveTo(left, y);
          ctx.lineTo(right, y);
        }
      }
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.lineWidth = lineWidth * 1.1;
      ctx.beginPath();
      for (let i = 0, x = left; x < right; i++, x += spacing) {
        if (i % 5 === 0) {
          ctx.moveTo(x, top);
          ctx.lineTo(x, bottom);
        }
      }
      for (let i = 0, y = top; y < bottom; i++, y += spacing) {
        if (i % 5 === 0) {
          ctx.moveTo(left, y);
          ctx.lineTo(right, y);
        }
      }
      ctx.stroke();

      // Crisp outer framing stroke for the grid field.
      ctx.globalAlpha = 0.88;
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(left, top, right - left, bottom - top);
    }
    ctx.restore();
  }

  // Hinge/curvature lighting & single-page perforation.
  if (side === 'single') {
    const perfY = page.y + 22.5;
    ctx.save();
    ctx.setLineDash([2.8, 3.2]);
    ctx.lineWidth = Math.max(0.65, 0.8 / safeZoom);
    ctx.globalAlpha = dark ? 0.20 : 0.26;
    ctx.strokeStyle = dark ? 'rgba(0, 0, 0, 0.7)' : 'rgba(58, 45, 32, 0.42)';
    ctx.beginPath();
    ctx.moveTo(page.x + 8, perfY);
    ctx.lineTo(page.x + page.width - 8, perfY);
    ctx.stroke();

    ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 253, 248, 0.75)';
    ctx.beginPath();
    ctx.moveTo(page.x + 8, perfY + 0.6);
    ctx.lineTo(page.x + page.width - 8, perfY + 0.6);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Smooth top-edge ambient occlusion curve replacing flat bar.
    const topAo = ctx.createLinearGradient(0, page.y, 0, page.y + 30);
    topAo.addColorStop(0, shadowRgba(dark, dark ? 0.24 : 0.09));
    topAo.addColorStop(0.38, shadowRgba(dark, dark ? 0.09 : 0.032));
    topAo.addColorStop(1, shadowRgba(dark, 0));
    ctx.fillStyle = topAo;
    ctx.fillRect(page.x, page.y, page.width, 30);

    // Subtle bottom edge vignette for sheet definition.
    const bottomAo = ctx.createLinearGradient(0, page.y + page.height - 14, 0, page.y + page.height);
    bottomAo.addColorStop(0, shadowRgba(dark, 0));
    bottomAo.addColorStop(1, shadowRgba(dark, dark ? 0.14 : 0.035));
    ctx.fillStyle = bottomAo;
    ctx.fillRect(page.x, page.y + page.height - 14, page.width, 14);

    // Micro-shadow pools directly beneath each Wire-O slot entry point.
    const scaleX = page.width / BASE_PAGE_WIDTH;
    for (const rawCx of BINDING_CENTERS) {
      const hx = page.x + rawCx * scaleX;
      const hy = page.y + BINDING_Y + 3.6;
      const pool = ctx.createRadialGradient(hx, hy, 0, hx, hy, 7.2);
      pool.addColorStop(0, shadowRgba(dark, dark ? 0.24 : 0.085));
      pool.addColorStop(1, shadowRgba(dark, 0));
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(hx, hy, 7.2, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const arch = ctx.createLinearGradient(page.x, 0, page.x + page.width, 0);
    if (side === 'left') {
      arch.addColorStop(0, shadowRgba(dark, dark ? 0.14 : 0.045));
      arch.addColorStop(0.03, 'rgba(0, 0, 0, 0)');
      arch.addColorStop(0.62, 'rgba(255, 253, 246, 0)');
      arch.addColorStop(0.71, dark ? 'rgba(255, 255, 255, 0.025)' : 'rgba(255, 253, 246, 0.22)');
      arch.addColorStop(0.80, 'rgba(255, 253, 246, 0)');
      arch.addColorStop(0.86, shadowRgba(dark, dark ? 0.04 : 0.015));
      arch.addColorStop(0.93, shadowRgba(dark, dark ? 0.12 : 0.065));
      arch.addColorStop(0.97, shadowRgba(dark, dark ? 0.22 : 0.145));
      arch.addColorStop(1, shadowRgba(dark, dark ? 0.34 : 0.25));
    } else {
      arch.addColorStop(0, shadowRgba(dark, dark ? 0.34 : 0.25));
      arch.addColorStop(0.03, shadowRgba(dark, dark ? 0.22 : 0.145));
      arch.addColorStop(0.07, shadowRgba(dark, dark ? 0.12 : 0.065));
      arch.addColorStop(0.14, shadowRgba(dark, dark ? 0.04 : 0.015));
      arch.addColorStop(0.20, 'rgba(255, 253, 246, 0)');
      arch.addColorStop(0.29, dark ? 'rgba(255, 255, 255, 0.025)' : 'rgba(255, 253, 246, 0.22)');
      arch.addColorStop(0.38, 'rgba(255, 253, 246, 0)');
      arch.addColorStop(0.94, dark ? 'rgba(255, 255, 255, 0.012)' : 'rgba(255, 253, 246, 0.08)');
      arch.addColorStop(0.97, 'rgba(0, 0, 0, 0)');
      arch.addColorStop(1, shadowRgba(dark, dark ? 0.12 : 0.035));
    }
    ctx.fillStyle = arch;
    ctx.fillRect(page.x, page.y, page.width, page.height);
  }

  // Editorial folio (— N —).
  if (options?.showFolio !== false) {
    const label = String(pageNumber);
    const ink = dark ? 'rgba(225, 228, 222, 0.56)' : 'rgba(82, 70, 56, 0.62)';
    const cx = page.x + page.width * 0.5;
    const cy = page.y + page.height - 10.5;
    ctx.save();
    ctx.font = "500 11px Georgia, 'Times New Roman', serif";
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy);

    const textWidth = ctx.measureText(label).width;
    const gap = Math.max(5, textWidth * 0.5 + 5.5);
    const dashLen = 10;
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = Math.max(0.65, 0.75 / safeZoom);
    ctx.beginPath();
    ctx.moveTo(cx - gap - dashLen, cy);
    ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy);
    ctx.lineTo(cx + gap + dashLen, cy);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  // Crisp translucent paper edge outline matching stock tone.
  ctx.save();
  traceSheet();
  ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(78, 64, 48, 0.20)';
  ctx.lineWidth = 1 / safeZoom;
  ctx.stroke();
  ctx.restore();
}

type SpreadCacheEntry = {
  key: string;
  canvas: HTMLCanvasElement;
  originX: number;
  originY: number;
  worldW: number;
  worldH: number;
};

let cachedNotebookSpread: SpreadCacheEntry | null = null;

/**
 * Offscreen-caches the static notebook spread (cover, spine, ribbon, page stacks,
 * paper grain, and rulings) so pan/zoom frames blit via a single GPU `drawImage`.
 */
export function drawCachedNotebookSpread(
  ctx: CanvasRenderingContext2D,
  pages: NotebookPageRenderSpec[],
  options: {
    coverColor?: string;
    singlePage: boolean;
    pageSide?: 'single' | 'left' | 'right';
    pageStart: number;
    totalPages: number;
    paperZoom: number;
    drawZoom: number;
    dpr: number;
    surfaceOnly?: boolean;
    paperTexture?: CanvasImageSource | null;
    renderZoomOverride?: number;
  },
): void {
  if (!pages.length) return;
  const {
    coverColor,
    singlePage,
    pageSide,
    pageStart,
    totalPages,
    paperZoom,
    drawZoom,
    dpr,
    surfaceOnly,
    paperTexture,
    renderZoomOverride,
  } = options;

  // Direct draw for page-turn snapshot captures or non-DOM test environments
  if (renderZoomOverride || typeof document === 'undefined') {
    if (!surfaceOnly && coverColor) {
      drawNotebookCoverAndSpine(ctx, pages, coverColor, singlePage, pageStart, totalPages, paperZoom);
    }
    for (const [index, page] of pages.entries()) {
      const side: 'single' | 'left' | 'right' = pageSide || (singlePage ? 'single' : index === 0 ? 'left' : 'right');
      const pageNumber = pageStart + index;
      if (!surfaceOnly && coverColor) {
        drawNotebookPageStack(ctx, page, side, paperZoom, pageNumber, totalPages);
      }
      drawNotebookSheetSurface(ctx, page, side, pageNumber, paperZoom, paperTexture, {
        showFolio: !!coverColor,
        drawZoom,
        renderZoomOverride,
      });
    }
    return;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pages) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x + p.width > maxX) maxX = p.x + p.width;
    if (p.y + p.height > maxY) maxY = p.y + p.height;
  }

  // Generous padding for cover board, drop shadow, headband, and bottom ribbon overhang
  const padL = surfaceOnly ? 8 : 54;
  const padR = surfaceOnly ? 8 : 54;
  const padT = surfaceOnly ? 8 : 44;
  const padB = surfaceOnly ? 8 : 78;
  const originX = minX - padL;
  const originY = minY - padT;
  const worldW = maxX - minX + padL + padR;
  const worldH = maxY - minY + padT + padB;

  // Quantize cache resolution to discrete buckets so smooth pinch-zoom never rebuilds every frame
  const targetScale = Math.min(2.25, Math.max(0.75, drawZoom * dpr));
  const scaleBucket = Math.round(targetScale * 2) / 2;
  const maxDim = 2048;
  const effectiveScale = Math.min(scaleBucket, maxDim / Math.max(1, worldW), maxDim / Math.max(1, worldH));
  const pixelW = Math.max(1, Math.round(worldW * effectiveScale));
  const pixelH = Math.max(1, Math.round(worldH * effectiveScale));

  const pagesSig = pages
    .map(p => `${p.x},${p.y},${p.width},${p.height},${p.paper},${p.paperColor},${p.ruleColor}`)
    .join('|');
  const key = `${effectiveScale.toFixed(3)}|${singlePage ? 1 : 0}|${pageSide || ''}|${pageStart}|${totalPages}|${coverColor || ''}|${surfaceOnly ? 1 : 0}|${pagesSig}`;

  if (!cachedNotebookSpread || cachedNotebookSpread.key !== key) {
    const offscreen = cachedNotebookSpread?.canvas || document.createElement('canvas');
    offscreen.width = pixelW;
    offscreen.height = pixelH;
    const octx = offscreen.getContext('2d');
    if (octx) {
      octx.setTransform(effectiveScale, 0, 0, effectiveScale, -originX * effectiveScale, -originY * effectiveScale);
      if (!surfaceOnly && coverColor) {
        drawNotebookCoverAndSpine(octx, pages, coverColor, singlePage, pageStart, totalPages, effectiveScale);
      }
      for (const [index, page] of pages.entries()) {
        const side: 'single' | 'left' | 'right' = pageSide || (singlePage ? 'single' : index === 0 ? 'left' : 'right');
        const pageNumber = pageStart + index;
        if (!surfaceOnly && coverColor) {
          drawNotebookPageStack(octx, page, side, effectiveScale, pageNumber, totalPages);
        }
        drawNotebookSheetSurface(octx, page, side, pageNumber, effectiveScale, paperTexture, {
          showFolio: !!coverColor,
          drawZoom: effectiveScale,
        });
      }
      cachedNotebookSpread = { key, canvas: offscreen, originX, originY, worldW, worldH };
    }
  }

  if (cachedNotebookSpread) {
    ctx.drawImage(
      cachedNotebookSpread.canvas,
      cachedNotebookSpread.originX,
      cachedNotebookSpread.originY,
      cachedNotebookSpread.worldW,
      cachedNotebookSpread.worldH,
    );
  }
}
