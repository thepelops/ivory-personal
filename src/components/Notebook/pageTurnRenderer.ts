import { isDarkColor } from './notebookPaperRenderer';
import {
  CAMERA_DISTANCE_FACTOR,
  DEFAULT_WIRE_PALETTE,
  PAPER_GRID_COLS,
  PAPER_GRID_ROWS,
  PAPER_SEGMENTS,
  PAPER_VERTEX_STRIDE,
  SPIRAL_VERTEX_STRIDE,
  buildProjectionMatrix,
  buildSpiralMesh,
  buildSubRectProjectionMatrix,
  createPaperMeshDescriptor,
  fillPaperMeshVertices,
  paperFacing,
  paperPoint,
  projectPaper,
  sceneBounds,
  turnPose,
  verticalStripRanges,
  type PaperMeshDescriptor,
  type PaperPoint,
  type RgbVec3,
  type SceneBounds,
  type TurnGeometry,
  type WirePalette,
} from './pageTurnGeometry';

export {
  CAMERA_DISTANCE_FACTOR,
  DEFAULT_WIRE_PALETTE,
  buildProjectionMatrix,
  buildSubRectProjectionMatrix,
  sceneBounds,
  type SceneBounds,
  type WirePalette,
};
import { PAGE_HEIGHT, PAGE_WIDTH } from './notebookModel';
import { BINDING_CENTERS, BINDING_HOLE_RX, BINDING_HOLE_RY, BINDING_Y } from './spiralGeometry';
import type { PageTurnTexture } from './pageTurnTexture';

export interface PaperScene extends TurnGeometry {
  front: PageTurnTexture;
  back: PageTurnTexture;
  stationary?: PageTurnTexture;
  paperColor?: string;
}

function parseCssColor(raw: string): RgbVec3 | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16) / 255,
        parseInt(hex[1] + hex[1], 16) / 255,
        parseInt(hex[2] + hex[2], 16) / 255,
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
      ];
    }
  }
  const rgbMatch = s.match(/rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)/i);
  if (rgbMatch) {
    return [
      Math.max(0, Math.min(1, Number(rgbMatch[1]) / 255)),
      Math.max(0, Math.min(1, Number(rgbMatch[2]) / 255)),
      Math.max(0, Math.min(1, Number(rgbMatch[3]) / 255)),
    ];
  }
  const srgbMatch = s.match(/color\(srgb\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/i);
  if (srgbMatch) {
    return [
      Math.max(0, Math.min(1, Number(srgbMatch[1]))),
      Math.max(0, Math.min(1, Number(srgbMatch[2]))),
      Math.max(0, Math.min(1, Number(srgbMatch[3]))),
    ];
  }
  return null;
}

let colorProbeCtx: CanvasRenderingContext2D | null | undefined;

function sampleCssColorViaCanvas(computed: string): RgbVec3 | null {
  if (typeof document === 'undefined') return null;
  if (colorProbeCtx === undefined) {
    try {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      colorProbeCtx = c.getContext('2d', { willReadFrequently: true });
    } catch {
      colorProbeCtx = null;
    }
  }
  const ctx = colorProbeCtx;
  if (!ctx) return null;
  try {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = computed;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    if (data[3] === 0) return null;
    return [data[0] / 255, data[1] / 255, data[2] / 255];
  } catch {
    return null;
  }
}

/** Resolves `--nb-wire-*` CSS tokens (including `color-mix` / `oklch` / `color(srgb ...)`) to RGB triplets. */
export function readWirePalette(host: HTMLElement | null): WirePalette {
  if (typeof document === 'undefined' || !host) return DEFAULT_WIRE_PALETTE;
  try {
    const scope = host.closest('.type-single, .notebook-open-book, .notebook-reader') ?? host;
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none;';
    scope.appendChild(probe);

    const resolve = (name: string, fallback: RgbVec3): RgbVec3 => {
      probe.style.color = '';
      probe.style.color = `var(${name})`;
      const computed = getComputedStyle(probe).color;
      if (!computed) return fallback;
      const sampled = sampleCssColorViaCanvas(computed);
      if (sampled) return sampled;
      return (computed !== 'rgb(0, 0, 0)' ? parseCssColor(computed) : null) ?? fallback;
    };

    const hi = resolve('--nb-wire-hi', DEFAULT_WIRE_PALETTE.hi);
    const mid = resolve('--nb-wire-mid', DEFAULT_WIRE_PALETTE.mid);
    const lo = resolve('--nb-wire-lo', DEFAULT_WIRE_PALETTE.lo);
    const outline = resolve('--nb-wire-outline', DEFAULT_WIRE_PALETTE.outline);
    const glint = resolve('--nb-wire-glint', DEFAULT_WIRE_PALETTE.glint);
    const shadow = resolve('--nb-wire-shadow', DEFAULT_WIRE_PALETTE.shadow);
    probe.remove();

    // If CSS tokens weren't defined in this scope, preserve brushed pewter sheen contrast.
    if (Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) < 0.08) {
      return DEFAULT_WIRE_PALETTE;
    }
    return { hi, mid, lo, outline, glint, shadow };
  } catch {
    return DEFAULT_WIRE_PALETTE;
  }
}

const PAPER_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;

uniform mat4 uProj;

out vec3 vPos;
out vec3 vNormal;
out vec2 vUv;

void main() {
  vPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  gl_Position = uProj * vec4(aPos, 1.0);
}
`;

const PAPER_FRAG_SRC = `#version 300 es
precision highp float;

in vec3 vPos;
in vec3 vNormal;
in vec2 vUv;

uniform sampler2D uFrontTex;
uniform sampler2D uBackTex;

uniform int uMode;          // 0 = stationary sheet, 1 = turning 32x16 sheet
uniform int uAxis;          // 0 = horizontal, 1 = vertical
uniform int uDirNext;       // 1 = next, 0 = previous
uniform int uIsSinglePage;  // 1 = single-page Wire-O spiral
uniform int uDarkPaper;     // 1 = dark paper stock

