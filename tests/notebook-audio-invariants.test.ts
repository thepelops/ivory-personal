import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CAMERA_DISTANCE_FACTOR,
  DEFAULT_WIRE_PALETTE,
  buildProjectionMatrix,
  buildSubRectProjectionMatrix,
  paperPoint,
  sceneBounds,
  turnPose,
} from '../src/components/Notebook/pageTurnGeometry.ts';

test('page-turn geometry pins horizontal and vertical hinges across progress', () => {
  const vertical = { axis: 'vertical' as const, direction: 'next' as const, width: 595, height: 842, gutter: 0 };
  const vStart = turnPose(vertical, 0);
  const vEnd = turnPose(vertical, 1);
  assert.equal(vStart.angle, 0);
  assert.equal(vEnd.angle, Math.PI);
  const vHingeMid = paperPoint(vertical, 0.5, 0.5, 14 / 842);
  assert.ok(Math.abs(vHingeMid.y - 14) < 0.001, `vertical hinge drifted: ${vHingeMid.y}`);
  assert.ok(Math.abs(vHingeMid.z) < 0.001, `vertical hinge lifted: ${vHingeMid.z}`);

  const horizontal = { axis: 'horizontal' as const, direction: 'next' as const, width: 595, height: 842, gutter: 34 };
  const hHingeMid = paperPoint(horizontal, 0.5, (-34 / 2) / 595, 0.5);
  assert.ok(Math.abs(hHingeMid.x - (-17)) < 0.001, `horizontal hinge drifted: ${hHingeMid.x}`);
  assert.ok(Math.abs(hHingeMid.z) < 0.001, `horizontal hinge lifted: ${hHingeMid.z}`);
});

test('buildSubRectProjectionMatrix matches full scene projection to sub-pixel precision', () => {
  const fullBounds = sceneBounds({ axis: 'vertical', direction: 'next', width: 595, height: 842, gutter: 0 });
  const stripRect = { x: 0, y: -27, width: 595, height: 53 };
  const camDist = Math.max(595, 842) * CAMERA_DISTANCE_FACTOR;

  const fullProj = new Float32Array(16);
  const subProj = new Float32Array(16);
  buildProjectionMatrix(fullBounds, camDist, fullProj);
  buildSubRectProjectionMatrix(fullBounds, stripRect, camDist, subProj);

  const projectToScreen = (m: Float32Array, rect: typeof fullBounds, x: number, y: number, z: number) => {
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    return {
      sx: rect.x + (ndcX + 1) * 0.5 * rect.width,
      sy: rect.y + (1 - ndcY) * 0.5 * rect.height,
    };
  };

  const samples: Array<[number, number, number]> = [
    [34, -22, 0],
    [297.5, 14, 0],
    [297.5, -4, 16.5],
    [297.5, -4, -16.5],
    [561, 14, 6],
    [120, 0, 12],
  ];
  for (const [x, y, z] of samples) {
    const a = projectToScreen(fullProj, fullBounds, x, y, z);
    const b = projectToScreen(subProj, stripRect, x, y, z);
    assert.ok(Math.abs(a.sx - b.sx) < 1e-4, `X mismatch at (${x},${y},${z}): ${a.sx} vs ${b.sx}`);
    assert.ok(Math.abs(a.sy - b.sy) < 1e-4, `Y mismatch at (${x},${y},${z}): ${a.sy} vs ${b.sy}`);
  }

  // Default wire palette must preserve brushed steel contrast and carry a darker shadow tone.
  const contrast = Math.hypot(
    DEFAULT_WIRE_PALETTE.hi[0] - DEFAULT_WIRE_PALETTE.lo[0],
    DEFAULT_WIRE_PALETTE.hi[1] - DEFAULT_WIRE_PALETTE.lo[1],
    DEFAULT_WIRE_PALETTE.hi[2] - DEFAULT_WIRE_PALETTE.lo[2],
  );
  assert.ok(contrast > 0.5, `Expected strong metallic contrast, got ${contrast}`);
  assert.ok(DEFAULT_WIRE_PALETTE.shadow[0] < DEFAULT_WIRE_PALETTE.outline[0]);
});

