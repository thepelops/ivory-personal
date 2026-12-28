import type { Note } from '../../types/note';
import {
  LOGO_ASSET_PATH_RE,
  MAX_AMOUNT_MINOR,
  type PaymentEntry,
  type PaymentPlan,
} from '../../types/payment.ts';
import { encryptText, decryptText } from '../../utils/crypto.ts';
import { isValidIsoDate } from '../../utils/paymentCore.ts';
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  type TaskRecord,
} from '../../utils/tasks.ts';

export interface LanLogoAssetData {
  mime: string;
  data: string;
}

export interface LanSyncWireEnvelope {
  version: 2;
  notes: Note[];
  paymentPlans: PaymentPlan[];
  paymentEntries: PaymentEntry[];
  tasks?: TaskRecord[];
  logoAssets?: Record<string, LanLogoAssetData>;
}

export interface LanSyncPayload {
  version: number;
  deviceName: string;
  timestamp: number;
  notes: Note[];
  paymentPlans?: PaymentPlan[];
  paymentEntries?: PaymentEntry[];
  tasks?: TaskRecord[];
  logoAssets?: Record<string, LanLogoAssetData>;
}

export interface LanSyncMergeResult {
  mergedNotes: Note[];
  addedCount: number;
  updatedCount: number;
  deviceName: string;
  mergedPaymentPlans: PaymentPlan[];
  addedPlansCount: number;
  updatedPlansCount: number;
  mergedPaymentEntries: PaymentEntry[];
  addedEntriesCount: number;
  updatedEntriesCount: number;
  mergedTasks: TaskRecord[];
  addedTasksCount: number;
  updatedTasksCount: number;
  logoAssets: Record<string, LanLogoAssetData>;
}

export interface LanPeer {
  deviceId: string;
  deviceName: string;
  platform?: string;
  ip: string;
  port: number;
  fingerprint: string;
  shortCode?: string;
  protocolVersion?: number;
  paired?: boolean;
  online?: boolean;
}

export interface TrustedLanPeer {
  deviceId: string;
  deviceName: string;
  pairKey: string;
  lastIp?: string;
  lastPort?: number;
  pairedAt?: number;
}

export interface IncomingPairRequest {
  requestId: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  ip: string;
  port: number;
  shortCode: string;
}

export interface LocalLanInfo {
  ip: string | null;
  ips?: string[];
  port: number | null;
  active: boolean;
  scanning?: boolean;
  deviceId?: string | null;
  deviceName?: string | null;
  shortCode?: string | null;
  discoveryError?: string | null;
}

const TRUSTED_PEERS_STORAGE_KEY = 'ivory_lan_trusted_peers_v2';
const DEVICE_ID_STORAGE_KEY = 'ivory_lan_device_id';
const DEVICE_NAME_STORAGE_KEY = 'ivory_lan_device_name';

export function getDefaultLanDeviceName(): string {
  if (typeof navigator !== 'undefined' && /Mobi|Android/i.test(navigator.userAgent)) {
    return 'Ivory Android';
  }
  if (typeof navigator !== 'undefined' && /Win/i.test(navigator.platform || navigator.userAgent)) {
    return 'Ivory Windows';
  }
  return 'Ivory Masaüstü';
}

export function getSavedLanDeviceId(): string {
  try {
    let deviceId = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (!deviceId) {
      deviceId = crypto.randomUUID();
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
    }
    return deviceId;
  } catch {
    return crypto.randomUUID();
  }
}

export function getSavedLanDeviceName(): string {
  try {
    const saved = localStorage.getItem(DEVICE_NAME_STORAGE_KEY)?.trim();
    if (saved) return saved.slice(0, 60);
  } catch {
    // Ignore storage errors
  }
  return getDefaultLanDeviceName();
}

export function setSavedLanDeviceName(name: string): string {
  const clean = name.replace(/[|\r\n\t]/g, ' ').trim().slice(0, 60) || getDefaultLanDeviceName();
  try {
    localStorage.setItem(DEVICE_NAME_STORAGE_KEY, clean);
  } catch {
    // Ignore storage errors
  }
  return clean;
}

export function loadTrustedLanPeers(): TrustedLanPeer[] {
  try {
    const raw = localStorage.getItem(TRUSTED_PEERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is TrustedLanPeer => {
      if (!item || typeof item !== 'object') return false;
      const p = item as Record<string, unknown>;
      return (
        typeof p.deviceId === 'string' &&
        p.deviceId.trim().length > 0 &&
        typeof p.deviceName === 'string' &&
        typeof p.pairKey === 'string' &&
        p.pairKey.trim().length >= 32
      );
    });
  } catch {
    return [];
  }
}