uniform vec2 uPageSize;     // (width, height)
uniform vec3 uPaperColor;
uniform float uLift;        // sin(pi * travel)
uniform float uAngle;       // 0..pi
uniform float uFoldProgress;// vertical: angle / pi (0 = flat front, 1 = 180° folded behind cover)
uniform float uBoundsTop;   // sceneBounds.y for soft upper-edge feathering
uniform float uTurnEdge;    // projected edge coord along active axis
uniform float uHingeCoord;  // hinge coord in page units (horizontal: -gutter/2, vertical: BINDING_Y scaled)
uniform float uBindingY;    // scaled BINDING_Y
uniform float uHoleRx;      // scaled BINDING_HOLE_RX
uniform float uHoleCenters[18];

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float paperGrain(vec2 uv) {
  float fine = valueNoise(uv * vec2(260.0, 360.0));
  float fiber = valueNoise(uv * vec2(72.0, 320.0) + vec2(11.3, 4.7));
  float cloud = valueNoise(uv * vec2(18.0, 26.0));
  return (fine * 0.5 + fiber * 0.32 + cloud * 0.18) - 0.5;
}

void main() {
  if (uMode == 0) {
    vec4 tex = texture(uFrontTex, vUv);
    if (tex.a < 0.1) discard;

    vec3 rgb = tex.rgb;
    float shadowAmt = 0.0;
    vec3 shadowColor = uDarkPaper == 1 ? vec3(0.0, 0.0, 0.0) : vec3(0.145, 0.098, 0.055);

    if (uAxis == 1) {
      // Vertical soft cast shadow sweeping beneath the lifting sheet.
      float reach = max(24.0, uTurnEdge + uPageSize.y * 0.19 * uLift);
      float yRatio = clamp(vPos.y / reach, 0.0, 1.0);
      float falloff = pow(1.0 - yRatio, 1.65);
      shadowAmt = falloff * uLift * (uDarkPaper == 1 ? 0.38 : 0.25);

      // Subtle contact occlusion pools below each punched Wire-O slot.
      if (vPos.y < uBindingY + 26.0) {
        float pool = 0.0;
        for (int i = 0; i < 18; i++) {
          float dx = (vPos.x - uHoleCenters[i]) / max(1.0, uHoleRx * 1.45);
          float dy = (vPos.y - (uBindingY + 8.0)) / max(1.0, uHoleRx * 1.15);
          float d2 = dx * dx + dy * dy;
          if (d2 < 1.0) pool = max(pool, 1.0 - d2);
        }
        shadowAmt = max(shadowAmt, pool * pool * uLift * (uDarkPaper == 1 ? 0.26 : 0.14));
      }
    } else {
      // Horizontal cast shadow anchored at the spine gutter extending to the curled free edge.
      float tail = uPageSize.x * 0.14 * uLift;
      if (uDirNext == 1) {
        float reach = max(uPageSize.x * 0.12, uTurnEdge + tail);
        float t = clamp(vPos.x / reach, 0.0, 1.0);
        shadowAmt = pow(1.0 - t, 2.0) * uLift * (uDarkPaper == 1 ? 0.28 : 0.15);
      } else {
        float startX = min(uPageSize.x * 0.88, uTurnEdge - tail);
        float span = max(12.0, uPageSize.x - startX);
        float t = clamp((uPageSize.x - vPos.x) / span, 0.0, 1.0);
        shadowAmt = pow(1.0 - t, 2.0) * uLift * (uDarkPaper == 1 ? 0.28 : 0.15);
      }
    }

    rgb = mix(rgb, shadowColor, clamp(shadowAmt, 0.0, 0.62));
    fragColor = vec4(rgb, tex.a);
    return;
  }

  // Turning 32x16 curved sheet
  bool isFront = gl_FrontFacing;
  vec2 frontUv = (uAxis == 0 && uDirNext == 0) ? vec2(1.0 - vUv.x, vUv.y) : vUv;
  vec2 backUv = (uAxis == 0 && uDirNext == 1) ? vec2(1.0 - vUv.x, vUv.y) : vUv;

  vec3 baseRgb;
  float alpha;

  if (isFront) {
    vec4 f = texture(uFrontTex, frontUv);
    baseRgb = f.rgb;
    alpha = f.a;
  } else if (uIsSinglePage == 1) {
    // Textured reverse side of a single-page Wire-O sheet with subtle paper fiber & faint ink bleed-through.
    vec4 holeSrc = texture(uBackTex, backUv);
    alpha = holeSrc.a;
    vec2 bleedUv = frontUv;
    vec4 bleed = texture(uFrontTex, bleedUv);
    float grain = paperGrain(vUv);
    vec3 warmBack = mix(uPaperColor, uDarkPaper == 1 ? vec3(0.08, 0.09, 0.10) : vec3(0.955, 0.935, 0.895), 0.18);
    warmBack += vec3(grain) * (uDarkPaper == 1 ? 0.048 : 0.036);
    float bleedAmt = uDarkPaper == 1 ? 0.04 : 0.06;
    baseRgb = mix(warmBack, bleed.rgb, bleedAmt * bleed.a);
  } else {
    vec4 b = texture(uBackTex, backUv);
    baseRgb = b.rgb;
    alpha = b.a;
  }

  if (alpha < 0.1) discard;

  // Vertical 180° fold behind the back cover: smooth alpha fade after fold > 0.72 plus soft upper-edge feathering
  // so the receding leaf never hard-clips at the top of the viewport.
  float verticalFoldAlpha = 1.0;
  if (uAxis == 1) {
    float foldFade = 1.0 - smoothstep(0.72, 0.96, uFoldProgress);
    float topFeather = smoothstep(uBoundsTop + 12.0, uBoundsTop + 96.0, vPos.y);
    verticalFoldAlpha = foldFade * topFeather;
    if (verticalFoldAlpha < 0.005) discard;
  }

  // Flat endpoints preserve exact live-canvas luminance without lighting shifts.
  if (uLift < 0.002) {
    fragColor = vec4(baseRgb, alpha * verticalFoldAlpha);
    return;
  }

  vec3 N = normalize(vNormal);
  if (!isFront) N = -N;

  vec3 L1 = normalize(vec3(-0.34, 0.42, 0.84));
  vec3 L2 = normalize(vec3(0.32, -0.30, 0.90));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L1 + V);

  float ndl1 = max(dot(N, L1), 0.0);
  float ndl2 = max(dot(N, L2), 0.0);
  float diffuse = uAxis == 1
    ? (0.72 + 0.28 * ndl1 + 0.10 * ndl2)
    : (0.78 + 0.22 * ndl1 + 0.08 * ndl2);

  // Soft hinge/spine ambient occlusion so the fold feels physically anchored.
  float sNorm = uAxis == 1 ? vUv.y : vUv.x;
  float hingeSpan = uAxis == 1 ? 0.14 : 0.09;
  float hingeStrength = uAxis == 1
    ? (uDarkPaper == 1 ? 0.24 : 0.13)
    : (uDarkPaper == 1 ? 0.16 : 0.085);
  float hingeAo = 1.0 - (1.0 - smoothstep(0.0, hingeSpan, sNorm)) * hingeStrength * uLift;

  // Subtle hole-collar occlusion around Wire-O slots on the moving vertical sheet.
  float slotAo = 1.0;
  if (uAxis == 1 && vUv.y < (uBindingY + 24.0) / max(1.0, uPageSize.y)) {
    float px = vUv.x * uPageSize.x;
    float py = vUv.y * uPageSize.y;
    float pool = 0.0;
    for (int i = 0; i < 18; i++) {
      float dx = (px - uHoleCenters[i]) / max(1.0, uHoleRx * 1.25);
      float dy = (py - uBindingY) / max(1.0, uHoleRx * 0.95);
      float d2 = dx * dx + dy * dy;
      if (d2 < 1.0) pool = max(pool, 1.0 - d2);
    }
    slotAo = 1.0 - pool * uLift * (uDarkPaper == 1 ? 0.28 : 0.14);
  }

  float lightMin = uAxis == 1 ? 0.62 : 0.72;
  float lightMax = uAxis == 1 ? 1.12 : 1.08;
  float light = mix(1.0, clamp(diffuse * hingeAo * slotAo, lightMin, lightMax), uLift * 0.92 + 0.08);
  vec3 litRgb = baseRgb * light;

  // Delicate matte paper specular crest moving along the cylindrical curve.
  float specPow = uDarkPaper == 1 ? 14.0 : 18.0;
  float specStrength = uAxis == 1
    ? (uDarkPaper == 1 ? 0.075 : 0.095)
    : (uDarkPaper == 1 ? 0.055 : 0.075);
  float spec = pow(max(dot(N, H), 0.0), specPow) * uLift * specStrength;
  vec3 sheenColor = uDarkPaper == 1 ? vec3(0.92, 0.94, 0.98) : vec3(1.0, 0.99, 0.96);
  litRgb += sheenColor * spec;

  // Subtle warm edge thickness glint along the free outer edge.
  float rim = smoothstep(0.985, 1.0, sNorm) * uLift * (uDarkPaper == 1 ? 0.09 : 0.16);
  litRgb = mix(litRgb, sheenColor, rim);

  // Faint shadow tint near grazing silhouette back-angle so the paper never reads flat.
  float edgeDarkStrength = uAxis == 1
    ? (uDarkPaper == 1 ? 0.18 : 0.09)
    : (uDarkPaper == 1 ? 0.12 : 0.06);
  float edgeDark = (1.0 - abs(dot(N, V))) * uLift * edgeDarkStrength;
  vec3 shadeTint = uDarkPaper == 1 ? vec3(0.0, 0.0, 0.0) : vec3(0.18, 0.13, 0.08);
  litRgb = mix(litRgb, shadeTint, edgeDark);

  fragColor = vec4(clamp(litRgb, 0.0, 1.0), alpha * verticalFoldAlpha);
}
`;

export const SPIRAL_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aArcT;
layout(location = 3) in float aSide;

uniform mat4 uProj;

out vec3 vNormal;
out float vArcT;
out float vSide;
out float vZ;
out float vPosY;

void main() {
  vNormal = aNormal;
  vArcT = aArcT;
  vSide = aSide;
  vZ = aPos.z;
  vPosY = aPos.y;
  gl_Position = uProj * vec4(aPos, 1.0);
}
`;

