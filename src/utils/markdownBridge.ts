import type { Folder, Note, NoteFont } from '../types/note';

/** Common YAML frontmatter contract shared across import, export, and graph resolution. */
export interface MarkdownFrontmatter {
  title?: string;
  tags?: string[];
  aliases?: string[];
  'ivory-font'?: string;
  'ivory-font-size'?: number;
  'ivory-accent'?: string;
  'ivory-encrypted'?: boolean;
  'ivory-created'?: number | string;
  'ivory-updated'?: number | string;
  extra?: Record<string, string | number | boolean | string[]>;
}

export interface ParsedMarkdownDocument {
  meta: MarkdownFrontmatter;
  body: string;
  hasFrontmatter: boolean;
}

export interface CleanWikiLink {
  /** Normalized link target with alias, heading, and block reference stripped. */
  target: string;
  /** Original inner text inside [[...]]. */
  raw: string;
  /** Optional display alias after `|`. */
  alias?: string;
  /** Optional heading anchor after `#`. */
  heading?: string;
  /** Optional block anchor after `^`. */
  blockId?: string;
}

export interface RelativeNoteLink {
  /** Display label inside `[label](target)`. */
  label: string;
  /** Raw target URL/path without surrounding whitespace. */
  href: string;
  /** Normalized relative path without `#heading` or `?query`. */
  path: string;
  /** Optional heading fragment after `#`. */
  heading?: string;
}

export interface ImportMarkdownFileInput {
  relativePath: string;
  text?: string;
  bytes?: Uint8Array;
  mimeType?: string;
}

export interface StoredAssetCandidate {
  relativePath: string;
  bytes: Uint8Array;
  mimeType: string;
  noteId: string;
  targetRef: string;
}

export interface EncryptedImportEntry {
  note: Note;
  relativePath: string;
  raw: string;
}

export interface MarkdownImportResult {
  notes: Note[];
  folders: Folder[];
  assetsToStore: StoredAssetCandidate[];
  encryptedImports: EncryptedImportEntry[];
  warnings: string[];
  skipped: string[];
}

const MAX_TEXT_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const TEXT_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);
const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
};

const KNOWN_FRONTMATTER_KEYS = new Set([
  'title',
  'tags',
  'aliases',
  'ivory-font',
  'ivory-font-size',
  'ivory-accent',
  'ivory-encrypted',
  'ivory-created',
  'ivory-updated',
]);

/** Turkish-aware case folding used consistently across graph, links, and imports. */
export function normalizeMatchKey(value: string): string {
  return value.trim().toLocaleLowerCase('tr');
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if (first === '"' && last === '"') {
      return trimmed
        .slice(1, -1)
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    }
    if (first === "'" && last === "'") {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
  }
  return trimmed;
}

function stripInlineYamlComment(raw: string): string {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < raw.length) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd();
    }
  }
  return raw;
}

function parseYamlInlineArray(raw: string): string[] {
  const inner = raw.trim().slice(1, -1);
  if (!inner.trim()) return [];
  const items: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < inner.length) {
        current += ch + inner[i + 1];
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      const cleaned = unquoteYamlScalar(current);
      if (cleaned) items.push(cleaned);
      current = '';
    } else {
      current += ch;
    }
  }
  const last = unquoteYamlScalar(current);
  if (last) items.push(last);
  return items;
}

function parseYamlScalar(raw: string): string | number | boolean {
  const cleaned = stripInlineYamlComment(raw).trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    return unquoteYamlScalar(cleaned);
  }
  if (/^(true|false)$/i.test(cleaned)) {
    return cleaned.toLowerCase() === 'true';
  }
  if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return cleaned;
}