export function saveTrustedLanPeers(list: TrustedLanPeer[]): void {
  try {
    localStorage.setItem(TRUSTED_PEERS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export function upsertTrustedLanPeer(peer: TrustedLanPeer): TrustedLanPeer[] {
  const current = loadTrustedLanPeers().filter(p => p.deviceId !== peer.deviceId);
  const next = [peer, ...current];
  saveTrustedLanPeers(next);
  return next;
}

export function removeTrustedLanPeer(deviceId: string): TrustedLanPeer[] {
  const next = loadTrustedLanPeers().filter(p => p.deviceId !== deviceId);
  saveTrustedLanPeers(next);
  return next;
}

export function computePairSyncKey(peerFingerprint: string, localFingerprint: string): string {
  return `${peerFingerprint}|${localFingerprint}`;
}

export function computeShortCodeLocal(deviceId: string): string {
  let h = 2166136261;
  for (let i = 0; i < deviceId.length; i++) {
    h ^= deviceId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const n = h % 1_000_000;
  return `${String(Math.floor(n / 1000)).padStart(3, '0')} ${String(n % 1000).padStart(3, '0')}`;
}

export interface ParsedLanAddress {
  ip: string;
  port: number;
  normalized: string;
}

const VALID_CURRENCIES = new Set(['TRY', 'USD', 'EUR', 'GBP']);
const VALID_CADENCES = new Set(['monthly', 'yearly', 'weekly', 'once']);
const VALID_PLAN_STATUSES = new Set(['active', 'paused', 'completed', 'cancelled']);
const VALID_TASK_STATUSES = new Set(['todo', 'inprogress', 'completed']);
const VALID_TASK_PRIORITIES = new Set(['low', 'medium', 'high']);
const SAFE_ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,160}$/;
const HEX_SHA256_PATH_RE = /^assets\/([a-f0-9]{64})\.[a-z0-9]{1,8}$/;

function isValidIncomingNote(value: unknown): value is Note {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const n = value as Record<string, unknown>;
  return typeof n.id === 'string' && typeof n.updatedAt === 'number' && Number.isFinite(n.updatedAt);
}

function isValidIncomingPlan(value: unknown): value is PaymentPlan {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  if (typeof p.id !== 'string' || !p.id.trim()) return false;
  if (typeof p.name !== 'string' || !p.name.trim()) return false;
  if (
    typeof p.amountMinor !== 'number' ||
    !Number.isFinite(p.amountMinor) ||
    !Number.isInteger(p.amountMinor) ||
    p.amountMinor < 0 ||
    p.amountMinor > MAX_AMOUNT_MINOR
  ) return false;
  if (!VALID_CURRENCIES.has(String(p.currency))) return false;
  if (!VALID_CADENCES.has(String(p.cadence))) return false;
  if (typeof p.nextDueDate !== 'string' || !isValidIsoDate(p.nextDueDate)) return false;
  if (
    typeof p.scheduleAnchorDay !== 'number' ||
    !Number.isInteger(p.scheduleAnchorDay) ||
    p.scheduleAnchorDay < 1 ||
    p.scheduleAnchorDay > 31
  ) return false;
  if (!VALID_PLAN_STATUSES.has(String(p.status))) return false;
  if (typeof p.createdAt !== 'number' || !Number.isFinite(p.createdAt)) return false;
  if (typeof p.updatedAt !== 'number' || !Number.isFinite(p.updatedAt)) return false;
  if (
    p.logoAssetPath !== undefined &&
    (typeof p.logoAssetPath !== 'string' || !LOGO_ASSET_PATH_RE.test(p.logoAssetPath))
  ) return false;
  return true;
}

function isValidIncomingEntry(value: unknown): value is PaymentEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const e = value as Record<string, unknown>;
  if (typeof e.id !== 'string' || !e.id.trim()) return false;
  if (typeof e.planId !== 'string' || !e.planId.trim()) return false;
  if (typeof e.planName !== 'string' || !e.planName.trim()) return false;
  if (
    typeof e.amountMinor !== 'number' ||
    !Number.isFinite(e.amountMinor) ||
    !Number.isInteger(e.amountMinor) ||
    e.amountMinor < 0 ||
    e.amountMinor > MAX_AMOUNT_MINOR
  ) return false;
  if (!VALID_CURRENCIES.has(String(e.currency))) return false;
  if (typeof e.paidAt !== 'string' || !isValidIsoDate(e.paidAt)) return false;
  if (e.forDueDate !== undefined && (typeof e.forDueDate !== 'string' || !isValidIsoDate(e.forDueDate))) return false;
  if (typeof e.createdAt !== 'number' || !Number.isFinite(e.createdAt)) return false;
  if (typeof e.updatedAt !== 'number' || !Number.isFinite(e.updatedAt)) return false;
  return true;
}

function isValidIncomingTask(value: unknown): value is TaskRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const t = value as Record<string, unknown>;
  if (typeof t.id !== 'string' || !SAFE_ENTITY_ID_RE.test(t.id)) return false;
  if (typeof t.title !== 'string' || !t.title.trim() || t.title.length > MAX_TASK_TITLE_LENGTH) return false;
  if (t.description !== undefined && (typeof t.description !== 'string' || t.description.length > MAX_TASK_DESCRIPTION_LENGTH)) return false;
  if (!VALID_TASK_STATUSES.has(String(t.status))) return false;
  if (t.dueDate !== undefined && (typeof t.dueDate !== 'string' || !isValidIsoDate(t.dueDate))) return false;
  if (t.priority !== undefined && !VALID_TASK_PRIORITIES.has(String(t.priority))) return false;
  if (t.linkedNoteId !== undefined && (typeof t.linkedNoteId !== 'string' || !SAFE_ENTITY_ID_RE.test(t.linkedNoteId))) return false;
  if (t.order !== undefined && (typeof t.order !== 'number' || !Number.isFinite(t.order))) return false;
  if (t.deleted !== undefined && typeof t.deleted !== 'boolean') return false;
  if (typeof t.createdAt !== 'number' || !Number.isFinite(t.createdAt)) return false;
  if (typeof t.updatedAt !== 'number' || !Number.isFinite(t.updatedAt)) return false;
  return true;
}

function sanitizeIncomingLogoAssets(raw: unknown): Record<string, LanLogoAssetData> {
  const result: Record<string, LanLogoAssetData> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [assetPath, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!LOGO_ASSET_PATH_RE.test(assetPath)) continue;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const candidate = entry as Record<string, unknown>;
    if (
      typeof candidate.mime === 'string' &&
      candidate.mime.startsWith('image/') &&
      typeof candidate.data === 'string' &&
      candidate.data.length > 0
    ) {
      result[assetPath] = { mime: candidate.mime, data: candidate.data };
    }
  }
  return result;
}

