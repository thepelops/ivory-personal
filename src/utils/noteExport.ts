import type { Note } from '../types/note.ts';
import { decryptText, encryptText } from './crypto.ts';

export const ENCRYPTED_BLOCK_LANG = 'ivory-encrypted';
export const ENCRYPTED_ENVELOPE_VERSION = 1;
export const ENCRYPTED_CIPHER = 'aes-256-gcm';
export const ENCRYPTED_KDF = 'pbkdf2-sha256';
export const ENCRYPTED_PBKDF2_ITERATIONS = 100_000;

export const LOCKED_NOTE_EXPORT_ERROR =
  'Kilitli not doğrudan düz metin olarak dışa aktarılamaz. Dışa aktarma penceresinden şifreli zarf seçeneğini kullanın veya parolanızla kilidi açın.';

export interface EncryptedNoteEnvelope {
  version: 1;
  cipher: 'aes-256-gcm';
  kdf: 'pbkdf2-sha256';
  iterations: number;
  title?: string;
  payload: string;
}

export interface FormatNoteExportOptions {
  format: 'md' | 'txt';
  includeFrontmatter?: boolean;
  fontSize?: number;
  font?: string;
  aliases?: string[];
}

export interface SerializeEncryptedEnvelopeOptions {
  password?: string;
  alreadyLockedNote?: Note;
  format?: 'md' | 'ivorynote';
}

export type BatchLockedMode = 'skip' | 'encrypted' | 'decrypt';

export interface BatchExportOptions {
  format: 'md' | 'txt' | 'ivorynote';
  includeFrontmatter?: boolean;
  lockedMode: BatchLockedMode;
  password?: string;
}

export interface ExportedNoteFile {
  noteId: string;
  title: string;
  filename: string;
  content: string;
  mimeType: string;
  encrypted: boolean;
}

export interface BatchExportSkippedItem {
  noteId: string;
  title: string;
  reason: string;
}

export interface BatchExportErrorItem {
  noteId: string;
  title: string;
  error: string;
}

export interface BatchExportResult {
  files: ExportedNoteFile[];
  skipped: BatchExportSkippedItem[];
  errors: BatchExportErrorItem[];
}

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i];
    }
  }
  return out;
}

/**
 * Dışa aktarım dosya adını path traversal ve geçersiz karakterlerden temizler.
 * Türkçe harfleri güvenli biçimde korur.
 */
