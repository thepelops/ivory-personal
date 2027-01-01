import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  clampTaskTitleFromSelection,
  computeSelectionMenuPosition,
  countSelectedWords,
  deriveNoteExtractionFromSelection,
  isWrappedInWikiLink,
  normalizeWikiLinkLabel,
  toggleWikiLinkText,
} from '../src/components/Editor/selectionQuickMenuHelpers.ts';

describe('selectionQuickMenuHelpers', () => {
  it('counts selected words cleanly ignoring ZWSP and extra whitespace', () => {
    assert.equal(countSelectedWords(''), 0);
    assert.equal(countSelectedWords('   \u200B  '), 0);
    assert.equal(countSelectedWords('merhaba'), 1);
    assert.equal(countSelectedWords('  bir\u200B  iki\nüç\t '), 3);
  });

  it('normalizes and toggles wikilink labels without double brackets', () => {
    assert.equal(normalizeWikiLinkLabel('  [[Vize  Planı]]  '), 'Vize Planı');
    assert.equal(isWrappedInWikiLink('[[Vize Planı]]'), true);
    assert.equal(isWrappedInWikiLink('Vize Planı'), false);

    assert.deepEqual(toggleWikiLinkText('Vize Planı'), {
      text: '[[Vize Planı]]',
      action: 'wrap',
    });
    assert.deepEqual(toggleWikiLinkText(' [[Vize Planı]] '), {
      text: ' Vize Planı ',
      action: 'unwrap',
    });
  });

  it('clamps task titles and derives single- vs multi-line note extraction', () => {
    assert.equal(clampTaskTitleFromSelection('  Ödevi\n  teslim et  '), 'Ödevi teslim et');
    const longTitle = 'a'.repeat(350);
    const clamped = clampTaskTitleFromSelection(longTitle, 300);
    assert.equal(clamped.length, 300);
    assert.equal(clamped.endsWith('…'), true);

    assert.deepEqual(deriveNoteExtractionFromSelection('Kısa Başlık'), {
      title: 'Kısa Başlık',
      body: '',
    });
    assert.deepEqual(deriveNoteExtractionFromSelection('Ana Başlık\nAlt detay satırı'), {
      title: 'Ana Başlık',
      body: 'Ana Başlık\nAlt detay satırı',
    });
    assert.equal(deriveNoteExtractionFromSelection('   \n  '), null);
  });

  it('positions floating menu above selection and flips below sticky toolbar or on mobile', () => {
    const above = computeSelectionMenuPosition(
      { top: 300, bottom: 324, left: 400, right: 560, width: 160, height: 24 },
      { width: 320, height: 74 },
      { width: 1280, height: 800 },
      { minTop: 96, gap: 10, margin: 8 },
    );
    assert.equal(above.placement, 'above');
    assert.equal(above.top, 216);
    assert.equal(above.left, 320);

    const flippedBelow = computeSelectionMenuPosition(
      { top: 112, bottom: 136, left: 10, right: 120, width: 110, height: 24 },
      { width: 320, height: 74 },
      { width: 1280, height: 800 },
      { minTop: 96, gap: 10, margin: 8 },
    );
    assert.equal(flippedBelow.placement, 'below');
    assert.equal(flippedBelow.top, 146);
    assert.equal(flippedBelow.left, 8);

    const mobileBelow = computeSelectionMenuPosition(
      { top: 320, bottom: 344, left: 120, right: 260, width: 140, height: 24 },
      { width: 330, height: 78 },
      { width: 390, height: 844 },
      { minTop: 64, gap: 14, margin: 8, preferBelow: true },
    );
    assert.equal(mobileBelow.placement, 'below');
    assert.equal(mobileBelow.top, 358);
    assert.equal(mobileBelow.left, 25);
  });
});