/**
 * Parses and validates a manual LAN IPv4:Port address (e.g. "192.168.1.42:54321").
 */
export function parseManualLanAddress(input: string): ParsedLanAddress | null {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):(\d{1,5})$/.exec(cleaned);
  if (!match) return null;
  const octets = match.slice(1, 5).map(Number);
  if (octets.some(o => Number.isNaN(o) || o < 0 || o > 255)) return null;
  const port = Number(match[5]);
  if (Number.isNaN(port) || port < 1 || port > 65535) return null;
  const ip = octets.join('.');
  return { ip, port, normalized: `${ip}:${port}` };
}

export function computeNotesFingerprint(notes: Note[]): string {
  let maxUpdated = 0;
  let sum = 0;
  for (const n of notes) {
    if (n.updatedAt > maxUpdated) maxUpdated = n.updatedAt;
    sum = (sum + n.updatedAt + (n.isTrashed ? 1 : 0)) % 1_000_000_007;
  }
  return `${notes.length}-${maxUpdated}-${sum}`;
}

export function computeWorkspaceFingerprint(
  notes: Note[],
  paymentPlans: PaymentPlan[] = [],
  paymentEntries: PaymentEntry[] = [],
  tasks: TaskRecord[] = [],
): string {
  const notesPart = computeNotesFingerprint(notes);
  let plansMax = 0;
  let plansSum = 0;
  for (const p of paymentPlans) {
    if (p.updatedAt > plansMax) plansMax = p.updatedAt;
    plansSum = (plansSum + p.updatedAt + p.amountMinor) % 1_000_000_007;
  }
  let entriesMax = 0;
  let entriesSum = 0;
  for (const e of paymentEntries) {
    if (e.updatedAt > entriesMax) entriesMax = e.updatedAt;
    entriesSum = (entriesSum + e.updatedAt + e.amountMinor) % 1_000_000_007;
  }
  let tasksMax = 0;
  let tasksSum = 0;
  for (const t of tasks) {
    if (t.updatedAt > tasksMax) tasksMax = t.updatedAt;
    const statusWeight = t.status === 'completed' ? 2 : t.status === 'inprogress' ? 1 : 0;
    tasksSum = (tasksSum + t.updatedAt + statusWeight + (t.deleted ? 10 : 0)) % 1_000_000_007;
  }
  return `${notesPart}|p${paymentPlans.length}-${plansMax}-${plansSum}|e${paymentEntries.length}-${entriesMax}-${entriesSum}|t${tasks.length}-${tasksMax}-${tasksSum}`;
}

