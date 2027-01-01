import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { Note } from '../src/types/note.ts';
import { encryptText } from '../src/utils/crypto.ts';
import {
  ENCRYPTED_BLOCK_LANG,
  LOCKED_NOTE_EXPORT_ERROR,
  decryptNoteEnvelope,
  exportNotesBatch,
  formatNoteForExport,
  isEncryptedNoteExport,
  parseEncryptedNoteEnvelope,
  sanitizeExportFilename,
  serializeEncryptedNoteEnvelope,
} from '../src/utils/noteExport.ts';

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: 'Çalışma Planı',
    content: '# Başlık\n\nMerhaba **dünya** ve ==vurgu==.\n\n[[Diğer Not|diğer]]',
    tags: ['yks', 'fizik'],
    isFavorite: false,
    isPinned: false,
    isLocked: false,
    createdAt: Date.UTC(2026, 0, 15, 10, 30, 0),
    updatedAt: Date.UTC(2026, 0, 16, 12, 0, 0),
    font: 'serif',
    fontSize: 18,
    accentColor: '#b8a8f5',
    mode: 'document',
    ...overrides,
  };
}

describe('sanitizeExportFilename', () => {
  it('preserves safe Turkish characters and appends clean extension', () => {
    assert.equal(sanitizeExportFilename('Fizik — İş Güç Enerji', 'md'), 'Fizik İş Güç Enerji.md');
    assert.equal(sanitizeExportFilename('Öğrenme Notları', '.TXT'), 'Öğrenme Notları.txt');
  });

  it('strips path traversal, slashes, control chars and reserved names', () => {
    assert.equal(sanitizeExportFilename('../../etc/passwd', 'md'), 'etc passwd.md');
    assert.equal(sanitizeExportFilename('..\\..\\gizli', 'md'), 'gizli.md');
    assert.equal(sanitizeExportFilename('CON', 'md'), 'Ivory_CON.md');
    assert.equal(sanitizeExportFilename('...\n\t///', 'md'), 'Ivory_Not.md');
  });
});

