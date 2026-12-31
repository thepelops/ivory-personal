import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Calendar, Globe, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { FormField, FormSection, SegmentedControl } from '../../personal/ui/Primitives';
import type {
  CurrencyCode,
  PaymentCadence,
  PaymentPlan,
  PaymentPlanStatus,
} from '../../types/payment';
import { extractDomainFromInput, resolveBrandAndDomain } from '../../utils/brandCatalog';
import {
  CURRENCY_SYMBOLS,
  computeUpdatedAnchorDayOnEdit,
  formatMinorInput,
  isValidIsoDate,
  parseAmountToMinor,
} from '../../utils/paymentCore';
import { PaymentLogo } from './PaymentLogo';

export interface PaymentPlanDialogProps {
  plan?: PaymentPlan | null;
  todayIso: string;
  defaultCurrency: CurrencyCode;
  defaultReminderDays: number;
  autoFetchLogos: boolean;
  readLogoDataUrl: (assetPath: string, mime: string) => Promise<string | null>;
  putLogoAsset: (bytes: Uint8Array, ext: string) => Promise<string>;
  onSave: (plan: PaymentPlan) => Promise<void>;
  onClose: () => void;
}

const CURRENCIES: CurrencyCode[] = ['TRY', 'USD', 'EUR', 'GBP'];
const CADENCES: { value: PaymentCadence; label: string }[] = [
  { value: 'monthly', label: 'Aylık' },
  { value: 'yearly', label: 'Yıllık' },
  { value: 'weekly', label: 'Haftalık' },
  { value: 'once', label: 'Tek Sefer' },
];
const CATEGORIES = ['Dijital', 'Fatura', 'Yazılım', 'Yaşam', 'Eğitim', 'Diğer'];
const REMINDER_OPTIONS = [3, 7, 14, 30];
const STATUS_OPTIONS: { value: PaymentPlanStatus; label: string }[] = [
  { value: 'active', label: 'Aktif' },
  { value: 'paused', label: 'Duraklatılmış' },
  { value: 'completed', label: 'Tamamlanan' },
  { value: 'cancelled', label: 'İptal' },
];

const MAX_LOGO_BYTES = 256 * 1024;
const ALLOWED_LOGO_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/x-icon']);
const ALLOWED_LOGO_EXTS = new Set(['png', 'jpg', 'webp', 'ico']);

function isInTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function detectRasterBytes(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length < 64 || bytes.length > MAX_LOGO_BYTES) return null;
  // Reject SVG / HTML / XML text payloads
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
  if (
    head.startsWith('<svg') ||
    head.startsWith('<html') ||
    head.startsWith('<!doctype') ||
    head.startsWith('<?xml')
  ) {
    return null;
  }
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
    return { mime: 'image/x-icon', ext: 'ico' };
  }
  return null;
}

