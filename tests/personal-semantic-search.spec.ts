import { test, expect } from '@playwright/test';
import { semanticScore, rankNotesSemantically } from '../src/utils/semanticSearch';
import type { Note } from '../src/types/note';

test.describe('Offline Semantic Search Engine', () => {
  const sampleNotes: Note[] = [
    {
      id: '1',
      title: 'Kek Tarifi',
      content: 'Fırını 180 dereceye ayarla ve 35 dakika pişir.',
      mode: 'document',
      font: 'mono',
      tags: ['mutfak'],
      isFavorite: false,
      isPinned: false,
      isLocked: false,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: '2',
      title: 'Haftalık Bütçe Planı',
      content: 'Mutfak harcamaları ve araç yakıt masrafları hesaplandı.',
      mode: 'document',
      font: 'mono',
      tags: ['finans'],
      isFavorite: false,
      isPinned: false,
      isLocked: false,
      createdAt: 2,
      updatedAt: 2,
    },
    {
      id: '3',
      title: 'Yazılım Projesi',
      content: 'React ve TypeScript mimarisi üzerinde çalışıldı.',
      mode: 'document',
      font: 'mono',
      tags: ['kod'],
      isFavorite: false,
      isPinned: false,
      isLocked: false,
      createdAt: 3,
      updatedAt: 3,
    },
  ];

  test('matches synonyms even when exact words are not present', () => {
    // "pasta pişirme" should rank note 1 (Kek Tarifi / fırın / pişir) highest
    const results = rankNotesSemantically('pasta pişirme', sampleNotes);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].note.id).toBe('1');
    expect(results[0].score).toBeGreaterThan(0.2);
  });

  test('matches car/automobile synonyms', () => {
    // "araba yakıtı" should rank note 2 (araç yakıt masrafları) highest
    const results = rankNotesSemantically('araba yakıtı', sampleNotes);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].note.id).toBe('2');
  });

  test('tolerates Turkish suffixes and typos', () => {
    const score = semanticScore('programlama dilleri', 'Yazılım ve kod mimarisi');
    expect(score).toBeGreaterThan(0.15);
  });
});