function assignFrontmatterValue(
  meta: MarkdownFrontmatter,
  key: string,
  value: string | number | boolean | string[],
): void {
  const normalizedKey = key.trim().toLowerCase();
  if (normalizedKey === 'title') {
    if (value !== '' && value !== null && value !== undefined) {
      meta.title = String(value);
    }
    return;
  }
  if (normalizedKey === 'tags' || normalizedKey === 'aliases') {
    const list = Array.isArray(value)
      ? value.map((item) => item.trim()).filter(Boolean)
      : String(value)
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
    meta[normalizedKey] = Array.from(new Set(list));
    return;
  }
  if (normalizedKey === 'ivory-font') {
    if (typeof value === 'string' && value.trim()) meta['ivory-font'] = value.trim();
    return;
  }
  if (normalizedKey === 'ivory-font-size') {
    const num = typeof value === 'number' ? value : Number(value);
    if (Number.isFinite(num) && num >= 10 && num <= 36) {
      meta['ivory-font-size'] = Math.round(num);
    }
    return;
  }
  if (normalizedKey === 'ivory-accent') {
    if (typeof value === 'string' && value.trim()) meta['ivory-accent'] = value.trim();
    return;
  }
  if (normalizedKey === 'ivory-encrypted') {
    if (typeof value === 'boolean') meta['ivory-encrypted'] = value;
    else if (typeof value === 'string') meta['ivory-encrypted'] = value.toLowerCase() === 'true';
    return;
  }
  if (normalizedKey === 'ivory-created' || normalizedKey === 'ivory-updated') {
    if (typeof value === 'number' && Number.isFinite(value)) {
      meta[normalizedKey] = value;
    } else if (typeof value === 'string' && value.trim()) {
      meta[normalizedKey] = value.trim();
    }
    return;
  }
  if (!KNOWN_FRONTMATTER_KEYS.has(normalizedKey)) {
    meta.extra = { ...(meta.extra || {}), [key.trim()]: value };
  }
}