test('notebook architecture constants, z-index layers, and animation policy remain intact', () => {
  const model = readFileSync('src/components/Notebook/notebookModel.ts', 'utf8');
  assert.match(model, /PAGE_WIDTH\s*=\s*595/);
  assert.match(model, /PAGE_HEIGHT\s*=\s*842/);
  assert.match(model, /PAGE_GUTTER\s*=\s*4/);
  assert.match(model, /PAGE_OFFSET\s*=\s*PAGE_WIDTH\s*\+\s*PAGE_GUTTER/);

  const spiral = readFileSync('src/components/Notebook/spiralGeometry.ts', 'utf8');
  assert.match(spiral, /BINDING_Y\s*=\s*14/);
  assert.match(spiral, /BINDING_HOLE_RX\s*=\s*7/);
  assert.match(spiral, /BINDING_HOLE_RY\s*=\s*4/);
  assert.match(spiral, /BINDING_SLOT_COUNT\s*=\s*18/);
  assert.match(spiral, /BINDING_EDGE_INSET\s*=\s*34/);

  const css = readFileSync('src/components/Notebook/notebook.css', 'utf8');
  const zIndexOf = (selector: string) => {
    const match = css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{]*\\{[^}]*z-index:\\s*(\\d+)`));
    assert.ok(match, `Missing z-index for ${selector}`);
    return Number(match[1]);
  };
  assert.equal(zIndexOf('.notebook-page-text-layer'), 15);
  assert.equal(zIndexOf('.notebook-binding-rear'), 18);
  assert.equal(zIndexOf('.notebook-turn-scene'), 25);
  assert.equal(zIndexOf('.notebook-binding-front'), 35);
  assert.equal(zIndexOf('.notebook-open-book .canvas-controls'), 40);
  assert.equal(zIndexOf('.notebook-input-shield'), 75);
  assert.equal(zIndexOf('.notebook-riffle-stage'), 28);

  // Riffle animation obeys both the notebook toggle and OS prefers-reduced-motion.
  assert.match(css, /\.notebook-open-book\[data-page-turn-motion="off"\]\s+\.notebook-riffle-leaf/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.notebook-riffle-leaf/);

  const reader = readFileSync('src/components/Notebook/NotebookReader.tsx', 'utf8');
  assert.match(reader, /const pageTurnAnimation = notebook\.notebookPageTurnAnimation \?\? true;/);
  assert.match(reader, /const effectivePageTurnAnimation = pageTurnAnimation && !reducedMotion;/);

  const canvas = readFileSync('src/components/Canvas/InfiniteCanvas.tsx', 'utf8');
  assert.match(canvas, /updateCallbacksRef\.current\.onUpdateViewport\(next\);/);
  assert.match(canvas, /getViewport:\s*\(\)\s*=>\s*\(\{\s*\.\.\.viewportRef\.current\s*\}\)/);
});

test('soundEngine softens page turn via cached Web Audio graph, limiter, filter, and soft ramps', async () => {
  const events: string[] = [];
  const gainCalls: Array<{ method: string; value: number; time: number }> = [];
  const playbackRates: number[] = [];
  const filters: Array<{ type: string; frequency: number }> = [];
  let compressorCount = 0;
  let closedCount = 0;
  let fetchCount = 0;
  let decodeCount = 0;

  const makeParam = (initial = 0, record = false) => ({
    value: initial,
    setValueAtTime(value: number, time: number) {
      this.value = value;
      if (record) gainCalls.push({ method: 'set', value, time });
    },
    linearRampToValueAtTime(value: number, time: number) {
      this.value = value;
      if (record) gainCalls.push({ method: 'linear', value, time });
    },
    exponentialRampToValueAtTime(value: number, time: number) {
      this.value = value;
      if (record) gainCalls.push({ method: 'exp', value, time });
    },
    cancelScheduledValues() {},
  });

  const makeNode = (extra: Record<string, unknown> = {}) => ({
    connect() { return this; },
    disconnect() {},
    ...extra,
  });

  class MockAudioContext {
    state: AudioContextState = 'suspended';
    currentTime = 1.0;
    sampleRate = 48000;
    destination = makeNode();
    async resume() {
      events.push('resume');
      this.state = 'running';
    }
    async close() {
      closedCount += 1;
      this.state = 'closed';
    }
    async decodeAudioData() {
      decodeCount += 1;
      return { duration: 1.224, sampleRate: 48000, length: 48000, numberOfChannels: 2 } as unknown as AudioBuffer;
    }
    createDynamicsCompressor() {
      compressorCount += 1;
      return makeNode({
        threshold: makeParam(-24),
        knee: makeParam(18),
        ratio: makeParam(10),
        attack: makeParam(0.004),
        release: makeParam(0.14),
      });
    }
    createBiquadFilter() {
      const node = {
        type: 'lowpass',
        frequency: makeParam(3400),
        Q: makeParam(0.7),
        connect() {
          filters.push({ type: node.type, frequency: node.frequency.value });
          return this;
        },
        disconnect() {},
      };
      return node;
    }
    createGain() {
      return makeNode({ gain: makeParam(1, true) });
    }
    createBuffer(_ch: number, length: number) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      const playbackRate = makeParam(1);
      return makeNode({
        buffer: null,
        playbackRate,
        onended: null as null | (() => void),
        start() {
          playbackRates.push(playbackRate.value);
          events.push('source.start');
        },
        stop() {
          events.push('source.stop');
        },
      });
    }
    createOscillator() {
      return makeNode({
        type: 'sine',
        frequency: makeParam(440),
        onended: null as null | (() => void),
        start() { events.push('osc.start'); },
        stop() { events.push('osc.stop'); },
      });
    }
  }

  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;
  (globalThis as { window?: unknown }).window = { AudioContext: MockAudioContext };
  globalThis.fetch = (async () => {
    fetchCount += 1;
    return {
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    } as Response;
  }) as typeof fetch;

  try {
    const { soundEngine } = await import('../src/utils/soundEngine.ts');
    soundEngine.setUiSoundsEnabled(true);

    await soundEngine.playPageTurn(0.78);
    await soundEngine.playPageTurn(0.86);

    assert.equal(fetchCount, 1, 'page-turn MP3 should be fetched once and cached');
    assert.equal(decodeCount, 1, 'page-turn MP3 should be decoded once and cached');
    assert.ok(compressorCount >= 2, 'master + local limiter DynamicsCompressorNode required');
    assert.ok(filters.some(f => f.type === 'lowpass' && f.frequency <= 4200), 'lowpass filter required');
    assert.equal(closedCount, 0, 'AudioContext must remain alive while UI sounds are enabled');
    assert.ok(playbackRates.length === 2);
    for (const rate of playbackRates) {
      assert.ok(rate >= 0.92 && rate <= 1.22, `playbackRate out of clamped safe range: ${rate}`);
    }
    assert.ok(gainCalls.some(c => c.method === 'set' && c.value <= 0.001), 'must start from near-zero gain');
    assert.ok(gainCalls.some(c => c.method === 'linear' && c.value > 0.05), 'must ramp in smoothly');
    assert.ok(gainCalls.some(c => c.method === 'exp' && c.value <= 0.001), 'must fade out smoothly');

    gainCalls.length = 0;
    soundEngine.playActionChime('high');
    assert.equal(gainCalls[0]?.method, 'set');
    assert.ok(gainCalls[0]?.value <= 0.001, 'UI chime must not jump instantaneously to peak gain');
    assert.equal(gainCalls[1]?.method, 'linear');

    soundEngine.playPageRiffle(6, 0.42);
    assert.ok(filters.some(f => f.type === 'lowpass' && f.frequency <= 3000), 'riffle should apply lowpass smoothing');

    soundEngine.setUiSoundsEnabled(false);
    assert.equal(closedCount, 1, 'disabling UI sounds should close AudioContext');
  } finally {
    (globalThis as { window?: unknown }).window = origWindow;
    globalThis.fetch = origFetch;
  }
});
