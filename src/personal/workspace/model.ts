import type { Folder, Note } from '../../types/note';
import {
  LOGO_ASSET_PATH_RE,
  MAX_AMOUNT_MINOR,
  type PaymentEntry,
  type PaymentPlan,
} from '../../types/payment.ts';
import { isValidIsoDate } from '../../utils/paymentCore.ts';
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  type TaskRecord,
} from '../../utils/tasks.ts';

export const SCHEMA_VERSION = 1;
export type Payload =
  | { kind: 'note'; value: Note }
  | { kind: 'folder'; value: Folder }
  | { kind: 'payment-plan'; value: PaymentPlan }
  | { kind: 'payment-entry'; value: PaymentEntry }
  | { kind: 'task'; value: TaskRecord };
export interface Manifest { format: 'ivory-workspace'; schemaVersion: 1; workspaceId: string; name: string; createdAt: number }
export interface Revision {
  schemaVersion: 1; workspaceId: string; entityId: string; revisionId: string;
  parentRevisionIds: string[]; deviceId: string; timestamp: number; deleted: boolean;
  payload: Payload; integrity: string;
}
export interface RecordState { heads: Revision[]; pending: Revision[]; conflicted: boolean }
const safeId = /^[a-zA-Z0-9_-]{1,160}$/;
export const isId = (value: unknown): value is string => typeof value === 'string' && safeId.test(value);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Canonical JSON is independent of object insertion order on either device. */
export function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (object(value)) return `{${Object.keys(value).filter(k => value[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  throw new Error('Desteklenmeyen kayıt verisi.');
}
export async function sha256(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
export const encode = (value: unknown) => new TextEncoder().encode(canonical(value));
export const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

const CURRENCIES = new Set(['TRY', 'USD', 'EUR', 'GBP']);
const CADENCES = new Set(['monthly', 'yearly', 'weekly', 'once']);
const PLAN_STATUSES = new Set(['active', 'paused', 'completed', 'cancelled']);
const TASK_STATUSES = new Set(['todo', 'inprogress', 'completed']);
const TASK_PRIORITIES = new Set(['low', 'medium', 'high']);
const isNonNegInt = (value: unknown): value is number => finite(value) && Number.isInteger(value) && value >= 0;
const isAmountMinor = (value: unknown): value is number => isNonNegInt(value) && value <= MAX_AMOUNT_MINOR;
const isOptionalString = (value: unknown): boolean => value === undefined || typeof value === 'string';
const isOptionalBoolean = (value: unknown): boolean => value === undefined || typeof value === 'boolean';
const isOptionalNonNegInt = (value: unknown): boolean => value === undefined || isNonNegInt(value);

export function validatePayload(value: unknown): asserts value is Payload {
  if (!object(value) || !object(value.value) || !isId(value.value.id)) throw new Error('Kayıt kimliği geçersiz.');
  const item = value.value;
  if (value.kind === 'folder') {
    if (typeof item.name !== 'string' || (item.parentId != null && !isId(item.parentId))) throw new Error('Klasör geçersiz.');
    if (!isOptionalString(item.color) || !isOptionalString(item.icon)) throw new Error('Klasör geçersiz.');
    canonical(value);
    return;
  }
  if (value.kind === 'payment-plan') {
    if (typeof item.name !== 'string' || !item.name.trim()) throw new Error('Ödeme planı adı geçersiz.');
    if (!isAmountMinor(item.amountMinor)) throw new Error('Ödeme tutarı geçersiz.');
    if (!CURRENCIES.has(String(item.currency))) throw new Error('Para birimi geçersiz.');
    if (!CADENCES.has(String(item.cadence))) throw new Error('Ödeme sıklığı geçersiz.');
    if (typeof item.nextDueDate !== 'string' || !isValidIsoDate(item.nextDueDate)) throw new Error('Sonraki ödeme tarihi geçersiz.');
    if (!finite(item.scheduleAnchorDay) || !Number.isInteger(item.scheduleAnchorDay) || item.scheduleAnchorDay < 1 || item.scheduleAnchorDay > 31) throw new Error('Ödeme günü geçersiz.');
    if (!PLAN_STATUSES.has(String(item.status))) throw new Error('Ödeme planı durumu geçersiz.');
    if (!finite(item.createdAt) || !finite(item.updatedAt)) throw new Error('Ödeme planı zaman bilgisi geçersiz.');
    if (item.logoAssetPath !== undefined && (typeof item.logoAssetPath !== 'string' || !LOGO_ASSET_PATH_RE.test(item.logoAssetPath))) throw new Error('Logo dosya yolu geçersiz.');
    if (!isOptionalNonNegInt(item.reminderDaysBefore) || !isOptionalNonNegInt(item.installmentTotal) || !isOptionalNonNegInt(item.installmentPaid)) throw new Error('Ödeme planı sayısal alanı geçersiz.');
    if (!isOptionalString(item.siteDomain) || !isOptionalString(item.logoMime) || !isOptionalString(item.logoBrandId) || !isOptionalString(item.category) || !isOptionalString(item.paymentLabel) || !isOptionalString(item.note)) throw new Error('Ödeme planı metin alanı geçersiz.');
    if (!isOptionalBoolean(item.autoRenew) || !isOptionalBoolean(item.isTrial)) throw new Error('Ödeme planı mantıksal alanı geçersiz.');
    canonical(value);
    return;
  }
  if (value.kind === 'payment-entry') {
    if (typeof item.planId !== 'string' || !item.planId.trim()) throw new Error('Ödeme kaydı plan kimliği geçersiz.');
    if (typeof item.planName !== 'string' || !item.planName.trim()) throw new Error('Ödeme kaydı plan adı geçersiz.');
    if (!isAmountMinor(item.amountMinor)) throw new Error('Ödeme kaydı tutarı geçersiz.');
    if (!CURRENCIES.has(String(item.currency))) throw new Error('Ödeme kaydı para birimi geçersiz.');
    if (typeof item.paidAt !== 'string' || !isValidIsoDate(item.paidAt)) throw new Error('Ödeme tarihi geçersiz.');
    if (item.forDueDate !== undefined && (typeof item.forDueDate !== 'string' || !isValidIsoDate(item.forDueDate))) throw new Error('Dönem ödeme tarihi geçersiz.');
    if (!isOptionalString(item.note)) throw new Error('Ödeme kaydı notu geçersiz.');
    if (!finite(item.createdAt) || !finite(item.updatedAt)) throw new Error('Ödeme kaydı zaman bilgisi geçersiz.');
    canonical(value);
    return;
  }
  if (value.kind === 'task') {
    if (typeof item.title !== 'string' || !item.title.trim() || item.title.length > MAX_TASK_TITLE_LENGTH) throw new Error('Görev başlığı geçersiz.');
    if (item.description !== undefined && (typeof item.description !== 'string' || item.description.length > MAX_TASK_DESCRIPTION_LENGTH)) throw new Error('Görev açıklaması geçersiz.');
    if (!TASK_STATUSES.has(String(item.status))) throw new Error('Görev durumu geçersiz.');
    if (item.dueDate !== undefined && (typeof item.dueDate !== 'string' || !isValidIsoDate(item.dueDate))) throw new Error('Görev son tarihi geçersiz.');
    if (item.priority !== undefined && !TASK_PRIORITIES.has(String(item.priority))) throw new Error('Görev önceliği geçersiz.');
    if (item.linkedNoteId !== undefined && !isId(item.linkedNoteId)) throw new Error('Görev not bağlantısı geçersiz.');
    if (item.order !== undefined && !finite(item.order)) throw new Error('Görev sıra numarası geçersiz.');
    if (!isOptionalBoolean(item.deleted)) throw new Error('Görev silinme bilgisi geçersiz.');
    if (!finite(item.createdAt) || !finite(item.updatedAt)) throw new Error('Görev zaman bilgisi geçersiz.');
    canonical(value);
    return;
  }
  if (value.kind !== 'note' || typeof item.title !== 'string' || typeof item.content !== 'string' || !Array.isArray(item.tags) || !item.tags.every(t => typeof t === 'string') || !finite(item.createdAt) || !finite(item.updatedAt) || !['document', 'canvas'].includes(String(item.mode)) || typeof item.font !== 'string' || !['isLocked', 'isFavorite', 'isPinned'].every(k => typeof item[k] === 'boolean')) throw new Error('Not verisi geçersiz.');
  if (item.fontSize !== undefined && (!finite(item.fontSize) || item.fontSize < 10 || item.fontSize > 36)) throw new Error('Yazı boyutu geçersiz (10–36 aralığında olmalı).');
  if (item.aliases !== undefined && (!Array.isArray(item.aliases) || !item.aliases.every(a => typeof a === 'string'))) throw new Error('Takma ad verisi geçersiz.');
  if (!isOptionalString(item.sourcePath)) throw new Error('Kaynak dosya yolu geçersiz.');
  if (item.kind !== undefined && !['note', 'notebook', 'notebook-page', 'pdf'].includes(String(item.kind))) throw new Error('Kayıt türü geçersiz.');
  if (item.folderId != null && !isId(item.folderId) || item.notebookId != null && !isId(item.notebookId)) throw new Error('Kayıt ilişkisi geçersiz.');
  if (item.sourceNoteId != null && !isId(item.sourceNoteId)) throw new Error('Kayıt ilişkisi geçersiz.');
  if (item.linkedIds !== undefined && (!Array.isArray(item.linkedIds) || !item.linkedIds.every(isId))) throw new Error('Bağlantı verisi geçersiz.');
  if (item.canvasElements !== undefined && (!Array.isArray(item.canvasElements) || !item.canvasElements.every(e => object(e) && isId(e.id) && finite(e.x) && finite(e.y) && ['sticky', 'text', 'drawing', 'shape', 'sticker', 'image', 'pdfPage', 'noteEmbed'].includes(String(e.type))))) throw new Error('Tuval verisi geçersiz.');
  if (item.localPdfs !== undefined && (!Array.isArray(item.localPdfs) || !item.localPdfs.every(p => object(p) && isId(p.id) && typeof p.name === 'string' && isOptionalString(p.sourcePath) && isOptionalString(p.exportedHash)))) throw new Error('PDF verisi geçersiz.');
  if (item.pdfBookmarks !== undefined && (!Array.isArray(item.pdfBookmarks) || !item.pdfBookmarks.every(p => finite(p) && Number.isInteger(p) && p >= 1))) throw new Error('PDF yer imi verisi geçersiz.');
  if (item.pdfReadingFilter !== undefined && !['none', 'sepia', 'dark'].includes(String(item.pdfReadingFilter))) throw new Error('PDF okuma filtresi geçersiz.');
  if (item.pdfLastPage !== undefined && (!finite(item.pdfLastPage) || !Number.isInteger(item.pdfLastPage) || item.pdfLastPage < 1)) throw new Error('PDF sayfa verisi geçersiz.');
  if (item.history !== undefined && (!Array.isArray(item.history) || !item.history.every(h => object(h) && typeof h.id === 'string' && typeof h.title === 'string' && typeof h.content === 'string' && finite(h.timestamp)))) throw new Error('Geçmiş verisi geçersiz.');
  canonical(value);
}

export function createManifest(name: string): Manifest {
  return { format: 'ivory-workspace', schemaVersion: SCHEMA_VERSION, workspaceId: crypto.randomUUID(), name: name.trim().slice(0, 100) || 'Ivory', createdAt: Date.now() };
}
export function readManifest(text: string): Manifest {
  const value = JSON.parse(text);
  if (value.schemaVersion !== SCHEMA_VERSION) throw new Error('Çalışma alanı sürümü desteklenmiyor; uygulamayı güncelleyin.');
  if (value.format !== 'ivory-workspace' || !isId(value.workspaceId) || typeof value.name !== 'string' || !value.name.trim() || !finite(value.createdAt)) throw new Error('Çalışma alanı bilgisi geçersiz.');
  return value;
}
export async function createRevision(workspaceId: string, payload: Payload, parents: string[], deviceId: string, deleted = false): Promise<Revision> {
  validatePayload(payload);
  if (!isId(workspaceId) || !isId(deviceId) || !parents.every(isId)) throw new Error('Sürüm kimliği geçersiz.');
  const body = { schemaVersion: SCHEMA_VERSION, workspaceId, entityId: payload.value.id, revisionId: crypto.randomUUID(), parentRevisionIds: [...new Set(parents)].sort(), deviceId, timestamp: Date.now(), deleted, payload };
  return JSON.parse(canonical({ ...body, integrity: await sha256(encode(body)) })) as Revision;
}
export async function readRevision(text: string, workspaceId: string): Promise<Revision | null> {
  try {
    const r = JSON.parse(text);
    if (!object(r) || r.schemaVersion !== SCHEMA_VERSION || r.workspaceId !== workspaceId || !isId(r.entityId) || !isId(r.revisionId) || !isId(r.deviceId) || !finite(r.timestamp) || typeof r.deleted !== 'boolean' || !Array.isArray(r.parentRevisionIds) || !r.parentRevisionIds.every(isId) || r.parentRevisionIds.includes(r.revisionId) || new Set(r.parentRevisionIds).size !== r.parentRevisionIds.length) return null;
    validatePayload(r.payload);
    if (r.payload.value.id !== r.entityId || typeof r.integrity !== 'string') return null;
    const { integrity, ...body } = r;
    return await sha256(encode(body)) === integrity ? r as unknown as Revision : null;
  } catch { return null; }
}
export function revisionPath(r: Revision) { return `records/${r.entityId}/revisions/${r.revisionId}.json`; }

export function materialize(revisions: Revision[]): Map<string, RecordState> {
  const records = new Map<string, Revision[]>();
  for (const r of new Map(revisions.map(r => [r.revisionId, r])).values()) records.set(r.entityId, [...(records.get(r.entityId) || []), r]);
  const result = new Map<string, RecordState>();
  for (const [id, items] of records) {
    const byId = new Map(items.map(r => [r.revisionId, r]));
    const complete = new Set<string>();
    // Iteration, rather than recursion, also handles long histories and cycles safely.
    let changed = true;
    while (changed) {
      changed = false;
      for (const r of items) if (!complete.has(r.revisionId) && r.parentRevisionIds.every(p => byId.has(p) && complete.has(p))) { complete.add(r.revisionId); changed = true; }
    }
    const accepted = items.filter(r => complete.has(r.revisionId));
    const parents = new Set(accepted.flatMap(r => r.parentRevisionIds));
    const heads = accepted.filter(r => !parents.has(r.revisionId)).sort((a, b) => a.revisionId.localeCompare(b.revisionId));
    result.set(id, { heads, pending: items.filter(r => !complete.has(r.revisionId)), conflicted: heads.length > 1 });
  }
  return result;
}