export function serializeLanWirePayload(
  notes: Note[],
  paymentPlans: PaymentPlan[] = [],
  paymentEntries: PaymentEntry[] = [],
  logoAssets?: Record<string, LanLogoAssetData>,
  tasks: TaskRecord[] = [],
): string {
  const envelope: LanSyncWireEnvelope = {
    version: 2,
    notes,
    paymentPlans,
    paymentEntries,
    ...(tasks.length > 0 ? { tasks } : {}),
    ...(logoAssets && Object.keys(logoAssets).length > 0 ? { logoAssets } : {}),
  };
  return JSON.stringify(envelope);
}

export function parseIncomingLanWirePayload(rawJson: string): {
  notes: Note[];
  paymentPlans: PaymentPlan[];
  paymentEntries: PaymentEntry[];
  tasks: TaskRecord[];
  logoAssets: Record<string, LanLogoAssetData>;
  version: number;
} {
  const parsed: unknown = JSON.parse(rawJson);
  if (Array.isArray(parsed)) {
    return {
      version: 1,
      notes: parsed.filter(isValidIncomingNote),
      paymentPlans: [],
      paymentEntries: [],
      tasks: [],
      logoAssets: {},
    };
  }
  if (!parsed || typeof parsed !== 'object') {
    return {
      version: 1,
      notes: [],
      paymentPlans: [],
      paymentEntries: [],
      tasks: [],
      logoAssets: {},
    };
  }
  const obj = parsed as Record<string, unknown>;
  const version = typeof obj.version === 'number' && Number.isFinite(obj.version) ? obj.version : 2;
  const notes = Array.isArray(obj.notes) ? obj.notes.filter(isValidIncomingNote) : [];
  const paymentPlans = Array.isArray(obj.paymentPlans) ? obj.paymentPlans.filter(isValidIncomingPlan) : [];
  const paymentEntries = Array.isArray(obj.paymentEntries) ? obj.paymentEntries.filter(isValidIncomingEntry) : [];
  const tasks = Array.isArray(obj.tasks) ? obj.tasks.filter(isValidIncomingTask) : [];
  const logoAssets = sanitizeIncomingLogoAssets(obj.logoAssets);
  return { version, notes, paymentPlans, paymentEntries, tasks, logoAssets };
}

function isTombstonedRecord(
  record: { id: string; updatedAt?: number },
  deletedTimestamps?: ReadonlyMap<string, number> | ReadonlySet<string>,
): boolean {
  if (!deletedTimestamps) return false;
  if (deletedTimestamps instanceof Set) {
    return deletedTimestamps.has(record.id);
  }
  const deletedAt = (deletedTimestamps as ReadonlyMap<string, number>).get(record.id);
  return deletedAt !== undefined && (record.updatedAt || 0) <= deletedAt;
}

export function mergeIncomingNotes(
  incomingNotes: Note[],
  existingNotes: Note[],
  deletedNotes?: ReadonlyMap<string, number> | ReadonlySet<string>
): { mergedNotes: Note[]; changedNotes: Note[]; addedCount: number; updatedCount: number } {
  const existingMap = new Map<string, Note>();
  for (const n of existingNotes) {
    existingMap.set(n.id, n);
  }

  let addedCount = 0;
  let updatedCount = 0;
  const changedNotes: Note[] = [];

  for (const incoming of incomingNotes) {
    if (!incoming || typeof incoming.id !== 'string') continue;
    const current = existingMap.get(incoming.id);
    if (!current) {
      if (isTombstonedRecord(incoming, deletedNotes)) continue;
      existingMap.set(incoming.id, incoming);
      changedNotes.push(incoming);
      addedCount++;
    } else if (incoming.updatedAt > current.updatedAt) {
      existingMap.set(incoming.id, incoming);
      changedNotes.push(incoming);
      updatedCount++;
    }
  }

  return {
    mergedNotes: Array.from(existingMap.values()),
    changedNotes,
    addedCount,
    updatedCount,
  };
}