export function sanitizeExportFilename(title: string, ext: string): string {
  const cleanExt = ext.replace(/^\.+/, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'md';
  const raw = typeof title === 'string' ? title : '';
  const withoutControls = stripControlChars(raw);
  const withoutTraversal = withoutControls
    .replace(/[\\/]+/g, ' ')
    .replace(/\.\.+/g, ' ');
  const cleaned = withoutTraversal
    .replace(/[<>:"|?*]/g, '')
    .replace(/[^a-zA-Z0-9_\-.üğşıöçÜĞŞİÖÇ ]+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120);

  let base = cleaned || 'Ivory_Not';
  if (WINDOWS_RESERVED_NAMES.test(base)) {
    base = `Ivory_${base}`;
  }
  return `${base}.${cleanExt}`;
}

function escapeYamlString(value: string): string {
  const normalized = value.replace(/\r?\n/g, ' ');
  return JSON.stringify(normalized);
}

function formatYamlFrontmatter(entries: Array<[string, string | number | boolean | string[] | undefined]>): string {
  const lines: string[] = ['---'];
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    if (typeof value === 'boolean' || typeof value === 'number') {
      lines.push(`${key}: ${value}`);
    } else if (Array.isArray(value)) {
      if (value.length === 0) continue;
      lines.push(`${key}: [${value.map(v => escapeYamlString(String(v))).join(', ')}]`);
    } else {
      lines.push(`${key}: ${escapeYamlString(value)}`);
    }
  }
  lines.push('---');
  return lines.join('\n');
}

function stripLeadingFrontmatter(content: string): string {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

function stripMarkdownForPlainText(content: string): string {
  return stripLeadingFrontmatter(content)
    .replace(/```[^\n]*\n([\s\S]*?)```/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^\s*>\s?/gm, '')
    .trim();
}

/**
 * Bir notu dışa aktarım için YAML frontmatter'lı `.md` veya temiz `.txt` olarak biçimlendirir.
 * Kilitli notun şifresiz sızmasını önlemek için `note.isLocked === true` ise hata fırlatır.
 */
export function formatNoteForExport(note: Note, options: FormatNoteExportOptions): string {
  if (note.isLocked) {
    throw new Error(LOCKED_NOTE_EXPORT_ERROR);
  }

  const format = options.format;
  const includeFrontmatter = options.includeFrontmatter ?? format === 'md';
  const font = options.font ?? note.font;
  const fontSize = options.fontSize ?? note.fontSize;
  const tags = Array.isArray(note.tags) ? note.tags.filter(t => typeof t === 'string' && t.trim().length > 0) : [];
  const aliases = Array.isArray(options.aliases) ? options.aliases.filter(a => typeof a === 'string' && a.trim().length > 0) : [];

  if (format === 'txt') {
    const titleLine = note.title?.trim() ? `${note.title.trim()}\n${'-'.repeat(Math.min(note.title.trim().length, 60))}\n\n` : '';
    const body = stripMarkdownForPlainText(note.content || '');
    return `${titleLine}${body}\n`;
  }

  const body = note.content || '';
  if (!includeFrontmatter) {
    return body;
  }

  const cleanBody = stripLeadingFrontmatter(body);
  const frontmatter = formatYamlFrontmatter([
    ['title', note.title?.trim() || 'Adsız Not'],
    ['tags', tags.length > 0 ? tags : undefined],
    ['aliases', aliases.length > 0 ? aliases : undefined],
    ['ivory-font', typeof font === 'string' && font.trim() ? font.trim() : undefined],
    ['ivory-font-size', typeof fontSize === 'number' && Number.isFinite(fontSize) && fontSize > 0 ? Math.round(fontSize) : undefined],
    ['ivory-accent', note.accentColor?.trim() || undefined],
    ['ivory-encrypted', false],
    ['ivory-created', Number.isFinite(note.createdAt) ? new Date(note.createdAt).toISOString() : undefined],
    ['ivory-updated', Number.isFinite(note.updatedAt) ? new Date(note.updatedAt).toISOString() : undefined],
  ]);

  return cleanBody ? `${frontmatter}\n\n${cleanBody}` : `${frontmatter}\n`;
}

function buildEnvelope(payload: string, title?: string): EncryptedNoteEnvelope {
  return {
    version: ENCRYPTED_ENVELOPE_VERSION,
    cipher: ENCRYPTED_CIPHER,
    kdf: ENCRYPTED_KDF,
    iterations: ENCRYPTED_PBKDF2_ITERATIONS,
    ...(title?.trim() ? { title: title.trim() } : {}),
    payload: payload.trim(),
  };
}

function isValidEnvelopeObject(value: unknown): value is EncryptedNoteEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.version === ENCRYPTED_ENVELOPE_VERSION &&
    obj.cipher === ENCRYPTED_CIPHER &&
    obj.kdf === ENCRYPTED_KDF &&
    typeof obj.iterations === 'number' &&
    Number.isFinite(obj.iterations) &&
    obj.iterations > 0 &&
    typeof obj.payload === 'string' &&
    obj.payload.trim().length > 0 &&
    (obj.title === undefined || typeof obj.title === 'string')
  );
}

/**
 * Bir notu AES-256-GCM şifreli zarf olarak `.ivorynote` (JSON) veya
 * `ivory-encrypted: true` frontmatter'lı `.md` biçiminde serileştirir.
 *
 * - Not zaten AES-256-GCM kilitli (`isLocked && !passwordHash`) ise tekrar çözmeden sarar.
 * - Legacy `passwordHash` kilitli notta düz metin sızmasını engellemek için parola zorunludur.
 * - Açık notta parola zorunludur; içerik `encryptText` ile şifrelenir.
 */
export async function serializeEncryptedNoteEnvelope(
  note: Note,
  options: SerializeEncryptedEnvelopeOptions = {},
): Promise<string> {
  const target = options.alreadyLockedNote ?? note;
  const format = options.format ?? 'ivorynote';
  const password = options.password;

  let payload: string;
  if (target.isLocked && !target.passwordHash) {
    if (!target.content || !target.content.trim()) {
      throw new Error('Şifreli not içeriği boş veya geçersiz.');
    }
    payload = target.content.trim();
  } else {
    if (!password || !password.trim()) {
      throw new Error(
        target.isLocked && target.passwordHash
          ? 'Eski biçimli kilitli notu şifreli zarf olarak aktarmak için parola girilmelidir.'
          : 'Notu şifreli zarf olarak dışa aktarmak için bir parola girilmelidir.',
      );
    }
    payload = await encryptText(target.content || '', password);
  }

  const envelope = buildEnvelope(payload, target.title);
  const jsonBlock = JSON.stringify(envelope, null, 2);

  if (format === 'ivorynote') {
    return jsonBlock;
  }

  const frontmatter = formatYamlFrontmatter([
    ['title', target.title?.trim() || 'Kilitli Not'],
    ['ivory-encrypted', true],
    ['ivory-created', Number.isFinite(target.createdAt) ? new Date(target.createdAt).toISOString() : undefined],
    ['ivory-updated', Number.isFinite(target.updatedAt) ? new Date(target.updatedAt).toISOString() : undefined],
  ]);

  return `${frontmatter}\n\n\`\`\`${ENCRYPTED_BLOCK_LANG}\n${jsonBlock}\n\`\`\`\n`;
}

const ENCRYPTED_FENCE_RE = /```ivory-encrypted\s*\r?\n([\s\S]*?)\r?\n```/;
const FRONTMATTER_ENCRYPTED_RE = /^---\r?\n[\s\S]*?^ivory-encrypted\s*:\s*true\s*$[\s\S]*?\r?\n---/m;

/**
 * Verilen ham metnin şifreli bir Ivory not dışa aktarımı (`.ivorynote` veya `.md`) olup olmadığını kontrol eder.
 */
export function isEncryptedNoteExport(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (FRONTMATTER_ENCRYPTED_RE.test(trimmed) || ENCRYPTED_FENCE_RE.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith('{')) {
    try {
      return isValidEnvelopeObject(JSON.parse(trimmed));
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Şifreli `.ivorynote` JSON veya ` ```ivory-encrypted ` bloklu `.md` metnini zarf nesnesine ayrıştırır.
 */
export function parseEncryptedNoteEnvelope(raw: string): EncryptedNoteEnvelope {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('Şifreli not zarfı boş.');
  }
  const trimmed = raw.trim();
  const fenceMatch = ENCRYPTED_FENCE_RE.exec(trimmed);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    throw new Error('Şifreli not zarfı geçerli bir JSON biçiminde değil.');
  }

  if (!isValidEnvelopeObject(parsed)) {
    throw new Error('Şifreli not zarfı sürümü veya şifreleme biçimi desteklenmiyor.');
  }
  return parsed;
}

/**
 * Şifreli zarfın içeriğini verilen parolayla çözer.
 */
export async function decryptNoteEnvelope(
  envelope: EncryptedNoteEnvelope,
  password: string,
): Promise<string> {
  if (!isValidEnvelopeObject(envelope)) {
    throw new Error('Geçersiz şifreli not zarfı.');
  }
  if (!password || !password.trim()) {
    throw new Error('Lütfen zarfı açmak için parolanızı girin.');
  }
  return decryptText(envelope.payload, password);
}

/**
 * Birden çok notu kilitli not politikasına (`skip` | `encrypted` | `decrypt`) göre dışa aktarır.
 */
export async function exportNotesBatch(
  notes: Note[],
  options: BatchExportOptions,
): Promise<BatchExportResult> {
  const files: ExportedNoteFile[] = [];
  const skipped: BatchExportSkippedItem[] = [];
  const errors: BatchExportErrorItem[] = [];

  for (const note of notes) {
    const title = note.title?.trim() || 'Adsız Not';

    if (options.format === 'ivorynote') {
      try {
        const content = await serializeEncryptedNoteEnvelope(note, {
          format: 'ivorynote',
          password: options.password,
          alreadyLockedNote: note.isLocked && !note.passwordHash ? note : undefined,
        });
        files.push({
          noteId: note.id,
          title,
          filename: sanitizeExportFilename(title, 'ivorynote'),
          content,
          mimeType: 'application/json;charset=utf-8',
          encrypted: true,
        });
      } catch (err) {
        errors.push({
          noteId: note.id,
          title,
          error: err instanceof Error ? err.message : 'Şifreli dışa aktarım başarısız oldu.',
        });
      }
      continue;
    }

    if (note.isLocked) {
      if (options.lockedMode === 'skip') {
        skipped.push({
          noteId: note.id,
          title,
          reason: 'Kilitli not atlandı.',
        });
        continue;
      }

      if (options.lockedMode === 'encrypted') {
        try {
          const content = await serializeEncryptedNoteEnvelope(note, {
            format: 'md',
            password: options.password,
            alreadyLockedNote: !note.passwordHash ? note : undefined,
          });
          files.push({
            noteId: note.id,
            title,
            filename: sanitizeExportFilename(title, 'md'),
            content,
            mimeType: 'text/markdown;charset=utf-8',
            encrypted: true,
          });
        } catch (err) {
          errors.push({
            noteId: note.id,
            title,
            error: err instanceof Error ? err.message : 'Kilitli not şifreli zarf olarak aktarılamadı.',
          });
        }
        continue;
      }

      // options.lockedMode === 'decrypt'
      if (!options.password || !options.password.trim()) {
        errors.push({
          noteId: note.id,
          title,
          error: 'Kilitli notu açık aktarmak için parola girilmelidir.',
        });
        continue;
      }

      try {
        const plainContent = note.passwordHash ? note.content : await decryptText(note.content, options.password);
        const decryptedNote: Note = {
          ...note,
          content: plainContent,
          isLocked: false,
          passwordHash: undefined,
        };
        const content = formatNoteForExport(decryptedNote, {
          format: options.format,
          includeFrontmatter: options.includeFrontmatter,
        });
        files.push({
          noteId: note.id,
          title,
          filename: sanitizeExportFilename(title, options.format),
          content,
          mimeType: options.format === 'txt' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8',
          encrypted: false,
        });
      } catch (err) {
        errors.push({
          noteId: note.id,
          title,
          error: err instanceof Error ? err.message : 'Parola doğrulanamadı veya içerik çözülemedi.',
        });
      }
      continue;
    }

    try {
      const content = formatNoteForExport(note, {
        format: options.format,
        includeFrontmatter: options.includeFrontmatter,
      });
      files.push({
        noteId: note.id,
        title,
        filename: sanitizeExportFilename(title, options.format),
        content,
        mimeType: options.format === 'txt' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8',
        encrypted: false,
      });
    } catch (err) {
      errors.push({
        noteId: note.id,
        title,
        error: err instanceof Error ? err.message : 'Dışa aktarım başarısız oldu.',
      });
    }
  }

  return { files, skipped, errors };
}

/**
 * Metin tabanlı bir dışa aktarım dosyasını tarayıcı/WebView üzerinden indirir.
 */
export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