/** Parse YAML frontmatter block safely without external dependencies. */
export function parseMarkdownFrontmatter(raw: string): ParsedMarkdownDocument {
  if (!raw) return { meta: {}, body: '', hasFrontmatter: false };
  const withoutBom = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(withoutBom);
  if (!match) {
    return { meta: {}, body: withoutBom, hasFrontmatter: false };
  }

  const yamlBlock = match[1];
  const body = withoutBom.slice(match[0].length);
  const meta: MarkdownFrontmatter = {};
  const lines = yamlBlock.split(/\r?\n/);

  let activeListKey: string | null = null;
  let activeList: string[] = [];

  const flushList = () => {
    if (activeListKey) {
      assignFrontmatterValue(meta, activeListKey, activeList);
      activeListKey = null;
      activeList = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (activeListKey && /^\s*-\s+/.test(line)) {
      const itemText = unquoteYamlScalar(stripInlineYamlComment(line.replace(/^\s*-\s+/, '')));
      if (itemText) activeList.push(itemText);
      continue;
    }

    const kvMatch = /^([A-Za-z0-9_-]+)[ \t]*:[ \t]*(.*)$/.exec(line);
    if (!kvMatch) continue;

    flushList();
    const key = kvMatch[1];
    const rest = stripInlineYamlComment(kvMatch[2]).trim();

    if (!rest) {
      activeListKey = key;
      activeList = [];
      continue;
    }

    if (rest.startsWith('[') && rest.endsWith(']')) {
      assignFrontmatterValue(meta, key, parseYamlInlineArray(rest));
      continue;
    }

    assignFrontmatterValue(meta, key, parseYamlScalar(rest));
  }

  flushList();
  return { meta, body, hasFrontmatter: true };
}

function formatYamlScalar(value: string | number | boolean): string {
  if (typeof value === 'boolean' || typeof value === 'number') {
    return String(value);
  }
  const needsQuotes =
    value === '' ||
    /^\s|\s$/.test(value) ||
    /[:#[\]{},&*?|>!%@`"'\\]/.test(value) ||
    /^(true|false|null|~|-?\d+(\.\d+)?)$/i.test(value);
  if (!needsQuotes) return value;
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
}

/** Serialize frontmatter metadata into a clean YAML block using the shared contract keys. */
export function serializeMarkdownFrontmatter(meta: MarkdownFrontmatter): string {
  const lines: string[] = [];
  const pushScalar = (key: string, value: string | number | boolean | undefined) => {
    if (value === undefined || value === null || value === '') return;
    lines.push(`${key}: ${formatYamlScalar(value)}`);
  };
  const pushList = (key: string, values: string[] | undefined) => {
    if (!values || values.length === 0) return;
    const unique = Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
    if (unique.length === 0) return;
    lines.push(`${key}: [${unique.map((item) => formatYamlScalar(item)).join(', ')}]`);
  };

  pushScalar('title', meta.title);
  pushList('tags', meta.tags);
  pushList('aliases', meta.aliases);
  pushScalar('ivory-font', meta['ivory-font']);
  if (
    typeof meta['ivory-font-size'] === 'number' &&
    Number.isFinite(meta['ivory-font-size']) &&
    meta['ivory-font-size'] >= 10 &&
    meta['ivory-font-size'] <= 36
  ) {
    lines.push(`ivory-font-size: ${Math.round(meta['ivory-font-size'])}`);
  }
  pushScalar('ivory-accent', meta['ivory-accent']);
  if (meta['ivory-encrypted'] !== undefined) {
    lines.push(`ivory-encrypted: ${meta['ivory-encrypted'] ? 'true' : 'false'}`);
  }
  pushScalar('ivory-created', meta['ivory-created']);
  pushScalar('ivory-updated', meta['ivory-updated']);

  if (meta.extra) {
    for (const [k, v] of Object.entries(meta.extra)) {
      if (KNOWN_FRONTMATTER_KEYS.has(k.toLowerCase())) continue;
      if (Array.isArray(v)) pushList(k, v);
      else pushScalar(k, v);
    }
  }

  if (lines.length === 0) return '';
  return `---\n${lines.join('\n')}\n---\n`;
}

/**
 * Replaces fenced code blocks and inline code spans with spaces of equal length
 * so link/tag extractors ignore code examples without shifting offsets.
 */
function stripCodeSections(content: string): string {
  if (!content) return '';
  const lines = content.split('\n');
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  const withoutFences = lines.map((line) => {
    const trimmed = line.trimStart();
    if (!fenceChar) {
      const open = /^(`{3,}|~{3,})/.exec(trimmed);
      if (open) {
        fenceChar = open[1][0] as '`' | '~';
        fenceLen = open[1].length;
        return '';
      }
      return line;
    }
    const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
    if (closeRe.test(trimmed)) {
      fenceChar = null;
      fenceLen = 0;
    }
    return '';
  });

  // Remove inline code spans (`...`, ``...``)
  return withoutFences
    .join('\n')
    .replace(/(`+)([^`\n]+?)\1/g, (full) => ' '.repeat(full.length));
}

/**
 * Extracts `[[wikilinks]]` while ignoring fenced/inline code blocks and image embeds `![[...]]`.
 * Splits `[[target#heading^block|alias]]` into clean structured fields.
 */
export function extractWikiLinksClean(content: string): CleanWikiLink[] {
  if (!content) return [];
  const cleaned = stripCodeSections(content);
  const wikiRegex = /(?<!!)\[\[([^\]\r\n]+)\]\]/g;
  const results: CleanWikiLink[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = wikiRegex.exec(cleaned)) !== null) {
    const raw = match[1].trim();
    if (!raw) continue;

    let alias: string | undefined;
    let targetPart = raw;
    const pipeIndex = raw.indexOf('|');
    if (pipeIndex !== -1) {
      targetPart = raw.slice(0, pipeIndex).trim();
      const rawAlias = raw.slice(pipeIndex + 1).trim();
      if (rawAlias) alias = rawAlias;
    }

    let blockId: string | undefined;
    const caretIndex = targetPart.indexOf('^');
    if (caretIndex !== -1) {
      const rawBlock = targetPart.slice(caretIndex + 1).trim();
      if (rawBlock) blockId = rawBlock;
      targetPart = targetPart.slice(0, caretIndex).trim();
    }

    let heading: string | undefined;
    const hashIndex = targetPart.indexOf('#');
    if (hashIndex !== -1) {
      const rawHeading = targetPart.slice(hashIndex + 1).trim();
      if (rawHeading) heading = rawHeading;
      targetPart = targetPart.slice(0, hashIndex).trim();
    }

    const target = targetPart.replace(/\.md$/i, '').trim();
    if (!target) continue;

    const dedupeKey = `${normalizeMatchKey(target)}|${heading || ''}|${blockId || ''}|${alias || ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const entry: CleanWikiLink = { target, raw };
    if (alias) entry.alias = alias;
    if (heading) entry.heading = heading;
    if (blockId) entry.blockId = blockId;
    results.push(entry);
  }

  return results;
}

/** Convenience wrapper returning deduplicated clean target titles from `[[wikilinks]]`. */
export function extractWikiLinks(content: string): string[] {
  const seen = new Set<string>();
  const targets: string[] = [];
  for (const link of extractWikiLinksClean(content)) {
    const key = normalizeMatchKey(link.target);
    if (!seen.has(key)) {
      seen.add(key);
      targets.push(link.target);
    }
  }
  return targets;
}

/**
 * Extracts inline `#etiket` tags (including Turkish letters and nested `/` segments)
 * while ignoring code blocks, markdown headings, URLs, and hex color codes.
 */
export function extractInlineTags(content: string): string[] {
  if (!content) return [];
  let cleaned = stripCodeSections(content);
  // Remove markdown links `[text](url)` and wikilinks `[[target#heading]]`
  cleaned = cleaned.replace(/\[\[[^\]\r\n]+\]\]/g, ' ');
  cleaned = cleaned.replace(/\[[^\]\r\n]*\]\([^)\r\n]*\)/g, ' ');
  // Remove raw URLs so `#fragment` is not treated as a tag
  cleaned = cleaned.replace(/https?:\/\/\S+/gi, ' ');

  const tagRegex = /(^|[\s([{"'.,;:!?])#([A-Za-zçÇğĞıİöÖşŞüÜ][A-Za-z0-9çÇğĞıİöÖşŞüÜ_/-]*)/g;
  const seen = new Set<string>();
  const tags: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(cleaned)) !== null) {
    const rawTag = match[2].replace(/[/-]+$/, '');
    if (!rawTag) continue;
    // Skip CSS-style hex colors like #fff, #1e293b, #aabbccdd
    if (/^[0-9a-f]{3}([0-9a-f]{1}|[0-9a-f]{3}|[0-9a-f]{5})?$/i.test(rawTag)) continue;
    const key = normalizeMatchKey(rawTag);
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(rawTag);
    }
  }

  return tags;
}

function isExternalOrSpecialHref(href: string): boolean {
  return /^(?:https?:|mailto:|tel:|data:|javascript:|vbscript:|file:|\/\/)/i.test(href);
}

function normalizeRelativePath(rawPath: string): string {
  let decoded = rawPath.replace(/\\/g, '/').trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep original string if URI decoding fails
  }
  const parts = decoded.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.join('/');
}