export const SPIRAL_FRAG_SRC = `#version 300 es
precision highp float;

in vec3 vNormal;
in float vArcT;
in float vSide;
in float vZ;
in float vPosY;

uniform vec3 uWireHi;
uniform vec3 uWireMid;
uniform vec3 uWireLo;
uniform vec3 uWireOutline;
uniform vec3 uWireGlint;
uniform vec3 uWireShadow;
uniform vec2 uArchBounds;

out vec4 fragColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 L1 = normalize(vec3(-0.34, 0.56, 0.75));
  vec3 L2 = normalize(vec3(0.45, -0.18, 0.87));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);

  // Rear arch recedes darker than the brushed front arch (matching rear vs front steel contrast).
  float frontBias = smoothstep(-8.0, 8.0, vZ);

  // Brushed satin steel cross-section gradient: lo -> mid -> narrow hi ridge -> subtle glint -> mid -> lo.
  float sideT = clamp(0.5 + 0.5 * vSide, 0.0, 1.0);
  float lightBand = 0.5 + 0.5 * dot(N, normalize(vec3(0.24, 0.58, 0.78)));
  float band = mix(sideT, lightBand, 0.35);

  vec3 frontMetal = mix(uWireLo, uWireMid, smoothstep(0.14, 0.34, band));
  float hiPeak = smoothstep(0.32, 0.44, band) * (1.0 - smoothstep(0.48, 0.60, band));
  frontMetal = mix(frontMetal, uWireHi, hiPeak * 0.88);
  float glintCore = smoothstep(0.44, 0.49, band) * (1.0 - smoothstep(0.50, 0.56, band));
  frontMetal = mix(frontMetal, uWireGlint, glintCore * 0.42);
  frontMetal = mix(frontMetal, uWireMid, smoothstep(0.54, 0.66, band) * (1.0 - smoothstep(0.68, 0.80, band)) * 0.65);
  frontMetal = mix(frontMetal, uWireLo, smoothstep(0.76, 0.95, band));

  float rearPeak = smoothstep(0.20, 0.52, band) * (1.0 - smoothstep(0.55, 0.92, band));
  vec3 rearMetal = mix(uWireLo, uWireMid, rearPeak * 0.75) * 0.72;
  vec3 base = mix(rearMetal, frontMetal, frontBias);

  // Vertical arch shading matching NotebookBinding.tsx wire-arch gradient.
  float archY = clamp((vPosY - uArchBounds.x) / max(1.0, uArchBounds.y - uArchBounds.x), 0.0, 1.0);
  float crownLift = (1.0 - smoothstep(0.0, 0.24, archY)) * mix(0.08, 0.22, frontBias);
  float lowerShade = smoothstep(0.48, 1.0, archY) * mix(0.42, 0.58, frontBias);
  base = mix(base, uWireShadow, lowerShade);

  // Ambient occlusion darkening where the wire dives into the punched slot collar.
  float entryAo = smoothstep(0.0, 0.16, vArcT) * smoothstep(1.0, 0.84, vArcT);
  base = mix(uWireShadow * 0.65, base, mix(0.42, 1.0, entryAo));

  // Energy-conserving specular glints (mix instead of additive to prevent blown-out white clipping).
  float spec1 = pow(max(dot(N, H1), 0.0), 48.0) * mix(0.10, 0.36, frontBias);
  float spec2 = pow(max(dot(N, H2), 0.0), 18.0) * 0.08;
  float glintAmt = clamp(spec1 + spec2 + crownLift * max(dot(N, V), 0.0), 0.0, 0.55);
  vec3 shaded = mix(base, uWireGlint, glintAmt);

  // Crisp dark brushed-steel outer contour matching SVG outline (3.9px vs 2.8px).
  float ndv = abs(dot(N, V));
  float outlineMask = smoothstep(0.26, 0.60, ndv);
  vec3 color = mix(uWireOutline, shaded, outlineMask);

  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

export const SPIRAL_SHADOW_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aArcT;
layout(location = 3) in float aSide;

uniform mat4 uProj;
uniform vec2 uShadowOffset;

out vec2 vPagePos;
out float vOrigZ;
out float vSide;
out float vArcT;

void main() {
  vec3 projected = vec3(aPos.x + uShadowOffset.x, aPos.y + uShadowOffset.y, 0.02);
  vPagePos = projected.xy;
  vOrigZ = aPos.z;
  vSide = aSide;
  vArcT = aArcT;
  gl_Position = uProj * vec4(projected, 1.0);
}
`;