function makePlanId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `plan-${globalThis.crypto.randomUUID()}`;
  }
  return `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatIsoDateTr(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  if (!y || !m || !d) return iso;
  return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
}

export function PaymentPlanDialog({
  plan,
  todayIso,
  defaultCurrency,
  defaultReminderDays,
  autoFetchLogos,
  readLogoDataUrl,
  putLogoAsset,
  onSave,
  onClose,
}: PaymentPlanDialogProps) {
  const isEditing = Boolean(plan);
  const inTauri = isInTauriRuntime();

  const [name, setName] = useState(plan?.name ?? '');
  const [amountText, setAmountText] = useState(plan ? formatMinorInput(plan.amountMinor) : '');
  const [currency, setCurrency] = useState<CurrencyCode>(plan?.currency ?? defaultCurrency);
  const [nextDueDate, setNextDueDate] = useState(plan?.nextDueDate ?? todayIso);
  const [cadence, setCadence] = useState<PaymentCadence>(plan?.cadence ?? 'monthly');

  const [category, setCategory] = useState(plan?.category ?? '');
  const [paymentLabel, setPaymentLabel] = useState(plan?.paymentLabel ?? '');
  const [reminderDaysBefore, setReminderDaysBefore] = useState<number>(
    plan?.reminderDaysBefore ?? defaultReminderDays,
  );
  const [installmentPaidText, setInstallmentPaidText] = useState(
    typeof plan?.installmentPaid === 'number' ? String(plan.installmentPaid) : '',
  );
  const [installmentTotalText, setInstallmentTotalText] = useState(
    typeof plan?.installmentTotal === 'number' ? String(plan.installmentTotal) : '',
  );
  const [isTrial, setIsTrial] = useState(Boolean(plan?.isTrial));
  const [autoRenew, setAutoRenew] = useState(plan?.autoRenew ?? true);
  const [note, setNote] = useState(plan?.note ?? '');
  const [status, setStatus] = useState<PaymentPlanStatus>(plan?.status ?? 'active');

  const [siteDomainOverride, setSiteDomainOverride] = useState(plan?.siteDomain ?? '');
  const [logoAssetPath, setLogoAssetPath] = useState<string | undefined>(plan?.logoAssetPath);
  const [logoMime, setLogoMime] = useState<string | undefined>(plan?.logoMime);
  const [customLogoLocked, setCustomLogoLocked] = useState(Boolean(plan?.logoAssetPath));

  const [logoBusy, setLogoBusy] = useState(false);
  const [logoFeedback, setLogoFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const attemptedDomainsRef = useRef<Set<string>>(new Set());
  const fetchSeqRef = useRef(0);
  const logoFileInputRef = useRef<HTMLInputElement>(null);

  const resolvedFromName = useMemo(() => resolveBrandAndDomain(name), [name]);
  const overrideDomainClean = useMemo(
    () => (siteDomainOverride.trim() ? extractDomainFromInput(siteDomainOverride) : null),
    [siteDomainOverride],
  );
  const resolvedDomain = overrideDomainClean ?? resolvedFromName.domain;
  const resolvedBrandId = resolvedFromName.brand?.id ?? plan?.logoBrandId;

  const fetchLogoForDomain = useCallback(
    async (domain: string, manual: boolean) => {
      if (!inTauri) {
        if (manual) {
          setLogoFeedback('Otomatik logo indirme yalnızca masaüstü/mobil uygulamada çalışır.');
        }
        return;
      }
      const clean = extractDomainFromInput(domain);
      if (!clean) {
        if (manual) setLogoFeedback('Geçerli bir alan adı gir (ör. netflix.com).');
        return;
      }
      if (!manual && attemptedDomainsRef.current.has(clean)) {
        return;
      }
      attemptedDomainsRef.current.add(clean);
      const seq = ++fetchSeqRef.current;
      setLogoBusy(true);
      if (manual) setLogoFeedback(null);

      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const res = await invoke<{ bytes: number[]; mime: string; ext: string }>('fetch_site_logo', {
          domain: clean,
        });
        if (seq !== fetchSeqRef.current) return;
        if (
          !res ||
          !Array.isArray(res.bytes) ||
          res.bytes.length < 64 ||
          res.bytes.length > MAX_LOGO_BYTES ||
          !ALLOWED_LOGO_MIMES.has(res.mime) ||
          !ALLOWED_LOGO_EXTS.has(res.ext)
        ) {
          if (manual) setLogoFeedback('Site logosu doğrulanamadı.');
          return;
        }
        const bytes = new Uint8Array(res.bytes);
        const assetPath = await putLogoAsset(bytes, res.ext);
        if (seq !== fetchSeqRef.current) return;
        setLogoAssetPath(assetPath);
        setLogoMime(res.mime);
        setLogoFeedback(manual ? 'Logo güncellendi.' : null);
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        if (manual) {
          setLogoFeedback(err instanceof Error ? err.message : 'Logo getirilemedi.');
        }
      } finally {
        if (seq === fetchSeqRef.current) {
          setLogoBusy(false);
        }
      }
    },
    [inTauri, putLogoAsset],
  );

  // One-time debounced auto-fetch when domain resolves and no custom logo is set
  useEffect(() => {
    if (!autoFetchLogos || !inTauri || customLogoLocked || logoAssetPath) return;
    if (!resolvedDomain) return;
    if (attemptedDomainsRef.current.has(resolvedDomain)) return;

    const timer = window.setTimeout(() => {
      void fetchLogoForDomain(resolvedDomain, false);
    }, 500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [autoFetchLogos, customLogoLocked, fetchLogoForDomain, inTauri, logoAssetPath, resolvedDomain]);

  const handleUploadLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoFeedback(null);

    if (file.size === 0 || file.size > MAX_LOGO_BYTES) {
      setLogoFeedback('Logo dosyası en fazla 256 KB olabilir.');
      return;
    }

    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const detected = detectRasterBytes(buf);
      if (!detected) {
        setLogoFeedback('Yalnızca PNG, JPG, WEBP veya ICO dosyası yükle.');
        return;
      }
      const assetPath = await putLogoAsset(buf, detected.ext);
      setLogoAssetPath(assetPath);
      setLogoMime(detected.mime);
      setCustomLogoLocked(true);
      setLogoFeedback('Özel logo kaydedildi.');
    } catch {
      setLogoFeedback('Logo dosyası kaydedilemedi.');
    }
  };

  const handleClearLogo = () => {
    setLogoAssetPath(undefined);
    setLogoMime(undefined);
    setCustomLogoLocked(true);
    setLogoFeedback(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Lütfen bir ödeme veya site adı gir.');
      return;
    }
    if (trimmedName.length > 120) {
      setError('Ödeme adı en fazla 120 karakter olabilir.');
      return;
    }

    const amountMinor = parseAmountToMinor(amountText);
    if (amountMinor === null) {
      setError('Geçerli bir tutar gir (ör. 199,90 veya ücretsiz deneme için 0).');
      return;
    }

    if (!isValidIsoDate(nextDueDate)) {
      setError('Geçerli bir tarih seç.');
      return;
    }

    const rawTotal = installmentTotalText.trim();
    const rawPaid = installmentPaidText.trim();
    let installmentTotal: number | undefined;
    let installmentPaid: number | undefined;

    if (rawTotal || rawPaid) {
      const totalVal = rawTotal ? Number(rawTotal) : Number.NaN;
      const paidVal = rawPaid ? Number(rawPaid) : 0;
      if (!Number.isInteger(totalVal) || totalVal < 1 || totalVal > 600) {
        setError('Toplam taksit sayısı 1 ile 600 arasında bir tam sayı olmalı.');
        return;
      }
      if (!Number.isInteger(paidVal) || paidVal < 0 || paidVal > totalVal) {
        setError('Ödenen taksit sayısı 0 ile toplam taksit arasında olmalı.');
        return;
      }
      installmentTotal = totalVal;
      installmentPaid = paidVal;
    }

    const finalDomain = siteDomainOverride.trim()
      ? extractDomainFromInput(siteDomainOverride)
      : resolvedFromName.domain;
    if (siteDomainOverride.trim() && !finalDomain) {
      setError('Geçerli bir alan adı gir (ör. spotify.com).');
      return;
    }

    const dateDay = Number(nextDueDate.split('-')[2]) || 1;
    const scheduleAnchorDay = plan
      ? computeUpdatedAnchorDayOnEdit(plan.nextDueDate, plan.scheduleAnchorDay, nextDueDate)
      : Math.min(31, Math.max(1, dateDay));

    const now = Date.now();
    const savedPlan: PaymentPlan = {
      id: plan?.id ?? makePlanId(),
      name: trimmedName,
      siteDomain: finalDomain || undefined,
      logoAssetPath,
      logoMime,
      logoBrandId: resolvedBrandId || undefined,
      amountMinor,
      currency,
      cadence,
      nextDueDate,
      scheduleAnchorDay,
      status: isEditing ? status : 'active',
      category: category.trim() || undefined,
      paymentLabel: paymentLabel.trim() || undefined,
      reminderDaysBefore: Math.min(365, Math.max(0, Math.round(reminderDaysBefore))),
      autoRenew,
      isTrial,
      installmentTotal,
      installmentPaid,
      note: note.trim() || undefined,
      createdAt: plan?.createdAt ?? now,
      updatedAt: now,
    };

    setBusy(true);
    try {
      await onSave(savedPlan);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ödeme planı kaydedilemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PersonalDialog
      title={isEditing ? 'Ödemeyi düzenle' : 'Yeni ödeme'}
      subtitle={
        isEditing
          ? 'Plan bilgilerini ve yenileme tarihini güncelle.'
          : 'Üç alanla hızlıca ekle; ek ayarlar için Detaylar bölümünü aç.'
      }
      size="md"
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="personal-btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="submit" form="payment-plan-form" className="personal-btn-primary" disabled={busy}>
            {busy ? 'Kaydediliyor...' : isEditing ? 'Değişiklikleri kaydet' : 'Ödemeyi ekle'}
          </button>
        </>
      )}
    >
      <form id="payment-plan-form" className="payment-form" onSubmit={(e) => { void handleSubmit(e); }}>
        {error && (
          <div className="personal-alert is-error" role="alert">
            {error}
          </div>
        )}

        {/* 1. Core Field: Ad / Site */}
        <FormField label="Ad / Site" htmlFor="plan-name-input" required>
          <div className="payment-input-wrap">
            <PaymentLogo
              name={name || 'Ö'}
              brandId={resolvedBrandId}
              assetPath={logoAssetPath}
              mime={logoMime}
              size={44}
              readLogoDataUrl={readLogoDataUrl}
            />
            <input
              id="plan-name-input"
              type="text"
              className="payment-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder="ör. Netflix, Spotify, Kira, netflix.com"
              autoFocus
            />
            {resolvedDomain && inTauri && (
              <button
                type="button"
                className="payment-icon-btn"
                title="Logoyu getir / yenile"
                aria-label="Logoyu getir"
                disabled={logoBusy}
                onClick={() => {
                  setCustomLogoLocked(false);
                  void fetchLogoForDomain(resolvedDomain, true);
                }}
              >
                {logoBusy ? <Loader2 size={15} className="payment-spin" /> : <RefreshCw size={15} />}
              </button>
            )}
          </div>
          {(resolvedDomain || logoBusy || logoFeedback) && (
            <div className="payment-brand-hint">
              {resolvedDomain && (
                <span className="payment-domain-pill">
                  <Globe size={11} aria-hidden="true" />
                  {resolvedDomain}
                </span>
              )}
              {logoBusy && <span>Logo alınıyor...</span>}
              {!logoBusy && logoFeedback && <span>{logoFeedback}</span>}
            </div>
          )}
        </FormField>

        {/* 2. Core Field: Tutar + Para Birimi */}
        <FormField label="Tutar" htmlFor="plan-amount-input" required>
          <div className="payment-form-row">
            <input
              id="plan-amount-input"
              type="text"
              inputMode="decimal"
              className="payment-input"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder="0,00"
            />
            <SegmentedControl<CurrencyCode>
              value={currency}
              onChange={setCurrency}
              ariaLabel="Para birimi"
              size="md"
              options={CURRENCIES.map((code) => ({
                value: code,
                label: CURRENCY_SYMBOLS[code],
              }))}
            />
          </div>
        </FormField>

        {/* 3. Core Field: Tarih + Sıklık */}
        <div className="payment-form-grid-2">
          <FormField label="Tarih" htmlFor="plan-due-date" required>
            <div className="payment-date-field">
              <span className="payment-date-display" aria-hidden="true">
                {nextDueDate ? formatIsoDateTr(nextDueDate) : 'GG.AA.YYYY'}
              </span>
              <Calendar size={15} className="payment-date-icon" aria-hidden="true" />
              <input
                id="plan-due-date"
                type="date"
                className="payment-input payment-date-native"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                aria-label={`Ödeme tarihi (${nextDueDate ? formatIsoDateTr(nextDueDate) : 'seçilmedi'})`}
              />
            </div>
          </FormField>
          <FormField label="Sıklık">
            <SegmentedControl<PaymentCadence>
              value={cadence}
              onChange={setCadence}
              ariaLabel="Ödeme sıklığı"
              size="sm"
              options={CADENCES}
            />
          </FormField>
        </div>

        {isEditing && (
          <FormField label="Durum">
            <SegmentedControl<PaymentPlanStatus>
              value={status}
              onChange={setStatus}
              ariaLabel="Plan durumu"
              size="sm"
              options={STATUS_OPTIONS}
            />
          </FormField>
        )}

        {/* Collapsible Details Section */}
        <FormSection
          title="Detaylar"
          description="Kategori, hatırlatma, taksit, otomatik yenileme, logo ve not"
          collapsible
          defaultOpen={false}
        >
          <div className="payment-details-inner">
            <FormField label="Kategori" htmlFor="plan-category-input">
              <div className="payment-chips" role="group" aria-label="Hızlı kategori seçimi">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={category === cat ? 'payment-chip is-active' : 'payment-chip'}
                    aria-pressed={category === cat}
                    onClick={() => setCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <input
                id="plan-category-input"
                type="text"
                className="payment-input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                maxLength={60}
                placeholder="Özel kategori..."
              />
            </FormField>

            <div className="payment-form-grid-2">
              <FormField label="Ödeme aracı / kart etiketi" htmlFor="plan-payment-label">
                <input
                  id="plan-payment-label"
                  type="text"
                  className="payment-input"
                  value={paymentLabel}
                  onChange={(e) => setPaymentLabel(e.target.value)}
                  maxLength={60}
                  placeholder="ör. Garanti Sanal Kart"
                />
              </FormField>

              <FormField label="Hatırlatma (gün önceden)">
                <SegmentedControl<string>
                  value={String(reminderDaysBefore)}
                  onChange={(val) => setReminderDaysBefore(Number(val))}
                  ariaLabel="Hatırlatma süresi"
                  size="sm"
                  options={REMINDER_OPTIONS.map((days) => ({
                    value: String(days),
                    label: String(days),
                  }))}
                />
              </FormField>
            </div>

            <div className="payment-form-grid-2">
              <FormField label="Ödenen taksit (isteğe bağlı)" htmlFor="plan-inst-paid">
                <input
                  id="plan-inst-paid"
                  type="number"
                  min={0}
                  max={600}
                  className="payment-input"
                  value={installmentPaidText}
                  onChange={(e) => setInstallmentPaidText(e.target.value)}
                  placeholder="0"
                />
              </FormField>
              <FormField label="Toplam taksit (isteğe bağlı)" htmlFor="plan-inst-total">
                <input
                  id="plan-inst-total"
                  type="number"
                  min={1}
                  max={600}
                  className="payment-input"
                  value={installmentTotalText}
                  onChange={(e) => setInstallmentTotalText(e.target.value)}
                  placeholder="ör. 6"
                />
              </FormField>
            </div>

            <div className="payment-checks">
              <label className="payment-check">
                <input
                  type="checkbox"
                  checked={isTrial}
                  onChange={(e) => setIsTrial(e.target.checked)}
                />
                <span>Deneme süresi</span>
              </label>
              <label className="payment-check">
                <input
                  type="checkbox"
                  checked={autoRenew}
                  onChange={(e) => setAutoRenew(e.target.checked)}
                />
                <span>Otomatik yenileme</span>
              </label>
            </div>

            <FormField label="Özel site adresi ve logo" htmlFor="plan-site-domain">
              <input
                id="plan-site-domain"
                type="text"
                className="payment-input"
                value={siteDomainOverride}
                onChange={(e) => setSiteDomainOverride(e.target.value)}
                placeholder="ör. netflix.com"
              />
              <div className="payment-logo-actions">
                <button
                  type="button"
                  className="personal-btn-secondary"
                  disabled={logoBusy || !resolvedDomain}
                  onClick={() => {
                    if (!resolvedDomain) return;
                    setCustomLogoLocked(false);
                    void fetchLogoForDomain(resolvedDomain, true);
                  }}
                >
                  <RefreshCw size={14} className={logoBusy ? 'payment-spin' : undefined} aria-hidden="true" />
                  <span>Logoyu getir</span>
                </button>
                <button
                  type="button"
                  className="personal-btn-secondary"
                  onClick={() => logoFileInputRef.current?.click()}
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>Özel logo yükle</span>
                </button>
                {logoAssetPath && (
                  <button
                    type="button"
                    className="personal-btn-secondary"
                    onClick={handleClearLogo}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Logoyu kaldır</span>
                  </button>
                )}
                <input
                  ref={logoFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/x-icon"
                  hidden
                  onChange={(e) => {
                    void handleUploadLogo(e);
                  }}
                />
              </div>
            </FormField>

            <FormField label="Not" htmlFor="plan-note-input">
              <textarea
                id="plan-note-input"
                className="payment-input payment-textarea"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                placeholder="İptal hatırlatması, paket detayı veya açıklama..."
              />
            </FormField>
          </div>
        </FormSection>

      </form>
    </PersonalDialog>
  );
}