describe('formatNoteForExport', () => {
  it('exports Markdown with complete YAML frontmatter contract', () => {
    const note = makeNote();
    const out = formatNoteForExport(note, {
      format: 'md',
      includeFrontmatter: true,
      aliases: ['Plan', 'YKS Planı'],
    });
    assert.match(out, /^---\n/);
    assert.match(out, /title: "Çalışma Planı"/);
    assert.match(out, /tags: \["yks", "fizik"\]/);
    assert.match(out, /aliases: \["Plan", "YKS Planı"\]/);
    assert.match(out, /ivory-font: "serif"/);
    assert.match(out, /ivory-font-size: 18/);
    assert.match(out, /ivory-accent: "#b8a8f5"/);
    assert.match(out, /ivory-encrypted: false/);
    assert.match(out, /ivory-created: "2026-01-15T10:30:00.000Z"/);
    assert.match(out, /ivory-updated: "2026-01-16T12:00:00.000Z"/);
    assert.match(out, /# Başlık/);
  });

  it('exports clean plain text without Markdown syntax', () => {
    const note = makeNote();
    const out = formatNoteForExport(note, { format: 'txt' });
    assert.ok(out.startsWith('Çalışma Planı\n'));
    assert.ok(!out.includes('**'));
    assert.ok(!out.includes('=='));
    assert.ok(!out.includes('[['));
    assert.ok(out.includes('Merhaba dünya ve vurgu.'));
    assert.ok(out.includes('diğer'));
  });

  it('refuses to format a locked note as plaintext or ciphertext', () => {
    const locked = makeNote({ isLocked: true, content: 'secret-or-ciphertext' });
    assert.throws(() => formatNoteForExport(locked, { format: 'md' }), {
      message: LOCKED_NOTE_EXPORT_ERROR,
    });
    assert.throws(() => formatNoteForExport(locked, { format: 'txt' }), {
      message: LOCKED_NOTE_EXPORT_ERROR,
    });
  });

  it('storage.ts exportNoteAsMarkdown guards locked and encrypted notes', () => {
    const storageSource = readFileSync(new URL('../src/utils/storage.ts', import.meta.url), 'utf8');
    assert.match(storageSource, /export function exportNoteAsMarkdown/);
    assert.match(storageSource, /note\.isLocked\s*\|\|\s*isEncryptedNoteExport/);
    assert.match(storageSource, /throw new Error\(LOCKED_NOTE_EXPORT_ERROR\)/);
  });
});

describe('encrypted note envelope round-trip', () => {
  it('encrypts an unlocked note to .ivorynote and decrypts back accurately', async () => {
    const note = makeNote();
    const raw = await serializeEncryptedNoteEnvelope(note, {
      password: 'Güçlü-Parola!2026',
      format: 'ivorynote',
    });

    assert.equal(isEncryptedNoteExport(raw), true);
    assert.ok(!raw.includes(note.content));

    const envelope = parseEncryptedNoteEnvelope(raw);
    assert.equal(envelope.version, 1);
    assert.equal(envelope.cipher, 'aes-256-gcm');
    assert.equal(envelope.kdf, 'pbkdf2-sha256');
    assert.equal(envelope.iterations, 100_000);
    assert.equal(envelope.title, note.title);

    const decrypted = await decryptNoteEnvelope(envelope, 'Güçlü-Parola!2026');
    assert.equal(decrypted, note.content);

    await assert.rejects(() => decryptNoteEnvelope(envelope, 'yanlış-parola'));
  });

  it('wraps an already AES-locked note as .md envelope without decrypting', async () => {
    const plain = 'Gizli günlük içeriği 🔒';
    const ciphertext = await encryptText(plain, 'parola-123');
    const locked = makeNote({ isLocked: true, content: ciphertext, passwordHash: undefined });

    const md = await serializeEncryptedNoteEnvelope(locked, { format: 'md' });
    assert.equal(isEncryptedNoteExport(md), true);
    assert.match(md, /ivory-encrypted: true/);
    assert.ok(md.includes('```' + ENCRYPTED_BLOCK_LANG));
    assert.ok(!md.includes(plain));

    const parsed = parseEncryptedNoteEnvelope(md);
    assert.equal(parsed.payload, ciphertext);
    assert.equal(await decryptNoteEnvelope(parsed, 'parola-123'), plain);
  });

  it('blocks legacy passwordHash locked notes from leaking plaintext without password', async () => {
    const legacyLocked = makeNote({
      isLocked: true,
      content: 'eski düz metin içerik',
      passwordHash: 'deadbeef',
    });

    await assert.rejects(
      () => serializeEncryptedNoteEnvelope(legacyLocked, { format: 'md' }),
      /parola girilmelidir/,
    );

    const wrapped = await serializeEncryptedNoteEnvelope(legacyLocked, {
      format: 'ivorynote',
      password: 'yeni-zarf-parolasi',
    });
    assert.ok(!wrapped.includes('eski düz metin içerik'));
    const env = parseEncryptedNoteEnvelope(wrapped);
    assert.equal(await decryptNoteEnvelope(env, 'yeni-zarf-parolasi'), 'eski düz metin içerik');
  });
});

describe('exportNotesBatch', () => {
  it('supports skip and encrypted modes for locked notes', async () => {
    const openNote = makeNote({ id: 'open-1', title: 'Açık Not', isLocked: false });
    const ciphertext = await encryptText('Gizli veri', 'batch-pw');
    const lockedNote = makeNote({ id: 'lock-1', title: 'Kilitli Not', isLocked: true, content: ciphertext });

    const skippedRes = await exportNotesBatch([openNote, lockedNote], {
      format: 'md',
      includeFrontmatter: true,
      lockedMode: 'skip',
    });
    assert.equal(skippedRes.files.length, 1);
    assert.equal(skippedRes.skipped.length, 1);
    assert.equal(skippedRes.skipped[0].noteId, 'lock-1');

    const encRes = await exportNotesBatch([openNote, lockedNote], {
      format: 'md',
      includeFrontmatter: true,
      lockedMode: 'encrypted',
    });
    assert.equal(encRes.files.length, 2);
    assert.equal(encRes.errors.length, 0);
    const encFile = encRes.files.find(f => f.noteId === 'lock-1')!;
    assert.equal(encFile.encrypted, true);
    assert.equal(isEncryptedNoteExport(encFile.content), true);
  });
});