export const SPIRAL_SHADOW_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vPagePos;
in float vOrigZ;
in float vSide;
in float vArcT;

uniform vec3 uWireShadow;
uniform int uDarkPaper;
uniform float uOpacity;
uniform float uBindingY;
uniform float uHoleRx;
uniform float uHoleRy;
uniform float uHoleCenters[18];

out vec4 fragColor;

void main() {
  if (vOrigZ <= 0.0 || vPagePos.y < 0.0 || uOpacity <= 0.005) discard;

  // Punch out the 18 binding holes so the shadow never paints over the empty slot interior.
  for (int i = 0; i < 18; i++) {
    float dx = (vPagePos.x - uHoleCenters[i]) / uHoleRx;
    float dy = (vPagePos.y - uBindingY) / uHoleRy;
    if (dx * dx + dy * dy < 1.0) discard;
  }

  float edgeSoft = 1.0 - smoothstep(0.55, 1.0, abs(vSide));
  float baseAlpha = uDarkPaper == 1 ? 0.42 : 0.28;
  float alpha = baseAlpha * edgeSoft * uOpacity;
  if (alpha < 0.005) discard;
  fragColor = vec4(uWireShadow, alpha);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 shader creation failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('WebGL2 program creation failed');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(info);
  }
  return program;
}

function createTextureFromCanvas(gl: WebGL2RenderingContext, source: HTMLCanvasElement): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error('WebGL2 texture creation failed');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  return tex;
}

/**
 * Persistent WebGL2 renderer for a single page turn.
 * Allocates shaders, VAOs, VBOs, and textures once; updates only the turning
 * mesh vertex buffer and lightweight uniforms each frame for locked 60 FPS.
 */
export class WebGLPaperTurnRenderer {
  private gl: WebGL2RenderingContext;
  private turn: PaperScene;
  private bounds: SceneBounds;
  private mesh: PaperMeshDescriptor;
  private proj = new Float32Array(16);
  private turningVerts: Float32Array;
  private scratchAlong: Float32Array;
  private scratchZ: Float32Array;
  private holeCenters: Float32Array;
  private paperColorRgb: RgbVec3;
  private darkPaper: boolean;
  private wirePalette: WirePalette;

  private paperProgram: WebGLProgram;
  private spiralProgram: WebGLProgram | null = null;
  private spiralShadowProgram: WebGLProgram | null = null;

  private paperVao: WebGLVertexArrayObject;
  private paperVbo: WebGLBuffer;
  private paperIbo: WebGLBuffer;

  private stationaryVao: WebGLVertexArrayObject | null = null;
  private stationaryVbo: WebGLBuffer | null = null;
  private stationaryIbo: WebGLBuffer | null = null;

  private spiralVao: WebGLVertexArrayObject | null = null;
  private spiralVbo: WebGLBuffer | null = null;
  private spiralIbo: WebGLBuffer | null = null;
  private spiralIndexCount = 0;

  private frontTex: WebGLTexture;
  private backTex: WebGLTexture;
  private stationaryTex: WebGLTexture | null = null;

