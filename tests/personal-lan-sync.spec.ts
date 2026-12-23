import { test, expect } from '@playwright/test';
import { createLanSyncBundle, parseAndMergeLanSyncBundle } from '../src/personal/workspace/lanSync';
import type { Note } from '../src/types/note';

test.describe('Local LAN Wi-Fi Sync Engine', () => {
  const localNotes: Note[] = [
    {
      id: 'note-1',
      title: 'Masaüstü Notu',
      content: 'Eski versiyon',
      mode: 'document',
      font: 'mono',
      tags: [],
      isFavorite: false,
      isPinned: false,
      isLocked: false,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ];

  const incomingPhoneNotes: Note[] = [
    {
      id: 'note-1',
      title: 'Masaüstü Notu Güncellendi',
      content: 'Telefonda yazılan yeni içerik',
      mode: 'document',
      font: 'mono',
      tags: [],
      isFavorite: false,
      isPinned: false,
      isLocked: false,
      createdAt: 1000,
      updatedAt: 2000, // Newer!
    },
    {
      id: 'note-2',
      title: 'Telefonda Açılan Yeni Not',
      content: 'Sadece telefonda var',
      mode: 'document',
      font: 'mono',
      tags: [],
      isFavorite: true,
      isPinned: false,
      isLocked: false,
      createdAt: 1500,
      updatedAt: 1500,
    },
  ];

  test('successfully creates and merges encrypted sync bundle with valid PIN', async () => {
    const pin = '482910';
    const bundle = await createLanSyncBundle(incomingPhoneNotes, 'Xiaomi 15T', pin);

    expect(typeof bundle).toBe('string');
    expect(bundle.length).toBeGreaterThan(50);

    const result = await parseAndMergeLanSyncBundle(bundle, pin, localNotes);

    expect(result.addedCount).toBe(1); // note-2 added
    expect(result.updatedCount).toBe(1); // note-1 updated to newer
    expect(result.mergedNotes.length).toBe(2);

    const mergedNote1 = result.mergedNotes.find(n => n.id === 'note-1');
    expect(mergedNote1?.title).toBe('Masaüstü Notu Güncellendi');
    expect(mergedNote1?.content).toBe('Telefonda yazılan yeni içerik');
  });

  test('rejects sync bundle with invalid PIN', async () => {
    const pin = '123456';
    const bundle = await createLanSyncBundle(incomingPhoneNotes, 'Xiaomi 15T', pin);

    await expect(parseAndMergeLanSyncBundle(bundle, 'WRONG_PIN', localNotes)).rejects.toThrow('PIN');
  });
});
