import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePdfRenderPlan,
  computeVisiblePageCrop,
  isPdfQualityMode,
  PDF_HEAVY_INK_ELEMENTS,
  PDF_LARGE_DOC_PAGES,
} from '../src/components/Canvas/pdfQuality.ts';

test('isPdfQualityMode validates only supported modes', () => {
  assert.equal(isPdfQualityMode('balanced'), true);
  assert.equal(isPdfQualityMode('high'), true);
  assert.equal(isPdfQualityMode('raw'), true);
  assert.equal(isPdfQualityMode('auto'), false);
  assert.equal(isPdfQualityMode(null), false);
});

test('balanced and high modes never request viewport tiles', () => {
  for (const quality of ['balanced', 'high'] as const) {
    const plan = computePdfRenderPlan({
      quality,
      pdfStudyMode: true,
      pdfMode: 'study',
      pageCount: 20,
      spread: false,
      isCompact: false,
      dpr: 2,
      viewportZoom: 3,
      pdfWorldScale: 1.2,
    });
    assert.equal(plan.shouldRequestTile, false);
    assert.ok(plan.neighborScale <= plan.activeBaseScale);
  }
});

test('raw mode requests viewport tile when zoomed beyond base bitmap', () => {
  const fit = computePdfRenderPlan({
    quality: 'raw',
    pdfStudyMode: true,
    pdfMode: 'reading',
    pageCount: 20,
    spread: false,
    isCompact: false,
    dpr: 1,
    viewportZoom: 1,
    pdfWorldScale: 1.2,
  });
  assert.equal(fit.shouldRequestTile, false);

  const zoomed = computePdfRenderPlan({
    quality: 'raw',
    pdfStudyMode: true,
    pdfMode: 'study',
    pageCount: 20,
    spread: false,
    isCompact: false,
    dpr: 2,
    viewportZoom: 2.5,
    pdfWorldScale: 1.2,
  });
  assert.equal(zoomed.shouldRequestTile, true);
  assert.ok(zoomed.tileTargetScale > zoomed.activeBaseScale);
  assert.ok(zoomed.tileTargetScale <= 8.0);
  assert.ok(zoomed.neighborScale <= 1.5);
});

test('large PDF and heavy ink guards narrow prefetch and extend ink cooldown', () => {
  const desktopLarge = computePdfRenderPlan({
    quality: 'raw',
    pdfStudyMode: true,
    pdfMode: 'study',
    pageCount: PDF_LARGE_DOC_PAGES + 100,
    spread: false,
    isCompact: false,
    dpr: 2,
    viewportZoom: 2.5,
    pdfWorldScale: 1.2,
    activePageInkCount: PDF_HEAVY_INK_ELEMENTS + 10,
  });
  assert.equal(desktopLarge.largeDocGuard, true);
  assert.equal(desktopLarge.heavyInkGuard, true);
  assert.equal(desktopLarge.neighborRadius, 1);
  assert.equal(desktopLarge.inkCooldownMs, 1300);
  assert.equal(desktopLarge.tileOverscanRatio, 0.08);

  const mobileLarge = computePdfRenderPlan({
    quality: 'raw',
    pdfStudyMode: true,
    pdfMode: 'study',
    pageCount: PDF_LARGE_DOC_PAGES + 50,
    spread: false,
    isCompact: true,
    dpr: 2,
    viewportZoom: 2.5,
    pdfWorldScale: 1.2,
  });
  assert.equal(mobileLarge.neighborRadius, 0);
  assert.equal(mobileLarge.fullCacheBytes, 64 * 1024 * 1024);
});

test('spread mode caps raw base scale more tightly to protect memory', () => {
  const single = computePdfRenderPlan({
    quality: 'raw',
    pdfStudyMode: true,
    pdfMode: 'study',
    pageCount: 10,
    spread: false,
    isCompact: false,
    dpr: 2,
    viewportZoom: 2.5,
    pdfWorldScale: 1.2,
  });
  const spread = computePdfRenderPlan({
    quality: 'raw',
    pdfStudyMode: true,
    pdfMode: 'study',
    pageCount: 10,
    spread: true,
    isCompact: false,
    dpr: 2,
    viewportZoom: 2.5,
    pdfWorldScale: 1.2,
  });
  assert.ok(spread.activeBaseScale < single.activeBaseScale);
  assert.equal(spread.neighborRadius, 1);
});

test('computeVisiblePageCrop handles offscreen, full, and zoomed corner rects', () => {
  const pageBox = { x: 100, y: 200, width: 600, height: 800 };
  const offscreen = computeVisiblePageCrop(pageBox, { panX: -5000, panY: 0, zoom: 1 }, 800, 600);
  assert.equal(offscreen, null);

  const full = computeVisiblePageCrop(pageBox, { panX: 0, panY: 0, zoom: 0.5 }, 1000, 1000, 0.14);
  assert.deepEqual(full, { rx: 0, ry: 0, rw: 1, rh: 1 });

  // Zoomed 2x showing top-left region of the page.
  const corner = computeVisiblePageCrop(pageBox, { panX: -200, panY: -400, zoom: 2 }, 400, 400, 0.1);
  assert.ok(corner);
  assert.equal(corner.rx, 0);
  assert.equal(corner.ry, 0);
  assert.ok(corner.rw > 0.3 && corner.rw < 0.5);
  assert.ok(corner.rh > 0.2 && corner.rh < 0.4);
});