  private uPaper: {
    proj: WebGLUniformLocation | null;
    frontTex: WebGLUniformLocation | null;
    backTex: WebGLUniformLocation | null;
    mode: WebGLUniformLocation | null;
    axis: WebGLUniformLocation | null;
    dirNext: WebGLUniformLocation | null;
    isSinglePage: WebGLUniformLocation | null;
    darkPaper: WebGLUniformLocation | null;
    pageSize: WebGLUniformLocation | null;
    paperColor: WebGLUniformLocation | null;
    lift: WebGLUniformLocation | null;
    angle: WebGLUniformLocation | null;
    foldProgress: WebGLUniformLocation | null;
    boundsTop: WebGLUniformLocation | null;
    turnEdge: WebGLUniformLocation | null;
    hingeCoord: WebGLUniformLocation | null;
    bindingY: WebGLUniformLocation | null;
    holeRx: WebGLUniformLocation | null;
    holeCenters: WebGLUniformLocation | null;
  };

  private uSpiral: {
    proj: WebGLUniformLocation | null;
    wireHi: WebGLUniformLocation | null;
    wireMid: WebGLUniformLocation | null;
    wireLo: WebGLUniformLocation | null;
    wireOutline: WebGLUniformLocation | null;
    wireGlint: WebGLUniformLocation | null;
    wireShadow: WebGLUniformLocation | null;
    archBounds: WebGLUniformLocation | null;
  } | null = null;

  private uSpiralShadow: {
    proj: WebGLUniformLocation | null;
    shadowOffset: WebGLUniformLocation | null;
    wireShadow: WebGLUniformLocation | null;
    darkPaper: WebGLUniformLocation | null;
    opacity: WebGLUniformLocation | null;
    bindingY: WebGLUniformLocation | null;
    holeRx: WebGLUniformLocation | null;
    holeRy: WebGLUniformLocation | null;
    holeCenters: WebGLUniformLocation | null;
  } | null = null;

  private disposed = false;

  constructor(gl: WebGL2RenderingContext, turn: PaperScene, bounds: SceneBounds, wirePalette: WirePalette) {
    this.gl = gl;
    this.turn = turn;
    this.bounds = bounds;
    this.wirePalette = wirePalette;
    this.darkPaper = isDarkColor(turn.paperColor);
    this.paperColorRgb = parseCssColor(turn.paperColor || '#FFFEFA') ?? (this.darkPaper ? [0.12, 0.13, 0.14] : [1.0, 0.996, 0.98]);

    const camDist = Math.max(turn.width, turn.height) * CAMERA_DISTANCE_FACTOR;
    buildProjectionMatrix(bounds, camDist, this.proj);

    this.mesh = createPaperMeshDescriptor(turn.axis, turn.direction);
    this.turningVerts = new Float32Array(this.mesh.vertexCount * PAPER_VERTEX_STRIDE);
    const maxStops = Math.max(this.mesh.uCount, this.mesh.vCount);
    this.scratchAlong = new Float32Array(maxStops);
    this.scratchZ = new Float32Array(maxStops);

    const scaleX = turn.width / PAGE_WIDTH;
    this.holeCenters = new Float32Array(18);
    for (let i = 0; i < 18; i++) this.holeCenters[i] = BINDING_CENTERS[i] * scaleX;

    // Upload canvas textures directly (zero PNG encode/decode!).
    this.frontTex = createTextureFromCanvas(gl, turn.front.source);
    this.backTex = createTextureFromCanvas(gl, turn.back.source);
    if (turn.stationary) {
      this.stationaryTex = createTextureFromCanvas(gl, turn.stationary.source);
    }

    // Compile paper/shadow shader.
    this.paperProgram = createProgram(gl, PAPER_VERT_SRC, PAPER_FRAG_SRC);
    this.uPaper = {
      proj: gl.getUniformLocation(this.paperProgram, 'uProj'),
      frontTex: gl.getUniformLocation(this.paperProgram, 'uFrontTex'),
      backTex: gl.getUniformLocation(this.paperProgram, 'uBackTex'),
      mode: gl.getUniformLocation(this.paperProgram, 'uMode'),
      axis: gl.getUniformLocation(this.paperProgram, 'uAxis'),
      dirNext: gl.getUniformLocation(this.paperProgram, 'uDirNext'),
      isSinglePage: gl.getUniformLocation(this.paperProgram, 'uIsSinglePage'),
      darkPaper: gl.getUniformLocation(this.paperProgram, 'uDarkPaper'),
      pageSize: gl.getUniformLocation(this.paperProgram, 'uPageSize'),
      paperColor: gl.getUniformLocation(this.paperProgram, 'uPaperColor'),
      lift: gl.getUniformLocation(this.paperProgram, 'uLift'),
      angle: gl.getUniformLocation(this.paperProgram, 'uAngle'),
      foldProgress: gl.getUniformLocation(this.paperProgram, 'uFoldProgress'),
      boundsTop: gl.getUniformLocation(this.paperProgram, 'uBoundsTop'),
      turnEdge: gl.getUniformLocation(this.paperProgram, 'uTurnEdge'),
      hingeCoord: gl.getUniformLocation(this.paperProgram, 'uHingeCoord'),
      bindingY: gl.getUniformLocation(this.paperProgram, 'uBindingY'),
      holeRx: gl.getUniformLocation(this.paperProgram, 'uHoleRx'),
      holeCenters: gl.getUniformLocation(this.paperProgram, 'uHoleCenters'),
    };

    // Set up dynamic turning 32×16 mesh VAO.
    const paperVao = gl.createVertexArray();
    const paperVbo = gl.createBuffer();
    const paperIbo = gl.createBuffer();
    if (!paperVao || !paperVbo || !paperIbo) throw new Error('WebGL2 buffer allocation failed');
    this.paperVao = paperVao;
    this.paperVbo = paperVbo;
    this.paperIbo = paperIbo;

    gl.bindVertexArray(this.paperVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.paperVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.turningVerts.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.paperIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.mesh.indices, gl.STATIC_DRAW);

    const strideBytes = PAPER_VERTEX_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, strideBytes, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, strideBytes, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, strideBytes, 24);