export function mergeIncomingPaymentPlans(
  incomingPlans: PaymentPlan[],
  existingPlans: PaymentPlan[],
  deletedTimestamps?: ReadonlyMap<string, number> | ReadonlySet<string>,
): { mergedPlans: PaymentPlan[]; changedPlans: PaymentPlan[]; addedCount: number; updatedCount: number } {
  const existingMap = new Map<string, PaymentPlan>();
  for (const p of existingPlans) {
    existingMap.set(p.id, p);
  }

  let addedCount = 0;
  let updatedCount = 0;
  const changedPlans: PaymentPlan[] = [];

  for (const incoming of incomingPlans) {
    if (!isValidIncomingPlan(incoming)) continue;
    const current = existingMap.get(incoming.id);
    if (!current) {
      if (isTombstonedRecord(incoming, deletedTimestamps)) continue;
      existingMap.set(incoming.id, incoming);
      changedPlans.push(incoming);
      addedCount++;
    } else if (incoming.updatedAt > current.updatedAt) {
      existingMap.set(incoming.id, incoming);
      changedPlans.push(incoming);
      updatedCount++;
    }
  }

  return {
    mergedPlans: Array.from(existingMap.values()),
    changedPlans,
    addedCount,
    updatedCount,
  };
}

export function mergeIncomingPaymentEntries(
  incomingEntries: PaymentEntry[],
  existingEntries: PaymentEntry[],
  deletedTimestamps?: ReadonlyMap<string, number> | ReadonlySet<string>,
): { mergedEntries: PaymentEntry[]; changedEntries: PaymentEntry[]; addedCount: number; updatedCount: number } {
  const existingMap = new Map<string, PaymentEntry>();
  for (const e of existingEntries) {
    existingMap.set(e.id, e);
  }

  let addedCount = 0;
  let updatedCount = 0;
  const changedEntries: PaymentEntry[] = [];

  for (const incoming of incomingEntries) {
    if (!isValidIncomingEntry(incoming)) continue;
    const current = existingMap.get(incoming.id);
    if (!current) {
      if (isTombstonedRecord(incoming, deletedTimestamps)) continue;
      existingMap.set(incoming.id, incoming);
      changedEntries.push(incoming);
      addedCount++;
    } else if (incoming.updatedAt > current.updatedAt) {
      existingMap.set(incoming.id, incoming);
      changedEntries.push(incoming);
      updatedCount++;
    }
  }

  return {
    mergedEntries: Array.from(existingMap.values()),
    changedEntries,
    addedCount,
    updatedCount,
  };
}

export function mergeIncomingTasks(
  incomingTasks: TaskRecord[],
  existingTasks: TaskRecord[],
  deletedTimestamps?: ReadonlyMap<string, number> | ReadonlySet<string>,
): { mergedTasks: TaskRecord[]; changedTasks: TaskRecord[]; addedCount: number; updatedCount: number } {
  const existingMap = new Map<string, TaskRecord>();
  for (const t of existingTasks) {
    existingMap.set(t.id, t);
  }

  let addedCount = 0;
  let updatedCount = 0;
  const changedTasks: TaskRecord[] = [];

  for (const incoming of incomingTasks) {
    if (!isValidIncomingTask(incoming)) continue;
    const current = existingMap.get(incoming.id);
    if (!current) {
      if (isTombstonedRecord(incoming, deletedTimestamps)) continue;
      existingMap.set(incoming.id, incoming);
      changedTasks.push(incoming);
      addedCount++;
    } else if (incoming.updatedAt > current.updatedAt) {
      existingMap.set(incoming.id, incoming);
      changedTasks.push(incoming);
      updatedCount++;
    }
  }

  return {
    mergedTasks: Array.from(existingMap.values()),
    changedTasks,
    addedCount,
    updatedCount,
  };
}

export async function verifyIncomingLogoAsset(
  assetPath: string,
  dataBase64: string,
): Promise<Uint8Array | null> {
  const match = HEX_SHA256_PATH_RE.exec(assetPath);
  if (!match || !LOGO_ASSET_PATH_RE.test(assetPath)) return null;
  if (typeof dataBase64 !== 'string' || !dataBase64.trim()) return null;

  let bytes: Uint8Array;
  try {
    const cleaned = dataBase64.replace(/\s+/g, '');
    const binary = atob(cleaned);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
  } catch {
    return null;
  }

  if (bytes.length === 0) return null;

  const digestBuffer = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  const digestHex = Array.from(new Uint8Array(digestBuffer), b => b.toString(16).padStart(2, '0')).join('');
  return digestHex === match[1] ? bytes : null;
}

