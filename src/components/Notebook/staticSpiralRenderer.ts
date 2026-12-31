import { PAGE_HEIGHT, PAGE_WIDTH } from './notebookModel';
import {
  SPIRAL_VERTEX_STRIDE,
  buildSpiralMesh,
} from './pageTurnGeometry';
import {
  CAMERA_DISTANCE_FACTOR,
  SPIRAL_FRAG_SRC,
  SPIRAL_SHADOW_FRAG_SRC,
  SPIRAL_SHADOW_VERT_SRC,
  SPIRAL_VERT_SRC,
  buildSubRectProjectionMatrix,
  sceneBounds,
  type SceneBounds,
  type WirePalette,
} from './pageTurnRenderer';
import { BINDING_CENTERS, BINDING_HOLE_RX, BINDING_HOLE_RY, BINDING_Y } from './spiralGeometry';

const STRIP_TOP = -27;
const STRIP_HEIGHT = 53;
const MAX_OFFSCREEN_WIDTH = 2400;

const MASK_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;

uniform mat4 uProj;

out vec2 vPagePos;

void main() {
  vPagePos = aPos.xy;
  gl_Position = uProj * vec4(aPos, 1.0);
}
`;

const MASK_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vPagePos;

uniform float uBindingY;
uniform float uHoleRx;
uniform float uHoleRy;
uniform float uHoleCenters[18];

out vec4 fragColor;

void main() {
  for (int i = 0; i < 18; i++) {
    float dx = (vPagePos.x - uHoleCenters[i]) / uHoleRx;
    float dy = (vPagePos.y - uBindingY) / uHoleRy;
    if (dx * dx + dy * dy < 1.0) discard;
  }
  fragColor = vec4(0.0, 0.0, 0.0, 1.0);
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

/**
 * Lazy singleton offscreen WebGL2 renderer for the idle Wire-O binding strip.
 * Uses the exact same 3D spiral mesh, shaders, shadow pass, and perspective
 * frustum as `WebGLPaperTurnRenderer` — zero idle rAF loop, zero visual jump.
 */
class StaticSpiralWebGLRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private proj = new Float32Array(16);
  private holeCenters = new Float32Array(BINDING_CENTERS);

  private maskProgram: WebGLProgram;
  private maskVao: WebGLVertexArrayObject;
  private uMask: {
    proj: WebGLUniformLocation | null;
    bindingY: WebGLUniformLocation | null;
    holeRx: WebGLUniformLocation | null;
    holeRy: WebGLUniformLocation | null;
    holeCenters: WebGLUniformLocation | null;
  };

  private spiralProgram: WebGLProgram;
  private spiralShadowProgram: WebGLProgram;
  private spiralVao: WebGLVertexArrayObject;
  private spiralIndexCount: number;

  private uSpiral: {
    proj: WebGLUniformLocation | null;
    wireHi: WebGLUniformLocation | null;
    wireMid: WebGLUniformLocation | null;
    wireLo: WebGLUniformLocation | null;
    wireOutline: WebGLUniformLocation | null;
    wireGlint: WebGLUniformLocation | null;
    wireShadow: WebGLUniformLocation | null;
    archBounds: WebGLUniformLocation | null;
  };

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
  };

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_WIDTH;
    canvas.height = STRIP_HEIGHT;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      depth: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.canvas = canvas;
    this.gl = gl;

    const fullBounds = sceneBounds({
      axis: 'vertical',
      direction: 'next',
      width: PAGE_WIDTH,
      height: PAGE_HEIGHT,
      gutter: 0,
    });
    const stripRect: SceneBounds = {
      x: 0,
      y: STRIP_TOP,
      width: PAGE_WIDTH,
      height: STRIP_HEIGHT,
    };
    const camDist = Math.max(PAGE_WIDTH, PAGE_HEIGHT) * CAMERA_DISTANCE_FACTOR;
    buildSubRectProjectionMatrix(fullBounds, stripRect, camDist, this.proj);

    // Depth-only paper occluder covering y in [0, 26] at z = 0 with the 18 holes discarded.
    this.maskProgram = createProgram(gl, MASK_VERT_SRC, MASK_FRAG_SRC);
    this.uMask = {
      proj: gl.getUniformLocation(this.maskProgram, 'uProj'),
      bindingY: gl.getUniformLocation(this.maskProgram, 'uBindingY'),
      holeRx: gl.getUniformLocation(this.maskProgram, 'uHoleRx'),
      holeRy: gl.getUniformLocation(this.maskProgram, 'uHoleRy'),
      holeCenters: gl.getUniformLocation(this.maskProgram, 'uHoleCenters'),
    };
    const maskVao = gl.createVertexArray();
    const maskVbo = gl.createBuffer();
    const maskIbo = gl.createBuffer();
    if (!maskVao || !maskVbo || !maskIbo) throw new Error('WebGL2 mask buffer allocation failed');
    this.maskVao = maskVao;
    const maskVerts = new Float32Array([
      0, 26, 0,
      PAGE_WIDTH, 26, 0,
      PAGE_WIDTH, 0, 0,
      0, 0, 0,
    ]);
    const maskIndices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    gl.bindVertexArray(this.maskVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, maskVbo);
    gl.bufferData(gl.ARRAY_BUFFER, maskVerts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, maskIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, maskIndices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);

    // Shared 3D Wire-O mesh & shaders.
    const spiral = buildSpiralMesh(PAGE_WIDTH, PAGE_HEIGHT, {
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

    const spiralVao = gl.createVertexArray();
    const spiralVbo = gl.createBuffer();
    const spiralIbo = gl.createBuffer();
    if (!spiralVao || !spiralVbo || !spiralIbo) throw new Error('WebGL2 spiral buffer allocation failed');
    this.spiralVao = spiralVao;
    const spiralStride = SPIRAL_VERTEX_STRIDE * 4;
    gl.bindVertexArray(this.spiralVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, spiralVbo);
    gl.bufferData(gl.ARRAY_BUFFER, spiral.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, spiralIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, spiral.indices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, spiralStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, spiralStride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, spiralStride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, spiralStride, 28);
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  isLost(): boolean {
    return this.gl.isContextLost();
  }

  renderTo(
    target: HTMLCanvasElement,
    cssWidth: number,
    cssHeight: number,
    dpr: number,
    palette: WirePalette,
    darkPaper: boolean,
  ): boolean {
    const gl = this.gl;
    if (gl.isContextLost()) return false;

    const w = Math.min(MAX_OFFSCREEN_WIDTH, Math.max(1, Math.round(cssWidth * dpr)));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Pass 1: Depth-only paper mask at z = 0 (punched holes discarded so rear arch shows inside slots).
    gl.useProgram(this.maskProgram);
    gl.colorMask(false, false, false, false);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.uniformMatrix4fv(this.uMask.proj, false, this.proj);
    gl.uniform1f(this.uMask.bindingY, BINDING_Y);
    gl.uniform1f(this.uMask.holeRx, BINDING_HOLE_RX);
    gl.uniform1f(this.uMask.holeRy, BINDING_HOLE_RY);
    gl.uniform1fv(this.uMask.holeCenters, this.holeCenters);
    gl.bindVertexArray(this.maskVao);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);

    // Pass 2: Soft front-wire cast shadow onto paper surface (outside punched holes).
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.useProgram(this.spiralShadowProgram);
    gl.uniformMatrix4fv(this.uSpiralShadow.proj, false, this.proj);
    gl.uniform2f(this.uSpiralShadow.shadowOffset, 1.5, 3.0);
    gl.uniform3f(this.uSpiralShadow.wireShadow, palette.shadow[0], palette.shadow[1], palette.shadow[2]);
    gl.uniform1i(this.uSpiralShadow.darkPaper, darkPaper ? 1 : 0);
    gl.uniform1f(this.uSpiralShadow.opacity, 1.0);
    gl.uniform1f(this.uSpiralShadow.bindingY, BINDING_Y);
    gl.uniform1f(this.uSpiralShadow.holeRx, BINDING_HOLE_RX);
    gl.uniform1f(this.uSpiralShadow.holeRy, BINDING_HOLE_RY);
    gl.uniform1fv(this.uSpiralShadow.holeCenters, this.holeCenters);
    gl.bindVertexArray(this.spiralVao);
    gl.drawElements(gl.TRIANGLES, this.spiralIndexCount, gl.UNSIGNED_SHORT, 0);

    // Pass 3: Identical 3D Wire-O spiral rings with Z-buffer occlusion against the paper mask.
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(this.spiralProgram);
    gl.uniformMatrix4fv(this.uSpiral.proj, false, this.proj);
    gl.uniform3f(this.uSpiral.wireHi, palette.hi[0], palette.hi[1], palette.hi[2]);
    gl.uniform3f(this.uSpiral.wireMid, palette.mid[0], palette.mid[1], palette.mid[2]);
    gl.uniform3f(this.uSpiral.wireLo, palette.lo[0], palette.lo[1], palette.lo[2]);
    gl.uniform3f(this.uSpiral.wireOutline, palette.outline[0], palette.outline[1], palette.outline[2]);
    gl.uniform3f(this.uSpiral.wireGlint, palette.glint[0], palette.glint[1], palette.glint[2]);
    gl.uniform3f(this.uSpiral.wireShadow, palette.shadow[0], palette.shadow[1], palette.shadow[2]);
    gl.uniform2f(this.uSpiral.archBounds, -22, BINDING_Y);
    gl.bindVertexArray(this.spiralVao);
    gl.drawElements(gl.TRIANGLES, this.spiralIndexCount, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);

    if (target.width !== w || target.height !== h) {
      target.width = w;
      target.height = h;
    }
    const ctx2d = target.getContext('2d');
    if (!ctx2d) return false;
    ctx2d.clearRect(0, 0, w, h);
    ctx2d.drawImage(this.canvas, 0, 0, w, h);
    return true;
  }
}

let sharedRenderer: StaticSpiralWebGLRenderer | null | undefined;

function getSharedRenderer(): StaticSpiralWebGLRenderer | null {
  if (sharedRenderer && sharedRenderer.isLost()) {
    sharedRenderer = null;
  }
  if (sharedRenderer === undefined || sharedRenderer === null) {
    try {
      sharedRenderer = new StaticSpiralWebGLRenderer();
    } catch {
      sharedRenderer = null;
    }
  }
  return sharedRenderer;
}

export function isStaticSpiralReady(): boolean {
  return Boolean(sharedRenderer && !sharedRenderer.isLost());
}

export function renderStaticSpiralToCanvas(
  target: HTMLCanvasElement,
  params: {
    cssWidth: number;
    cssHeight: number;
    dpr: number;
    palette: WirePalette;
    darkPaper: boolean;
  },
): boolean {
  const renderer = getSharedRenderer();
  if (!renderer) return false;
  try {
    return renderer.renderTo(
      target,
      params.cssWidth,
      params.cssHeight,
      params.dpr,
      params.palette,
      params.darkPaper,
    );
  } catch {
    return false;
  }
}