    // Set up static stationary quad at z = 0 if provided.
    if (this.stationaryTex) {
      const w = turn.width;
      const h = turn.height;
      const quadVerts = new Float32Array([
        0, h, 0,  0, 0, 1,  0, 1,
        w, h, 0,  0, 0, 1,  1, 1,
        w, 0, 0,  0, 0, 1,  1, 0,
        0, 0, 0,  0, 0, 1,  0, 0,
      ]);
      const quadIndices = new Uint16Array([0, 1, 2, 0, 2, 3]);
      this.stationaryVao = gl.createVertexArray();
      this.stationaryVbo = gl.createBuffer();
      this.stationaryIbo = gl.createBuffer();
      if (this.stationaryVao && this.stationaryVbo && this.stationaryIbo) {
        gl.bindVertexArray(this.stationaryVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.stationaryVbo);
        gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.stationaryIbo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, quadIndices, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, strideBytes, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, strideBytes, 12);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 2, gl.FLOAT, false, strideBytes, 24);
      }
    }

    // Set up 3D Wire-O spiral ring mesh in the exact same Z-buffer world (vertical mode only).
    if (turn.axis === 'vertical') {
      const spiral = buildSpiralMesh(turn.width, turn.height, {
        pageWidth: PAGE_WIDTH,
        pageHeight: PAGE_HEIGHT,
        bindingY: BINDING_Y,
        holeRx: BINDING_HOLE_RX,
        holeRy: BINDING_HOLE_RY,
        centers: BINDING_CENTERS,
      });
      this.spiralIndexCount = spiral.indexCount;
      this.spiralProgram = createProgram(gl, SPIRAL_VERT_SRC, SPIRAL_FRAG_SRC);
      this.uSpiral = {
        proj: gl.getUniformLocation(this.spiralProgram, 'uProj'),
        wireHi: gl.getUniformLocation(this.spiralProgram, 'uWireHi'),
        wireMid: gl.getUniformLocation(this.spiralProgram, 'uWireMid'),
        wireLo: gl.getUniformLocation(this.spiralProgram, 'uWireLo'),
        wireOutline: gl.getUniformLocation(this.spiralProgram, 'uWireOutline'),
        wireGlint: gl.getUniformLocation(this.spiralProgram, 'uWireGlint'),
        wireShadow: gl.getUniformLocation(this.spiralProgram, 'uWireShadow'),
        archBounds: gl.getUniformLocation(this.spiralProgram, 'uArchBounds'),
      };
      this.spiralShadowProgram = createProgram(gl, SPIRAL_SHADOW_VERT_SRC, SPIRAL_SHADOW_FRAG_SRC);
      this.uSpiralShadow = {
        proj: gl.getUniformLocation(this.spiralShadowProgram, 'uProj'),
        shadowOffset: gl.getUniformLocation(this.spiralShadowProgram, 'uShadowOffset'),
        wireShadow: gl.getUniformLocation(this.spiralShadowProgram, 'uWireShadow'),
        darkPaper: gl.getUniformLocation(this.spiralShadowProgram, 'uDarkPaper'),
        opacity: gl.getUniformLocation(this.spiralShadowProgram, 'uOpacity'),
        bindingY: gl.getUniformLocation(this.spiralShadowProgram, 'uBindingY'),
        holeRx: gl.getUniformLocation(this.spiralShadowProgram, 'uHoleRx'),
        holeRy: gl.getUniformLocation(this.spiralShadowProgram, 'uHoleRy'),
        holeCenters: gl.getUniformLocation(this.spiralShadowProgram, 'uHoleCenters'),
      };
      this.spiralVao = gl.createVertexArray();
      this.spiralVbo = gl.createBuffer();
      this.spiralIbo = gl.createBuffer();
      if (this.spiralVao && this.spiralVbo && this.spiralIbo) {
        const spiralStride = SPIRAL_VERTEX_STRIDE * 4;
        gl.bindVertexArray(this.spiralVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.spiralVbo);
        gl.bufferData(gl.ARRAY_BUFFER, spiral.vertices, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.spiralIbo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, spiral.indices, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, spiralStride, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, spiralStride, 12);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 1, gl.FLOAT, false, spiralStride, 24);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 1, gl.FLOAT, false, spiralStride, 28);
      }
    }

    gl.bindVertexArray(null);

    // One-time static GL state configuration.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE); // Both front and back faces are rendered via gl_FrontFacing!
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  render(progress: number) {
    if (this.disposed) return;
    const gl = this.gl;
    const turn = this.turn;
    const p = Math.max(0, Math.min(1, progress));
    const pose = turnPose(turn, p);
    const vertical = turn.axis === 'vertical';
    const scaleX = turn.width / PAGE_WIDTH;
    const scaleY = turn.height / PAGE_HEIGHT;

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Compute dynamic shadow edge from the turning sheet's live curvature.
    let turnEdge = 0;
    if (vertical) {
      const p1 = projectPaper(turn, paperPoint(turn, p, 0.5, 0.55));
      const p2 = projectPaper(turn, paperPoint(turn, p, 0.5, 1.0));
      turnEdge = Math.max(turn.height * 0.06, Math.min(turn.height, Math.max(p1.y, p2.y)));
    } else {
      const s0 = projectPaper(turn, paperPoint(turn, p, 0.45, 0.5)).x;
      const s1 = projectPaper(turn, paperPoint(turn, p, 1.0, 0.5)).x;
      turnEdge = turn.direction === 'next'
        ? Math.max(0, Math.min(turn.width, Math.max(s0, s1)))
        : Math.max(0, Math.min(turn.width, Math.min(s0, s1)));
    }

    // 1. Update turning 32×16 mesh vertices (only bufferSubData per frame).
    fillPaperMeshVertices(turn, p, this.mesh, this.turningVerts, this.scratchAlong, this.scratchZ);

    // 2. Shared paper shader setup.
    gl.useProgram(this.paperProgram);
    gl.uniformMatrix4fv(this.uPaper.proj, false, this.proj);
    gl.uniform1i(this.uPaper.axis, vertical ? 1 : 0);
    gl.uniform1i(this.uPaper.dirNext, turn.direction === 'next' ? 1 : 0);
    gl.uniform1i(this.uPaper.isSinglePage, vertical ? 1 : 0);
    gl.uniform1i(this.uPaper.darkPaper, this.darkPaper ? 1 : 0);
    gl.uniform2f(this.uPaper.pageSize, turn.width, turn.height);
    gl.uniform3f(this.uPaper.paperColor, this.paperColorRgb[0], this.paperColorRgb[1], this.paperColorRgb[2]);
    gl.uniform1f(this.uPaper.lift, pose.lift);
    gl.uniform1f(this.uPaper.angle, pose.angle);
    gl.uniform1f(this.uPaper.foldProgress, vertical ? pose.angle / Math.PI : 0);
    gl.uniform1f(this.uPaper.boundsTop, this.bounds.y);
    gl.uniform1f(this.uPaper.turnEdge, turnEdge);
    gl.uniform1f(this.uPaper.hingeCoord, vertical ? BINDING_Y * scaleY : -turn.gutter * 0.5);
    gl.uniform1f(this.uPaper.bindingY, BINDING_Y * scaleY);
    gl.uniform1f(this.uPaper.holeRx, BINDING_HOLE_RX * scaleX);
    gl.uniform1fv(this.uPaper.holeCenters, this.holeCenters);
    gl.uniform1i(this.uPaper.frontTex, 0);
    gl.uniform1i(this.uPaper.backTex, 1);

    // 3. Draw stationary page at z = 0 (writes depth, punched holes discarded!).
    if (this.stationaryTex && this.stationaryVao) {
      gl.uniform1i(this.uPaper.mode, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.stationaryTex);
      gl.bindVertexArray(this.stationaryVao);
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    // 4. Draw turning 32×16 curved leaf with real Z-buffer depth test.
    gl.uniform1i(this.uPaper.mode, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frontTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.backTex);
    gl.bindVertexArray(this.paperVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.paperVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.turningVerts);
    gl.drawElements(gl.TRIANGLES, this.mesh.indexCount, gl.UNSIGNED_SHORT, 0);

    // 5. Draw soft front-wire cast shadow onto paper, then 3D Wire-O spiral rings in the same Z-buffer world.
    if (vertical && p < 0.9999 && this.spiralProgram && this.spiralVao && this.uSpiral && this.spiralIndexCount > 0) {
      // Fade cast shadow smoothly as the leaf lifts off the front wire arc.
      const shadowOpacity = Math.max(0, 1 - Math.min(1, p / 0.25));
      if (shadowOpacity > 0.005 && this.spiralShadowProgram && this.uSpiralShadow) {
        gl.useProgram(this.spiralShadowProgram);
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.uniformMatrix4fv(this.uSpiralShadow.proj, false, this.proj);
        gl.uniform2f(this.uSpiralShadow.shadowOffset, 1.5 * scaleX, 3.0 * scaleY);
        gl.uniform3f(this.uSpiralShadow.wireShadow, this.wirePalette.shadow[0], this.wirePalette.shadow[1], this.wirePalette.shadow[2]);
        gl.uniform1i(this.uSpiralShadow.darkPaper, this.darkPaper ? 1 : 0);
        gl.uniform1f(this.uSpiralShadow.opacity, shadowOpacity);
        gl.uniform1f(this.uSpiralShadow.bindingY, BINDING_Y * scaleY);
        gl.uniform1f(this.uSpiralShadow.holeRx, BINDING_HOLE_RX * scaleX);
        gl.uniform1f(this.uSpiralShadow.holeRy, BINDING_HOLE_RY * scaleY);
        gl.uniform1fv(this.uSpiralShadow.holeCenters, this.holeCenters);
        gl.bindVertexArray(this.spiralVao);
        gl.drawElements(gl.TRIANGLES, this.spiralIndexCount, gl.UNSIGNED_SHORT, 0);
        gl.depthMask(true);
      }

      gl.disable(gl.BLEND);
      gl.useProgram(this.spiralProgram);
      gl.uniformMatrix4fv(this.uSpiral.proj, false, this.proj);
      gl.uniform3f(this.uSpiral.wireHi, this.wirePalette.hi[0], this.wirePalette.hi[1], this.wirePalette.hi[2]);
      gl.uniform3f(this.uSpiral.wireMid, this.wirePalette.mid[0], this.wirePalette.mid[1], this.wirePalette.mid[2]);
      gl.uniform3f(this.uSpiral.wireLo, this.wirePalette.lo[0], this.wirePalette.lo[1], this.wirePalette.lo[2]);
      gl.uniform3f(this.uSpiral.wireOutline, this.wirePalette.outline[0], this.wirePalette.outline[1], this.wirePalette.outline[2]);
      gl.uniform3f(this.uSpiral.wireGlint, this.wirePalette.glint[0], this.wirePalette.glint[1], this.wirePalette.glint[2]);
      gl.uniform3f(this.uSpiral.wireShadow, this.wirePalette.shadow[0], this.wirePalette.shadow[1], this.wirePalette.shadow[2]);
      gl.uniform2f(this.uSpiral.archBounds, -22 * scaleY, BINDING_Y * scaleY);
      gl.bindVertexArray(this.spiralVao);
      gl.drawElements(gl.TRIANGLES, this.spiralIndexCount, gl.UNSIGNED_SHORT, 0);
      gl.enable(gl.BLEND);
    }

    gl.bindVertexArray(null);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    gl.deleteTexture(this.frontTex);
    gl.deleteTexture(this.backTex);
    if (this.stationaryTex) gl.deleteTexture(this.stationaryTex);
    gl.deleteBuffer(this.paperVbo);
    gl.deleteBuffer(this.paperIbo);
    gl.deleteVertexArray(this.paperVao);
    if (this.stationaryVbo) gl.deleteBuffer(this.stationaryVbo);
    if (this.stationaryIbo) gl.deleteBuffer(this.stationaryIbo);
    if (this.stationaryVao) gl.deleteVertexArray(this.stationaryVao);
    if (this.spiralVbo) gl.deleteBuffer(this.spiralVbo);
    if (this.spiralIbo) gl.deleteBuffer(this.spiralIbo);
    if (this.spiralVao) gl.deleteVertexArray(this.spiralVao);
    gl.deleteProgram(this.paperProgram);
    if (this.spiralProgram) gl.deleteProgram(this.spiralProgram);
    if (this.spiralShadowProgram) gl.deleteProgram(this.spiralShadowProgram);
  }
}