/**
 * Creates an encrypted sync bundle protected by a shared local PIN.
 */
export async function createLanSyncBundle(
  notes: Note[],
  deviceName: string,
  pairingPin: string,
  extras?: {
    paymentPlans?: PaymentPlan[];
    paymentEntries?: PaymentEntry[];
    tasks?: TaskRecord[];
    logoAssets?: Record<string, LanLogoAssetData>;
  },
): Promise<string> {
  const payload: LanSyncPayload = {
    version: 2,
    deviceName: deviceName || 'Bilinmeyen Cihaz',
    timestamp: Date.now(),
    notes,
    paymentPlans: extras?.paymentPlans ?? [],
    paymentEntries: extras?.paymentEntries ?? [],
    ...(extras?.tasks && extras.tasks.length > 0 ? { tasks: extras.tasks } : {}),
    ...(extras?.logoAssets && Object.keys(extras.logoAssets).length > 0
      ? { logoAssets: extras.logoAssets }
      : {}),
  };

  const rawJson = JSON.stringify(payload);
  return encryptText(rawJson, pairingPin.trim());
}

/**
 * Decrypts and merges an incoming LAN sync bundle (v1 or v2) using a conflict-free latest-wins strategy.
 */
export async function parseAndMergeLanSyncBundle(
  bundleCipher: string,
  pairingPin: string,
  existingNotes: Note[],
  deletedNotes?: ReadonlyMap<string, number> | ReadonlySet<string>,
  existingExtras?: {
    paymentPlans?: PaymentPlan[];
    paymentEntries?: PaymentEntry[];
    tasks?: TaskRecord[];
    deletedIds?: ReadonlyMap<string, number> | ReadonlySet<string>;
  },
): Promise<LanSyncMergeResult> {
  let rawJson: string;
  try {
    rawJson = await decryptText(bundleCipher.trim(), pairingPin.trim());
  } catch {
    throw new Error('Geçersiz PIN kodu veya bozulmuş aktarım paketi.');
  }

  let payload: LanSyncPayload;
  try {
    payload = JSON.parse(rawJson);
  } catch {
    throw new Error('Senkronizasyon paketi geçerli bir JSON içermiyor.');
  }

  if (!payload || !Array.isArray(payload.notes)) {
    throw new Error('Paket içerisinde geçerli not listesi bulunamadı.');
  }

  const { mergedNotes, addedCount, updatedCount } = mergeIncomingNotes(
    payload.notes,
    existingNotes,
    deletedNotes,
  );

  const incomingPlans = Array.isArray(payload.paymentPlans) ? payload.paymentPlans : [];
  const incomingEntries = Array.isArray(payload.paymentEntries) ? payload.paymentEntries : [];
  const incomingTasks = Array.isArray(payload.tasks) ? payload.tasks : [];
  const logoAssets = sanitizeIncomingLogoAssets(payload.logoAssets);

  const {
    mergedPlans: mergedPaymentPlans,
    addedCount: addedPlansCount,
    updatedCount: updatedPlansCount,
  } = mergeIncomingPaymentPlans(
    incomingPlans,
    existingExtras?.paymentPlans ?? [],
    existingExtras?.deletedIds,
  );

  const {
    mergedEntries: mergedPaymentEntries,
    addedCount: addedEntriesCount,
    updatedCount: updatedEntriesCount,
  } = mergeIncomingPaymentEntries(
    incomingEntries,
    existingExtras?.paymentEntries ?? [],
    existingExtras?.deletedIds,
  );

  const {
    mergedTasks,
    addedCount: addedTasksCount,
    updatedCount: updatedTasksCount,
  } = mergeIncomingTasks(
    incomingTasks,
    existingExtras?.tasks ?? [],
    existingExtras?.deletedIds,
  );

  return {
    mergedNotes,
    addedCount,
    updatedCount,
    deviceName: payload.deviceName,
    mergedPaymentPlans,
    addedPlansCount,
    updatedPlansCount,
    mergedPaymentEntries,
    addedEntriesCount,
    updatedEntriesCount,
    mergedTasks,
    addedTasksCount,
    updatedTasksCount,
    logoAssets,
  };
}
