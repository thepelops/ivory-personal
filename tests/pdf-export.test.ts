import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import {
  canvasToPdfPoint,
  computePdfPageLayouts,
  exportAnnotatedPdfBytes,
} from '../src/components/Canvas/pdfExport.ts';
import type { CanvasElement, Note } from '../src/types/note.ts';

test('computePdfPageLayouts centers narrower pages and applies scaled gap', () => {
  const meta: NonNullable<Note['localPdfs']>[number] = {
    id: 'pdf-1',
    name: 'sample.pdf',
    pageCount: 2,
    addedAt: 1,
    width: 600,
    height: 800,
    pageDimensions: [
      { width: 400, height: 600 },
      { width: 600, height: 800 },
    ],
    scale: 1.2,
    x: 10,
    y: 20,
  };
  const { layouts, scale } = computePdfPageLayouts(meta);
  assert.equal(scale, 1.2);
  assert.equal(layouts.length, 2);
  assert.equal(layouts[0].x, 10 + ((600 - 400) * 1.2) / 2);
  assert.equal(layouts[0].y, 20);
  assert.equal(layouts[0].width, 480);
  assert.equal(layouts[0].height, 720);
  assert.equal(layouts[1].x, 10);
  assert.equal(layouts[1].y, 20 + 720 + 32);
});

test('canvasToPdfPoint flips Y axis and respects cropBox offset', () => {
  const layout = { x: 100, y: 50, width: 600, height: 800 };
  const box = { x: 10, y: 20, width: 500, height: 666.6667 };
  const pt = canvasToPdfPoint(160, 110, layout, 1.2, box);
  assert.equal(pt.x, 60);
  assert.ok(Math.abs(pt.y - (20 + 666.6667 - 50)) < 0.01);
});

test('exportAnnotatedPdfBytes embeds drawings, highlighters, shapes, text and Turkish sticky notes', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  doc.addPage([600, 800]);
  const baseBytes = await doc.save();

  const meta: NonNullable<Note['localPdfs']>[number] = {
    id: 'pdf-export-test',
    name: 'test-kitabi.pdf',
    pageCount: 2,
    addedAt: Date.now(),
    width: 600,
    height: 800,
    pageDimensions: [
      { width: 600, height: 800 },
      { width: 600, height: 800 },
    ],
    scale: 1.2,
    x: 0,
    y: 0,
  };

  const fontPath = path.resolve('public/pdfjs/standard_fonts/LiberationSans-Regular.ttf');
  const fontBytes = fs.readFileSync(fontPath);

  const elements: CanvasElement[] = [
    {
      id: 'draw-1',
      type: 'drawing',
      x: 0,
      y: 0,
      color: '#ff2244',
      strokeWidth: 3,
      penKind: 'fineliner',
      pdfPageRef: { id: 'pdf-export-test', page: 1 },
      points: [
        { x: 40, y: 50 },
        { x: 100, y: 80 },
        { x: 180, y: 65 },
      ],
    },
    {
      id: 'hl-1',
      type: 'drawing',
      x: 0,
      y: 0,
      color: '#ffee00',
      strokeWidth: 16,
      isHighlighter: true,
      pdfPageRef: { id: 'pdf-export-test', page: 1 },
      points: [
        { x: 50, y: 150 },
        { x: 300, y: 150 },
      ],
    },
    {
      id: 'rect-1',
      type: 'shape',
      shapeType: 'rectangle',
      x: 60,
      y: 220,
      width: 140,
      height: 80,
      color: '#2563eb',
      strokeWidth: 2,
      pdfPageRef: { id: 'pdf-export-test', page: 1 },
    },
    {
      id: 'arrow-1',
      type: 'shape',
      shapeType: 'arrow',
      x: 60,
      y: 350,
      endX: 240,
      endY: 380,
      color: '#111115',
      strokeWidth: 2,
      pdfPageRef: { id: 'pdf-export-test', page: 1 },
    },
    {
      id: 'circle-1',
      type: 'shape',
      shapeType: 'circle',
      x: 300,
      y: 220,
      width: 100,
      height: 100,
      color: '#16a34a',
      strokeWidth: 2,
      pdfPageRef: { id: 'pdf-export-test', page: 1 },
    },
    {
      id: 'text-1',
      type: 'text',
      x: 60,
      y: 440,
      width: 260,
      fontSize: 18,
      color: '#111115',
      content: 'Türkçe not: ğüşiöç ĞÜŞİÖÇ',
      pdfPageRef: { id: 'pdf-export-test', page: 1 },
    },
    {
      id: 'sticky-1',
      type: 'sticky',
      x: 60,
      y: 1100,
      width: 200,
      height: 140,
      color: '#fef08a',
      content: 'İkinci sayfa özeti: önemli formül!',
      pdfPageRef: { id: 'pdf-export-test', page: 2 },
    },
    {
      id: 'image-1',
      type: 'image',
      x: 120,
      y: 520,
      width: 120,
      height: 80,
      rotation: 15,
      // 1x1 red PNG
      imageData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      pdfPageRef: { id: 'pdf-export-test', page: 1 },
    },
  ];

  const result = await exportAnnotatedPdfBytes({ baseBytes, pdf: meta, elements, fontBytes });
  assert.equal(result.annotationCount, 8);
  assert.ok(result.bytes.byteLength > baseBytes.byteLength);

  const reloaded = await PDFDocument.load(result.bytes);
  assert.equal(reloaded.getPageCount(), 2);

  // Empty export should still succeed cleanly (e.g., after erasing all strokes).
  const emptyResult = await exportAnnotatedPdfBytes({ baseBytes, pdf: meta, elements: [] });
  assert.equal(emptyResult.annotationCount, 0);
  const emptyReloaded = await PDFDocument.load(emptyResult.bytes);
  assert.equal(emptyReloaded.getPageCount(), 2);
});
