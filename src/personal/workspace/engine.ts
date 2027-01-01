import { createManifest, createRevision, decode, encode, materialize, readManifest, readRevision, revisionPath, sha256, type Manifest, type Payload, type RecordState, type Revision } from './model';
import { LocalStore, readPreference, writePreference } from './local';
import type { WorkspaceDirectory } from './directory';

const verifiedRevisionCache = new Map<string, { bytes: Uint8Array; revision: Revision | null }>();
const verifiedAssetHashes = new WeakMap<Uint8Array, string>();

async function fastSha256(bytes: Uint8Array, cacheable = false): Promise<string> {
  if (cacheable) {
    const cached = verifiedAssetHashes.get(bytes);
    if (cached) return cached;
  }
  const digest = await sha256(bytes);
  if (cacheable) verifiedAssetHashes.set(bytes, digest);
  return digest;
}

function directoryIdentity(directory: WorkspaceDirectory): string | undefined {
  const candidate = directory as WorkspaceDirectory & { treeUri?: unknown; workspaceId?: unknown };
  if (typeof candidate.treeUri === 'string' && candidate.treeUri.length > 0) {
    return `android-saf:${candidate.treeUri}`;
  }
  if (typeof candidate.workspaceId === 'string' && candidate.workspaceId.length > 0) {
    return `internal-vault:${candidate.workspaceId}`;
  }
  return undefined;
}

export interface CommitOptions {
  coalesceWindowMs?: number;
}

