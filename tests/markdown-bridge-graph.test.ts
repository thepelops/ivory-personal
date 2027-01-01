import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Folder, Note } from '../src/types/note.ts';
import {
  extractInlineTags,
  extractRelativeNoteLinks,
  extractWikiLinks,
  extractWikiLinksClean,
  importMarkdownFiles,
  normalizeMatchKey,
  parseMarkdownFrontmatter,
  serializeMarkdownFrontmatter,
} from '../src/utils/markdownBridge.ts';
import { validatePayload } from '../src/personal/workspace/model.ts';

function makeNote(overrides: Partial<Note> & { id: string; title: string }): Note {
  return {
    content: '',
    tags: [],
    isFavorite: false,
    isPinned: false,
    isLocked: false,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    font: 'sans',
    mode: 'document',
    ...overrides,
  };
}

describe('markdownBridge frontmatter', () => {
  it('round-trips YAML frontmatter using the shared contract keys', () => {
    const meta = {
      title: 'İkinci Beyin: Plan',
      tags: ['yks-2026', 'proje/ivory'],
      aliases: ['Beyin', 'Ivory Notu'],
      'ivory-font': 'iosevka',
      'ivory-font-size': 18,
      'ivory-accent': 'lavender',
      'ivory-encrypted': false,
      'ivory-created': 1700000000000,
      'ivory-updated': 1700000500000,
    };

    const serialized = serializeMarkdownFrontmatter(meta);
    assert.match(serialized, /ivory-font: iosevka/);
    assert.match(serialized, /ivory-font-size: 18/);
    assert.match(serialized, /ivory-encrypted: false/);

    const parsed = parseMarkdownFrontmatter(`${serialized}\n# Başlık\n\nGövde metni.`);
    assert.equal(parsed.hasFrontmatter, true);
    assert.equal(parsed.meta.title, meta.title);
    assert.deepEqual(parsed.meta.tags, meta.tags);
    assert.deepEqual(parsed.meta.aliases, meta.aliases);
    assert.equal(parsed.meta['ivory-font'], 'iosevka');
    assert.equal(parsed.meta['ivory-font-size'], 18);
    assert.equal(parsed.meta['ivory-accent'], 'lavender');
    assert.equal(parsed.meta['ivory-encrypted'], false);
    assert.equal(parsed.meta['ivory-created'], 1700000000000);
    assert.equal(parsed.meta['ivory-updated'], 1700000500000);
    assert.equal(parsed.body.trim(), '# Başlık\n\nGövde metni.');
  });

  it('parses YAML block lists and handles malformed frontmatter gracefully', () => {
    const raw = [
      '---',
      'title: "Ders Programı"',
      'tags:',
      '  - matematik',
      '  - "fizik/optik" # inline yorum',
      'aliases:',
      '  - Program',
      'ivory-font-size: 20',
      '---',
      'İçerik burada.',
    ].join('\n');

    const parsed = parseMarkdownFrontmatter(raw);
    assert.equal(parsed.hasFrontmatter, true);
    assert.equal(parsed.meta.title, 'Ders Programı');
    assert.deepEqual(parsed.meta.tags, ['matematik', 'fizik/optik']);
    assert.deepEqual(parsed.meta.aliases, ['Program']);
    assert.equal(parsed.meta['ivory-font-size'], 20);

    const unclosed = parseMarkdownFrontmatter('---\ntitle: kırık\nsatır');
    assert.equal(unclosed.hasFrontmatter, false);
    assert.equal(unclosed.body, '---\ntitle: kırık\nsatır');
  });
});

describe('markdownBridge link & tag extraction', () => {
  it('cleans [[target#heading^block|alias]] and ignores code blocks and image embeds', () => {
    const content = [
      'Bakınız [[Hedef Not|Görünen Ad]] ve [[Plan#Aşama 2]] ve [[Kayıt^b1|Blok]].',
      'Görsel: ![[resim.png|300]]',
      'Inline kod: `[[Kod Içi]]` ve [[Çift|İki]].',
      '```markdown',
      '[[Fenced Link]]',
      '```',
    ].join('\n');

    const links = extractWikiLinksClean(content);
    assert.deepEqual(
      links.map((l) => ({ target: l.target, alias: l.alias, heading: l.heading, blockId: l.blockId })),
      [
        { target: 'Hedef Not', alias: 'Görünen Ad', heading: undefined, blockId: undefined },
        { target: 'Plan', alias: undefined, heading: 'Aşama 2', blockId: undefined },
        { target: 'Kayıt', alias: 'Blok', heading: undefined, blockId: 'b1' },
        { target: 'Çift', alias: 'İki', heading: undefined, blockId: undefined },
      ],
    );
    assert.deepEqual(extractWikiLinks(content), ['Hedef Not', 'Plan', 'Kayıt', 'Çift']);
  });

  it('extracts Turkish inline #tags while ignoring headings, code, URLs, and hex colors', () => {
    const content = [
      '# Markdown Başlık',
      'Bu bir #öğrenme ve #proje/ivory notudur (#çağrı, #YKS-2026).',
      'Renk #1e293b ve #fff etiket değildir.',
      'Link https://example.com/sayfa#bolum ve [tıkla](#ic-baglanti) ve [[Not#Baslik]].',
      'Kod: `#kod-etiket`',
      '```txt',
      '#fenced-etiket',
      '```',
    ].join('\n');

    assert.deepEqual(extractInlineTags(content), ['öğrenme', 'proje/ivory', 'çağrı', 'YKS-2026']);
  });

  it('extracts relative markdown note links and excludes external URLs/images', () => {
    const content = [
      'Yerel: [Özet](./ozet.md) ve [Alt](../klasor/detay.md#bolum)',
      'Dış: [Web](https://example.com/a.md) ve [Mail](mailto:test@example.com)',
      'Görsel: ![Ek](./resim.png) ve [Çapa](#heading)',
      '`[Kod](./kod.md)`',
    ].join('\n');

    assert.deepEqual(extractRelativeNoteLinks(content), [
      { label: 'Özet', href: './ozet.md', path: 'ozet.md' },
      { label: 'Alt', href: '../klasor/detay.md#bolum', path: 'klasor/detay.md', heading: 'bolum' },
    ]);
  });
});