/* ── Retained 2D mesh fallback helper (kept for backwards compatibility) ── */

type UV = { x: number; y: number };

function drawAffineTriangle(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  points: PaperPoint[],
  uv: UV[],
) {
  const [a, b, c] = points;
  const [s, t, r] = uv;
  const sx = t.x - s.x;
  const sy = t.y - s.y;
  const tx = r.x - s.x;
  const ty = r.y - s.y;
  const det = sx * ty - tx * sy;
  if (Math.abs(det) < 0.00001) return;
  const ax = b.x - a.x;
  const ay = b.y - a.y;
  const bx = c.x - a.x;
  const by = c.y - a.y;
  const m0 = (ax * ty - bx * sy) / det;
  const m1 = (ay * ty - by * sy) / det;
  const m2 = (bx * sx - ax * tx) / det;
  const m3 = (by * sx - ay * tx) / det;
  ctx.save();
  ctx.beginPath();
  const weights = [
    Math.hypot(b.x - c.x, b.y - c.y),
    Math.hypot(a.x - c.x, a.y - c.y),
    Math.hypot(a.x - b.x, a.y - b.y),
  ];
  const perimeter = weights[0] + weights[1] + weights[2];
  const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  if (area < 0.001) {
    ctx.restore();
    return;
  }
  const cx = (points[0].x * weights[0] + points[1].x * weights[1] + points[2].x * weights[2]) / perimeter;
  const cy = (points[0].y * weights[0] + points[1].y * weights[1] + points[2].y * weights[2]) / perimeter;
  const expansion = 1 + (0.6 * perimeter) / area;
  for (let i = 0; i < 3; i++) {
    const x = cx + (points[i].x - cx) * expansion;
    const y = cy + (points[i].y - cy) * expansion;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.clip();
  ctx.transform(m0, m1, m2, m3, a.x - m0 * s.x - m2 * s.y, a.y - m1 * s.x - m3 * s.y);
  ctx.drawImage(image, 0, 0);
  ctx.restore();
}

export function paintPaper(ctx: CanvasRenderingContext2D, turn: PaperScene, progress: number, density: number) {
  const bounds = sceneBounds(turn);
  const { lift } = turnPose(turn, progress);
  ctx.setTransform(density, 0, 0, density, -bounds.x * density, -bounds.y * density);
  ctx.clearRect(bounds.x, bounds.y, bounds.width, bounds.height);
  if (turn.stationary) ctx.drawImage(turn.stationary.source, 0, 0, turn.width, turn.height);
  if (progress === 0 || progress === 1) {
    const front = turn.axis === 'vertical' ? (turn.direction === 'next' ? progress === 0 : progress === 1) : progress === 0;
    if (turn.axis === 'vertical' && !front) return;
    const x = front ? 0 : turn.direction === 'next' ? -turn.width - turn.gutter : turn.width + turn.gutter;
    ctx.drawImage((front ? turn.front : turn.back).source, x, 0, turn.width, turn.height);
    return;
  }
  const vertical = turn.axis === 'vertical';
  const darkPaper = isDarkColor(turn.paperColor);
  const shadowRgb = darkPaper ? '0, 0, 0' : '36, 24, 14';
  const ranges: Array<[number, number]> = vertical
    ? verticalStripRanges(PAPER_SEGMENTS)
    : Array.from({ length: PAPER_SEGMENTS }, (_, i) => [i / PAPER_SEGMENTS, (i + 1) / PAPER_SEGMENTS]);
  const strips = ranges.map(([a, b]) => {
    const source: UV[] = vertical
      ? [{ x: 0, y: a }, { x: 1, y: a }, { x: 1, y: b }, { x: 0, y: b }]
      : [{ x: a, y: 0 }, { x: b, y: 0 }, { x: b, y: 1 }, { x: a, y: 1 }];
    const points = source.map(pt => projectPaper(turn, paperPoint(turn, progress, pt.x, pt.y)));
    return {
      points,
      source,
      front: paperFacing(turn, progress, (a + b) / 2) >= 0,
      depth: points.reduce((sum, pt) => sum + pt.z, 0) / 4,
    };
  }).sort((a, b) => a.depth - b.depth);

  for (const strip of strips) {
    const texture = strip.front ? turn.front : turn.back;
    const uv = strip.source.map(pt => ({
      x: (turn.axis === 'horizontal' && (strip.front ? turn.direction === 'previous' : turn.direction === 'next') ? 1 - pt.x : pt.x) * texture.width,
      y: pt.y * texture.height,
    }));
    drawAffineTriangle(ctx, texture.source, [strip.points[0], strip.points[1], strip.points[2]], [uv[0], uv[1], uv[2]]);
    drawAffineTriangle(ctx, texture.source, [strip.points[0], strip.points[2], strip.points[3]], [uv[0], uv[2], uv[3]]);
  }

  ctx.save();
  ctx.globalAlpha = lift * (darkPaper ? 0.16 : 0.08);
  ctx.fillStyle = `rgb(${shadowRgb})`;
  ctx.fillRect(0, 0, turn.width, turn.height);
  ctx.restore();
}

export { PAPER_GRID_COLS, PAPER_GRID_ROWS };