export class WorkspaceEngine {
  readonly local: LocalStore;
  private directory?: WorkspaceDirectory;
  private tail: Promise<unknown> = Promise.resolve();
  private scannedPaths = new Set<string>();
  private snapshotCache?: { version: number; revisions: Revision[]; states: Map<string, RecordState> };
  private constructor(readonly manifest: Manifest, readonly deviceId: string) { this.local = new LocalStore(manifest.workspaceId); }
  static async create(name: string) { return this.open(createManifest(name)); }
  static async open(manifest: Manifest) {
    readManifest(JSON.stringify(manifest));
    let device = await readPreference<string>('device-id');
    if (!device) { device = crypto.randomUUID(); await writePreference('device-id', device); }
    const engine = new WorkspaceEngine(manifest, device);
    const existing = await engine.local.get('workspace.json');
    if (existing && decode(existing.bytes) !== decode(encode(manifest))) throw new Error('Çalışma alanı kimliği başka bir kayda ait.');
    if (!existing) await engine.local.put([{ path: 'workspace.json', bytes: encode(manifest), pending: true }]);
    return engine;
  }
  private serial<T>(work: () => Promise<T>): Promise<T> { const task = this.tail.then(work); this.tail = task.catch(() => undefined); return task; }
  get folderName() { return this.directory?.name; }
  get attachedDirectory() { return this.directory; }
  private lastDirPrefKey() { return `last-synced-dir:${this.manifest.workspaceId}`; }
  async cachedPendingCount() {
    return this.local.cachedPendingCount();
  }
  async pendingCount() {
    return this.local.pendingCount();
  }
  async revisions(): Promise<Revision[]> {
    const version = this.local.version();
    if (this.snapshotCache && this.snapshotCache.version === version) {
      return this.snapshotCache.revisions;
    }
    const result: Revision[] = [];
    for (const file of await this.local.filesWithPrefix('records/')) {
      const cacheKey = `${this.manifest.workspaceId}/${file.path}`;
      const cached = verifiedRevisionCache.get(cacheKey);
      let r: Revision | null;
      if (cached && cached.bytes === file.bytes) {
        r = cached.revision;
      } else {
        r = await readRevision(decode(file.bytes), this.manifest.workspaceId);
        verifiedRevisionCache.set(cacheKey, { bytes: file.bytes, revision: r });
      }
      if (r) result.push(r);
    }
    const states = materialize(result);
    this.snapshotCache = { version, revisions: result, states };
    return result;
  }
  async snapshot(): Promise<Map<string, RecordState>> {
    const version = this.local.version();
    if (this.snapshotCache && this.snapshotCache.version === version) {
      return this.snapshotCache.states;
    }
    await this.revisions();
    return this.snapshotCache!.states;
  }
  async commit(payload: Payload, parents?: string[], deleted = false, expectedHeads?: string[], options?: CommitOptions): Promise<Revision> {
    return this.serial(async () => {
      const state = (await this.snapshot()).get(payload.value.id);
      if (expectedHeads && [...expectedHeads].sort().join(',') !== (state?.heads.map(h => h.revisionId).sort().join(',') || '')) throw new Error('Karşılaştırma sırasında yeni sürüm geldi; sürümleri yeniden inceleyin.');
      if (!parents && state?.conflicted) throw new Error('Önce bu kaydın sürüm çakışmasını çözün.');

      let effectiveParents = parents ?? state?.heads.map(h => h.revisionId) ?? [];
      let replaces: string | undefined;

      const coalesceWindow = options?.coalesceWindowMs ?? 0;
      if (
        coalesceWindow > 0 &&
        !deleted &&
        !expectedHeads &&
        state &&
        !state.conflicted &&
        state.heads.length === 1 &&
        state.pending.length === 0
      ) {
        const head = state.heads[0];
        const matchesParent = !parents || (parents.length === 1 && parents[0] === head.revisionId);
        if (
          matchesParent &&
          !head.deleted &&
          head.deviceId === this.deviceId &&
          Date.now() - head.timestamp <= coalesceWindow
        ) {
          const headPath = revisionPath(head);
          const headFile = await this.local.get(headPath);
          if (headFile?.pending) {
            effectiveParents = head.parentRevisionIds;
            replaces = headPath;
          }
        }
      }

      const r = await createRevision(this.manifest.workspaceId, payload, effectiveParents, this.deviceId, deleted);
      const path = revisionPath(r);
      const bytes = encode(r);
      verifiedRevisionCache.set(`${this.manifest.workspaceId}/${path}`, { bytes, revision: r });
      if (replaces) verifiedRevisionCache.delete(`${this.manifest.workspaceId}/${replaces}`);
      await this.local.put([{ path, bytes, pending: true, ...(replaces ? { replaces } : {}) }]);
      return r;
    });
  }
  async attach(directory: WorkspaceDirectory) {
    return this.serial(async () => {
      await this.checkDirectory(directory);
      const dirKey = directoryIdentity(directory);
      const sameInMemory = this.directory === directory;
      const lastDir = dirKey ? await readPreference<string | null>(this.lastDirPrefKey()) : null;
      this.directory = directory;
      this.scannedPaths.clear();
      // Skip rewriting pending flags when re-attaching the exact same persistent
      // destination so already-synced files are not re-queued on every cold start.
      if (sameInMemory || (dirKey && lastDir === dirKey)) {
        return;
      }
      // A newly selected destination must receive every local file, even if it was
      // previously published to another folder.
      const toMark = (await this.local.files())
        .filter(f => !f.pending)
        .map(f => ({ ...f, pending: true }));
      if (toMark.length > 0) {
        await this.local.put(toMark);
      }
      if (dirKey) {
        await writePreference(this.lastDirPrefKey(), dirKey);
      }
    });
  }
  async detach() {
    return this.serial(async () => {
      this.directory = undefined;
      this.scannedPaths.clear();
      await writePreference(this.lastDirPrefKey(), null);
    });
  }
  private async checkDirectory(directory = this.directory) {
    if (!directory) return;
    const bytes = await directory.read('workspace.json');
    if (bytes) {
      const other = readManifest(decode(bytes));
      if (other.workspaceId !== this.manifest.workspaceId) throw new Error('Seçilen klasör farklı bir çalışma alanına ait.');
    }
  }
  async publish(): Promise<void> {
    return this.serial(async () => {
      if (!this.directory) return;
      await this.checkDirectory();
      const files = (await this.local.pendingFiles()).sort((a, b) => a.path === 'workspace.json' ? -1 : b.path === 'workspace.json' ? 1 : a.path.localeCompare(b.path));
      for (const file of files) {
        const existing = await this.directory.read(file.path);
        const fileHash = await fastSha256(file.bytes, true);
        if (existing && await sha256(existing) !== fileHash) {
          // A pretty-printed manifest is equivalent; revisions and assets are immutable.
          if (file.path === 'workspace.json') {
            if (JSON.stringify(readManifest(decode(existing))) !== JSON.stringify(this.manifest)) throw new Error('Klasörün çalışma alanı bilgisi farklı.');
          } else {
            const validOther = file.path.startsWith('records/') && await readRevision(decode(existing), this.manifest.workspaceId);
            if (validOther) throw new Error('Klasörde aynı kimlikle farklı geçerli bir dosya var; üzerine yazılmadı.');
            // Only locally pending immutable paths can be repaired. A complete,
            // valid differing revision is never replaced.
            await this.directory.write(file.path, file.bytes);
          }
        } else if (!existing) await this.directory.write(file.path, file.bytes);
        const check = await this.directory.read(file.path);
        if (!check || (file.path !== 'workspace.json' && await sha256(check) !== fileHash)) throw new Error('Klasöre yazılan dosya doğrulanamadı.');
        await this.local.put([{ ...file, pending: false }]);
        if (file.path.startsWith('records/')) this.scannedPaths.add(file.path);
      }
    });
  }
  async scan(): Promise<string[]> {
    return this.serial(async () => {
      if (!this.directory) return [];
      await this.checkDirectory();
      const warnings: string[] = [];
      for (const path of await this.directory.list('records')) {
        if (!path.startsWith('records/') || !path.endsWith('.json')) continue;
        if (this.scannedPaths.has(path) && await this.local.get(path)) continue;
        try {
          const bytes = await this.directory.read(path);
          const r = bytes && await readRevision(decode(bytes), this.manifest.workspaceId);
          if (!r || !path.startsWith(`records/${r.entityId}/revisions/`)) { warnings.push(path); continue; }
          const canonicalPath = revisionPath(r), existing = await this.local.get(canonicalPath);
          const encoded = encode(r);
          if (existing && await fastSha256(existing.bytes, true) !== await fastSha256(encoded, true)) { warnings.push(path); continue; }
          if (!existing) {
            verifiedRevisionCache.set(`${this.manifest.workspaceId}/${canonicalPath}`, { bytes: encoded, revision: r });
            await this.local.put([{ path: canonicalPath, bytes: encoded, pending: false }]);
          }
          if (path === canonicalPath) this.scannedPaths.add(path);
        } catch { warnings.push(path); }
      }
      return warnings;
    });
  }
  async putAsset(bytes: Uint8Array, extension: string): Promise<string> {
    if (!/^[a-z0-9]{1,8}$/.test(extension)) throw new Error('Ek dosya türü geçersiz.');
    const copy = new Uint8Array(bytes);
    const hash = await fastSha256(copy, true);
    const path = `assets/${hash}.${extension}`;
    await this.serial(async () => {
      if (!await this.local.get(path)) await this.local.put([{ path, bytes: copy, pending: true }]);
    });
    return path;
  }
  async asset(path: string): Promise<Uint8Array | undefined> {
    const match = /^assets\/([a-f0-9]{64})\.[a-z0-9]{1,8}$/.exec(path);
    if (!match) throw new Error('Ek dosya yolu geçersiz.');
    const local = await this.local.get(path);
    const bytes = local?.bytes ?? await this.directory?.read(path);
    if (!bytes) return undefined;
    if (await fastSha256(bytes, Boolean(local)) !== match[1]) throw new Error('Ek dosya bütünlüğü doğrulanamadı.');
    if (!local) {
      verifiedAssetHashes.set(bytes, match[1]);
      await this.local.put([{ path, bytes, pending: false }]);
    }
    return bytes;
  }
}