describe('markdownBridge batch import', () => {
  it('builds folder hierarchy, maps frontmatter, collects local images, and isolates encrypted notes', () => {
    const existingFolders: Folder[] = [{ id: 'f-root', name: 'Projeler', parentId: null }];
    const pngBytes = new Uint8Array([137, 80, 78, 71]);

    const result = importMarkdownFiles(
      [
        {
          relativePath: 'Projeler/Ivory/Plan.md',
          text: [
            '---',
            'title: Ivory Planı',
            'tags: [ivory]',
            'aliases: [Ana Plan]',
            'ivory-font: mono',
            'ivory-font-size: 16',
            '---',
            'Detaylar #mimari ![diyagram](./sema.png) ![eksik](./yok.png)',
          ].join('\n'),
        },
        {
          relativePath: 'Projeler/Ivory/sema.png',
          bytes: pngBytes,
          mimeType: 'image/png',
        },
        {
          relativePath: 'Gizli/Kasa.md',
          text: [
            '---',
            'title: Kilitli Not',
            'ivory-encrypted: true',
            '---',
            '```ivory-encrypted',
            '{"version":1,"payload":"secret-cipher"}',
            '```',
            '[[Sızmamalı]] #sızmamalı',
          ].join('\n'),
        },
        {
          relativePath: '../evil.md',
          text: 'skip me',
        },
      ],
      existingFolders,
      [],
    );

    assert.equal(result.notes.length, 2);
    assert.equal(result.encryptedImports.length, 1);
    assert.equal(result.encryptedImports[0].note.isLocked, true);
    assert.deepEqual(result.encryptedImports[0].note.tags, []);
    assert.equal(result.folders.length, 2); // Ivory (under existing Projeler) + Gizli
    assert.equal(result.assetsToStore.length, 1);
    assert.equal(result.assetsToStore[0].relativePath, 'Projeler/Ivory/sema.png');
    assert.ok(result.warnings.some((w) => w.includes('yok.png')));
    assert.ok(result.skipped.includes('../evil.md'));

    const planNote = result.notes.find((n) => n.title === 'Ivory Planı')!;
    assert.equal(planNote.font, 'mono');
    assert.equal(planNote.fontSize, 16);
    assert.deepEqual(planNote.aliases, ['Ana Plan']);
    assert.deepEqual(planNote.tags, ['ivory', 'mimari']);
    assert.equal(planNote.sourcePath, 'Projeler/Ivory/Plan.md');
  });
});

describe('Turkish case-fold and payload validation', () => {
  it('folds Turkish I/ı and İ/i consistently', () => {
    assert.equal(normalizeMatchKey('İSTANBUL'), 'istanbul');
    assert.equal(normalizeMatchKey('IŞIK'), 'ışık');
    assert.equal(normalizeMatchKey('  IĞDIR  '), 'ığdır');
  });

  it('validates fontSize bounds, aliases, and sourcePath in Revision-DAG payload', () => {
    const validNote = makeNote({
      id: 'n1',
      title: 'Test',
      fontSize: 16,
      aliases: ['Kısa Ad'],
      sourcePath: 'Klasör/Test.md',
    });
    assert.doesNotThrow(() => validatePayload({ kind: 'note', value: validNote }));

    assert.throws(() =>
      validatePayload({ kind: 'note', value: { ...validNote, fontSize: 6 } }),
    );
    assert.throws(() =>
      validatePayload({ kind: 'note', value: { ...validNote, fontSize: 72 } }),
    );
    assert.throws(() =>
      validatePayload({ kind: 'note', value: { ...validNote, aliases: [123 as unknown as string] } }),
    );
    assert.throws(() =>
      validatePayload({ kind: 'note', value: { ...validNote, sourcePath: 42 as unknown as string } }),
    );
  });
});
