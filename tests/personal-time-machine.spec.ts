import { test, expect } from '@playwright/test';
import { computeLineDiff } from '../src/utils/textDiff';

test.describe('Time Machine Text Diff Engine', () => {
  test('correctly identifies additions, deletions and unchanged lines', () => {
    const oldText = 'İlk satır\nSilinecek satır\nÜçüncü satır';
    const newText = 'İlk satır\nYeni eklenen satır\nÜçüncü satır\nDördüncü satır';

    const diff = computeLineDiff(oldText, newText);

    expect(diff.lines.some(l => l.type === 'removed' && l.value.includes('Silinecek'))).toBe(true);
    expect(diff.lines.some(l => l.type === 'added' && l.value.includes('Yeni eklenen'))).toBe(true);
    expect(diff.lines.some(l => l.type === 'added' && l.value.includes('Dördüncü'))).toBe(true);
    expect(diff.lines.some(l => l.type === 'unchanged' && l.value.includes('İlk satır'))).toBe(true);
    expect(diff.addedCount).toBe(2);
    expect(diff.removedCount).toBe(1);
  });

  test('handles empty strings and identical strings gracefully', () => {
    const identical = computeLineDiff('Aynı metin', 'Aynı metin');
    expect(identical.addedCount).toBe(0);
    expect(identical.removedCount).toBe(0);
    expect(identical.lines.length).toBe(1);

    const fromEmpty = computeLineDiff('', 'Yeni satır');
    expect(fromEmpty.addedCount).toBe(1);
    expect(fromEmpty.removedCount).toBe(0);
  });
});