/**
 * Extracts relative note links such as `[not](./hedef.md)` or `[not](klasor/hedef.md)`.
 * Excludes external URLs, anchors, and image embeds.
 */
export function extractRelativeNoteLinks(content: string): RelativeNoteLink[] {
  if (!content) return [];
  const cleaned = stripCodeSections(content);
  const linkRegex = /(?<!!)\[([^\]\r\n]+)\]\(([^)\r\n]+)\)/g;
  const results: RelativeNoteLink[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = linkRegex.exec(cleaned)) !== null) {
    const label = match[1].trim();
    const rawTarget = match[2].trim().replace(/^<|>$/g, '');
    if (!rawTarget || rawTarget.startsWith('#') || isExternalOrSpecialHref(rawTarget)) continue;

    // Strip optional title suffix like `(./note.md "Title")`
    const targetNoTitle = rawTarget.split(/\s+["']/)[0].trim();
    const hashIdx = targetNoTitle.indexOf('#');
    const heading = hashIdx !== -1 ? targetNoTitle.slice(hashIdx + 1).trim() || undefined : undefined;
    const withoutHash = hashIdx !== -1 ? targetNoTitle.slice(0, hashIdx) : targetNoTitle;
    const withoutQuery = withoutHash.split('?')[0].trim();
    if (!withoutQuery) continue;

    const lower = withoutQuery.toLowerCase();
    const isNoteExt = lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt');
    const isImageExt = Object.keys(IMAGE_MIME_BY_EXT).some((ext) => lower.endsWith(ext));
    if (isImageExt || !isNoteExt) continue;

    const normalizedPath = normalizeRelativePath(withoutQuery);
    if (!normalizedPath) continue;

    const key = `${normalizeMatchKey(normalizedPath)}#${heading || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const entry: RelativeNoteLink = { label, href: rawTarget, path: normalizedPath };
    if (heading) entry.heading = heading;
    results.push(entry);
  }

  return results;
}

function getExtension(path: string): string {
  const dot = path.lastIndexOf('.');
  if (dot === -1) return '';
  return path.slice(dot).toLowerCase();
}

function getBasenameWithoutExt(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  const base = slash === -1 ? normalized : normalized.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  return dot === -1 ? base : base.slice(0, dot);
}

function resolveRelativeAssetPath(fromNotePath: string, refPath: string): string {
  const cleanRef = refPath.replace(/\\/g, '/').split('#')[0].split('?')[0].trim();
  const baseDirParts = normalizeRelativePath(fromNotePath).split('/').slice(0, -1);
  const combined = cleanRef.startsWith('/') ? cleanRef.slice(1) : [...baseDirParts, cleanRef].join('/');
  return normalizeRelativePath(combined);
}

function parseTimestamp(value: number | string | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function safeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `imp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isUnsafeRelativePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  if (normalized.includes('\0')) return true;
  if (/^[a-zA-Z]:/.test(normalized)) return true;
  return normalized.split('/').some((part) => part === '..');
}

function extractLocalImageRefs(content: string): string[] {
  const cleaned = stripCodeSections(content);
  const refs: string[] = [];
  const seen = new Set<string>();

  // Standard markdown images: ![alt](./image.png)
  const mdImgRegex = /!\[[^\]\r\n]*\]\(([^)\r\n]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = mdImgRegex.exec(cleaned)) !== null) {
    const raw = match[1].trim().split(/\s+["']/)[0].replace(/^<|>$/g, '');
    if (!raw || isExternalOrSpecialHref(raw)) continue;
    if (!seen.has(raw)) {
      seen.add(raw);
      refs.push(raw);
    }
  }

  // Obsidian-style image embeds: ![[image.png]] or ![[folder/image.png|300]]
  const wikiEmbedRegex = /!\[\[([^\]\r\n]+)\]\]/g;
  while ((match = wikiEmbedRegex.exec(cleaned)) !== null) {
    const raw = match[1].split('|')[0].trim();
    if (!raw) continue;
    const ext = getExtension(raw);
    if (ext && IMAGE_MIME_BY_EXT[ext] && !seen.has(raw)) {
      seen.add(raw);
      refs.push(raw);
    }
  }

  return refs;
}

/**
 * Pure, UI-independent batch importer for external `.md`/`.markdown`/`.txt` folders and image assets.
 * Preserves YAML frontmatter metadata, creates missing folder hierarchy, separates `ivory-encrypted: true`
 * notes without scanning their body, and collects local relative images for the asset store.
 */
export function importMarkdownFiles(
  files: ImportMarkdownFileInput[],
  existingFolders: Folder[],
  existingNotes: Note[],
): MarkdownImportResult {
  const warnings: string[] = [];
  const skipped: string[] = [];
  const createdFolders: Folder[] = [];
  const importedNotes: Note[] = [];
  const assetsToStore: StoredAssetCandidate[] = [];
  const encryptedImports: EncryptedImportEntry[] = [];

  // Map existing folder hierarchy by `parentId::normalizedName`
  const folderLookup = new Map<string, Folder>();
  for (const f of existingFolders) {
    folderLookup.set(`${f.parentId ?? ''}::${normalizeMatchKey(f.name)}`, f);
  }

  const ensureFolderPath = (dirParts: string[]): string | null => {
    if (dirParts.length === 0) return null;
    let parentId: string | null = null;
    for (const part of dirParts) {
      const cleanName = part.trim();
      if (!cleanName) continue;
      const key = `${parentId ?? ''}::${normalizeMatchKey(cleanName)}`;
      const existing = folderLookup.get(key);
      if (existing) {
        parentId = existing.id;
        continue;
      }
      const nextFolder: Folder = {
        id: safeId(),
        name: cleanName,
        parentId,
      };
      folderLookup.set(key, nextFolder);
      createdFolders.push(nextFolder);
      parentId = nextFolder.id;
    }
    return parentId;
  };

  // Index image files in this batch by normalized path and basename
  const imageByPath = new Map<string, { relativePath: string; bytes: Uint8Array; mimeType: string }>();
  const imageByName = new Map<string, { relativePath: string; bytes: Uint8Array; mimeType: string }>();
  const textFiles: Array<{ normalizedPath: string; text: string }> = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (const input of files) {
    if (!input.relativePath || isUnsafeRelativePath(input.relativePath)) {
      skipped.push(input.relativePath || '(geçersiz yol)');
      warnings.push(`Güvenli olmayan yol atlandı: ${input.relativePath}`);
      continue;
    }

    const normalizedPath = normalizeRelativePath(input.relativePath);
    if (!normalizedPath) {
      skipped.push(input.relativePath);
      continue;
    }

    const ext = getExtension(normalizedPath);
    const imageMime = IMAGE_MIME_BY_EXT[ext] || (input.mimeType?.startsWith('image/') ? input.mimeType : undefined);

    if (imageMime && input.bytes) {
      if (input.bytes.byteLength > MAX_IMAGE_BYTES) {
        warnings.push(`Görsel boyutu sınırı aşıldı (${normalizedPath}).`);
        skipped.push(normalizedPath);
        continue;
      }
      const entry = { relativePath: normalizedPath, bytes: input.bytes, mimeType: imageMime };
      imageByPath.set(normalizeMatchKey(normalizedPath), entry);
      const fileName = normalizedPath.split('/').pop() || normalizedPath;
      if (!imageByName.has(normalizeMatchKey(fileName))) {
        imageByName.set(normalizeMatchKey(fileName), entry);
      }
      continue;
    }

    if (!TEXT_EXTENSIONS.has(ext)) {
      skipped.push(normalizedPath);
      continue;
    }

    if (input.bytes && input.bytes.byteLength > MAX_TEXT_BYTES) {
      warnings.push(`Dosya çok büyük olduğu için atlandı: ${normalizedPath}`);
      skipped.push(normalizedPath);
      continue;
    }

    const text = input.text ?? (input.bytes ? decoder.decode(input.bytes) : undefined);
    if (text === undefined) {
      skipped.push(normalizedPath);
      continue;
    }
    if (text.length > MAX_TEXT_BYTES) {
      warnings.push(`Dosya çok büyük olduğu için atlandı: ${normalizedPath}`);
      skipped.push(normalizedPath);
      continue;
    }

    textFiles.push({ normalizedPath, text });
  }

  const existingBySourcePath = new Map<string, Note>();
  for (const note of existingNotes) {
    if (note.sourcePath) {
      existingBySourcePath.set(normalizeMatchKey(note.sourcePath), note);
    }
  }

  const now = Date.now();
  for (const file of textFiles) {
    const parts = file.normalizedPath.split('/');
    const dirParts = parts.slice(0, -1);
    const folderId = ensureFolderPath(dirParts);
    const parsed = parseMarkdownFrontmatter(file.text);
    const { meta, body } = parsed;

    const fallbackTitle = getBasenameWithoutExt(file.normalizedPath) || 'Adsız Not';
    const title = (meta.title?.trim() || fallbackTitle).trim();
    const isEncrypted = meta['ivory-encrypted'] === true;

    const createdAt = parseTimestamp(meta['ivory-created'], now);
    const updatedAt = parseTimestamp(meta['ivory-updated'], createdAt);
    const noteId = existingBySourcePath.get(normalizeMatchKey(file.normalizedPath))?.id || safeId();

    const frontmatterTags = meta.tags || [];
    const mergedTags = isEncrypted
      ? Array.from(new Set(frontmatterTags))
      : Array.from(new Set([...frontmatterTags, ...extractInlineTags(body)]));

    const note: Note = {
      id: noteId,
      kind: 'note',
      title,
      content: body,
      folderId,
      tags: mergedTags,
      ...(meta.aliases && meta.aliases.length > 0 ? { aliases: meta.aliases } : {}),
      sourcePath: file.normalizedPath,
      isFavorite: false,
      isPinned: false,
      isLocked: isEncrypted,
      createdAt,
      updatedAt,
      font: (meta['ivory-font'] || 'sans') as NoteFont,
      ...(meta['ivory-font-size'] !== undefined ? { fontSize: meta['ivory-font-size'] } : {}),
      ...(meta['ivory-accent'] ? { accentColor: meta['ivory-accent'] } : {}),
      mode: 'document',
    };

    if (isEncrypted) {
      encryptedImports.push({
        note,
        relativePath: file.normalizedPath,
        raw: file.text,
      });
      importedNotes.push(note);
      continue;
    }

    // Collect local relative image references from the same batch
    for (const ref of extractLocalImageRefs(body)) {
      const resolvedPath = resolveRelativeAssetPath(file.normalizedPath, ref);
      const matchedAsset =
        imageByPath.get(normalizeMatchKey(resolvedPath)) ||
        imageByName.get(normalizeMatchKey(ref.split('/').pop() || ref));
      if (matchedAsset) {
        assetsToStore.push({
          relativePath: matchedAsset.relativePath,
          bytes: matchedAsset.bytes,
          mimeType: matchedAsset.mimeType,
          noteId: note.id,
          targetRef: ref,
        });
      } else {
        warnings.push(`${title}: yerel görsel bulunamadı (${ref})`);
      }
    }

    importedNotes.push(note);
  }

  return {
    notes: importedNotes,
    folders: createdFolders,
    assetsToStore,
    encryptedImports,
    warnings,
    skipped,
  };
}
