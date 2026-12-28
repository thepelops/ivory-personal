import type { Note } from '../../types/note';
import { readLocalPdf, saveLocalPdf } from '../../components/Canvas/pdfStore';
import { WorkspaceEngine } from './engine';
import { canonical, createManifest, decode, encode, materialize, readManifest, readRevision, revisionPath, sha256, validatePayload, type Manifest, type Payload, type Revision } from './model';

export interface AssetReference { path?: string; mime: string; name?: string }
export type PortableNote = Note & { workspaceAssets?: Record<string, AssetReference> };
export interface TransferReport { notes: number; folders: number; tasks?: number; assets: number; missing: string[]; warnings: string[] }
interface BackupFile { path: string; data: string; sha256: string; size: number }
export interface Backup { format: 'ivory-backup'; schemaVersion: 1; createdAt: number; manifest: Manifest; files: BackupFile[] }

export function toBase64(bytes: Uint8Array) {
  let text = ''; for (let i = 0; i < bytes.length; i += 16384) text += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(text);
}
export function fromBase64(text: string) { return Uint8Array.from(atob(text), c => c.charCodeAt(0)); }

export async function packNote(engine: WorkspaceEngine, source: Note, pdfReader: (id: string) => Promise<ArrayBuffer | Uint8Array | undefined> = async id => (await readLocalPdf(id))?.bytes): Promise<{ note: PortableNote; missing: string[] }> {
  const note: PortableNote = structuredClone(source);
  const assets = { ...note.workspaceAssets }; const missing: string[] = [];
  if (note.canvasElements) for (const el of note.canvasElements) {
    if (el.type !== 'image') continue;
    const key = `image:${el.id}`;
    if (el.imageData?.startsWith('data:')) {
      const match = /^data:(image\/[\w.+-]+);base64,([\s\S]*)$/.exec(el.imageData);
      if (!match) throw new Error('Görsel biçimi desteklenmiyor.');
      const extension = ({ 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' } as Record<string, string>)[match[1]] || match[1].split('/')[1];
      assets[key] = { path: await engine.putAsset(fromBase64(match[2]), extension), mime: match[1] };
      delete el.imageData;
    } else if (!el.imageData && !assets[key]?.path) { missing.push(`Görsel: ${el.id}`); }
  }
  for (const pdf of note.localPdfs || []) {
    const key = `pdf:${pdf.id}`;
    if (assets[key]?.path) {
      if (!await engine.asset(assets[key].path)) missing.push(`PDF: ${pdf.name}`);
      continue; // A known immutable reference is authoritative even before delivery.
    }
    const bytes = await pdfReader(pdf.id);
    if (bytes) assets[key] = { path: await engine.putAsset(new Uint8Array(bytes), 'pdf'), mime: 'application/pdf', name: pdf.name };
    else { assets[key] = { mime: 'application/pdf', name: pdf.name }; missing.push(`PDF: ${pdf.name}`); }
  }
  note.workspaceAssets = assets;
  return { note, missing };
}

export async function hydrateNote(engine: WorkspaceEngine, stored: PortableNote): Promise<{ note: PortableNote; missing: string[] }> {
  const note = structuredClone(stored), missing: string[] = [];
  for (const [key, ref] of Object.entries(note.workspaceAssets || {})) {
    const bytes = ref.path ? await engine.asset(ref.path) : undefined;
    if (!bytes) { missing.push(ref.name || key); continue; }
    if (key.startsWith('image:')) {
      const el = note.canvasElements?.find(e => e.id === key.slice(6));
      if (el) el.imageData = `data:${ref.mime};base64,${toBase64(bytes)}`;
    } else if (key.startsWith('pdf:')) {
      const id = key.slice(4);
      const existing = await readLocalPdf(id);
      const hash = await sha256(bytes);
      if (existing?.contentHash !== hash) await saveLocalPdf({ name: ref.name || 'Belge.pdf', size: bytes.length, bytes: new Uint8Array(bytes).buffer, contentHash: hash, addedAt: Date.now() }, id);
    }
  }
  return { note, missing };
}

export async function migrateLegacy(engine: WorkspaceEngine, source: unknown, pdfReader: (id: string) => Promise<ArrayBuffer | Uint8Array | undefined> = async id => (await readLocalPdf(id, 'ivory-canvas-pdfs'))?.bytes): Promise<TransferReport> {
  if (!source || typeof source !== 'object' || !Array.isArray((source as { notes?: unknown }).notes)) throw new Error('Geçerli bir Ivory çalışma alanı JSON dosyası seçin.');
  const input = source as { notes: Note[]; folders?: unknown[] };
  if (input.folders !== undefined && !Array.isArray(input.folders)) throw new Error('Klasör listesi geçersiz.');
  const payloads = [...input.notes.map(value => ({ kind: 'note', value })), ...(input.folders || []).map(value => ({ kind: 'folder', value }))];
  const ids = new Set<string>();
  for (const payload of payloads) {
    validatePayload(payload);
    if (ids.has(payload.value.id)) throw new Error('Tekrarlanan kayıt kimliği.');
    ids.add(payload.value.id);
  }
  if ((await engine.snapshot()).size) throw new Error('Aktarım için boş bir çalışma alanı gerekir.');
  const report: TransferReport = { notes: input.notes.length, folders: input.folders?.length || 0, assets: 0, missing: [], warnings: [] };
  for (const raw of payloads) {
    const payload = raw as Payload;
    if (payload.kind === 'note') {
      const packed = await packNote(engine, payload.value, pdfReader);
      report.missing.push(...packed.missing); payload.value = packed.note;
      for (const relation of [payload.value.folderId, payload.value.notebookId, payload.value.sourceNoteId, ...(payload.value.linkedIds || [])]) if (relation && !ids.has(relation)) report.warnings.push(`${payload.value.title}: ilişki bulunamadı (${relation})`);
    }
    await engine.commit(payload);
  }
  report.assets = (await engine.local.files()).filter(f => f.path.startsWith('assets/')).length;
  return report;
}

async function ensureComplete(engine: WorkspaceEngine) {
  for (const state of (await engine.snapshot()).values()) {
    if (state.pending.length) throw new Error('Eksik ebeveyn sürümler var; tam yedek hazırlanamadı.');
  }
  // Include assets needed by every historical revision, not only current heads.
  for (const r of await engine.revisions()) {
    if (r.payload.kind === 'note') {
      const note = r.payload.value as PortableNote;
      for (const ref of Object.values(note.workspaceAssets || {})) if (!ref.path || !await engine.asset(ref.path)) throw new Error(`Eksik ek dosya: ${ref.name || 'görsel'}`);
      for (const pdf of note.localPdfs || []) if (!note.workspaceAssets?.[`pdf:${pdf.id}`]?.path) throw new Error(`Eksik PDF: ${pdf.name}`);
      for (const el of note.canvasElements || []) if (el.type === 'image' && !el.imageData && !note.workspaceAssets?.[`image:${el.id}`]?.path) throw new Error(`Eksik görsel: ${el.id}`);
    } else if (r.payload.kind === 'payment-plan') {
      const logoPath = r.payload.value.logoAssetPath;
      if (logoPath && !await engine.asset(logoPath)) throw new Error(`Eksik ödeme logosu: ${r.payload.value.name}`);
    } else if (r.payload.kind === 'task') {
      // Task revisions carry no external asset references; validated via readRevision/validatePayload.
    }
  }
}

export async function createBackup(engine: WorkspaceEngine): Promise<Backup> {
  // A local snapshot is complete independently of publication. The pending queue
  // is included; the UI labels this as a device backup, not a remote sync result.
  await ensureComplete(engine);
  const files = await engine.local.files();
  const backup: Backup = { format: 'ivory-backup', schemaVersion: 1, createdAt: Date.now(), manifest: engine.manifest, files: await Promise.all(files.map(async f => ({ path: f.path, data: toBase64(f.bytes), sha256: await sha256(f.bytes), size: f.bytes.length }))) };
  await verifyBackup(backup); // Validate the frozen set, including commits arriving during preparation.
  return backup;
}

export async function verifyBackup(value: unknown): Promise<{ manifest: Manifest; files: { path: string; bytes: Uint8Array }[] }> {
  const b = value as Backup;
  if (!b || b.format !== 'ivory-backup' || b.schemaVersion !== 1 || !Array.isArray(b.files)) throw new Error('Yedek biçimi veya sürümü desteklenmiyor.');
  const manifest = readManifest(JSON.stringify(b.manifest));
  const files: { path: string; bytes: Uint8Array }[] = []; const paths = new Set<string>(); const revisions: Revision[] = [];
  for (const f of b.files) {
    if (!f || typeof f.path !== 'string' || typeof f.data !== 'string' || paths.has(f.path)) throw new Error('Yedek dosya listesi geçersiz.');
    const bytes = fromBase64(f.data);
    if (bytes.length !== f.size || await sha256(bytes) !== f.sha256) throw new Error('Yedek bütünlük denetimi başarısız.');
    if (f.path === 'workspace.json') {
      if (canonical(readManifest(decode(bytes))) !== canonical(manifest)) throw new Error('Yedek kimliği uyuşmuyor.');
    } else if (f.path.startsWith('records/')) {
      const r = await readRevision(decode(bytes), manifest.workspaceId);
      if (!r || revisionPath(r) !== f.path) throw new Error('Yedek sürümü geçersiz.');
      revisions.push(r);
    } else {
      const match = /^assets\/([a-f0-9]{64})\.[a-z0-9]{1,8}$/.exec(f.path);
      if (!match || match[1] !== await sha256(bytes)) throw new Error('Yedek ek dosyası geçersiz.');
    }
    paths.add(f.path); files.push({ path: f.path, bytes });
  }
  if (!paths.has('workspace.json')) throw new Error('Çalışma alanı bilgisi eksik.');
  for (const state of materialize(revisions).values()) if (state.pending.length) throw new Error('Yedekte ebeveyn sürümler eksik.');
  for (const r of revisions) {
    if (r.payload.kind === 'note') {
      const note = r.payload.value as PortableNote;
      for (const ref of Object.values(note.workspaceAssets || {})) if (!ref.path || !paths.has(ref.path)) throw new Error('Yedekte ek dosya eksik.');
      for (const pdf of note.localPdfs || []) if (!note.workspaceAssets?.[`pdf:${pdf.id}`]?.path) throw new Error('Yedekte PDF eksik.');
      for (const el of note.canvasElements || []) if (el.type === 'image' && !el.imageData && !note.workspaceAssets?.[`image:${el.id}`]?.path) throw new Error('Yedekte görsel eksik.');
    } else if (r.payload.kind === 'payment-plan') {
      const logoPath = r.payload.value.logoAssetPath;
      if (logoPath && !paths.has(logoPath)) throw new Error('Yedekte ödeme logosu eksik.');
    } else if (r.payload.kind === 'task') {
      // Task revisions carry no external asset references; already validated via readRevision.
    }
  }
  return { manifest, files };
}

export async function restoreBackup(backup: unknown): Promise<WorkspaceEngine> {
  const verified = await verifyBackup(backup);
  // A fresh identity isolates restoration from an existing/synced workspace.
  const manifest = createManifest(`${verified.manifest.name} (geri yüklenen)`);
  const engine = await WorkspaceEngine.open(manifest);
  const files: { path: string; bytes: Uint8Array; pending: boolean }[] = [];
  for (const file of verified.files) {
    if (file.path === 'workspace.json') continue;
    let bytes = file.bytes;
    if (file.path.startsWith('records/')) {
      const r = (await readRevision(decode(bytes), verified.manifest.workspaceId))!;
      const { integrity: _, ...body } = { ...r, workspaceId: manifest.workspaceId };
      bytes = encode({ ...body, integrity: await sha256(encode(body)) });
    }
    files.push({ path: file.path, bytes, pending: true });
  }
  await engine.local.put(files); return engine;
}
