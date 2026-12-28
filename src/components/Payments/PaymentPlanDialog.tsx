import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, CreditCard, Globe, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import { PersonalDialog } from '../../personal/PersonalDialogs';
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

  const [detailsOpen, setDetailsOpen] = useState(false);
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
        if (manual) setLogoFeedback('Geçerli bir alan adı girin (ör. netflix.com).');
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
        setLogoFeedback('Yalnızca PNG, JPG, WEBP veya ICO dosyası yükleyin.');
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
      setError('Lütfen bir ödeme veya site adı girin.');
      return;
    }
    if (trimmedName.length > 120) {
      setError('Ödeme adı en fazla 120 karakter olabilir.');
      return;
    }

    const amountMinor = parseAmountToMinor(amountText);
    if (amountMinor === null) {
      setError('Geçerli bir tutar girin (ör. 199,90 veya ücretsiz deneme için 0).');
      return;
    }

    if (!isValidIsoDate(nextDueDate)) {
      setError('Geçerli bir tarih seçin.');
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
      setError('Geçerli bir alan adı girin (ör. spotify.com).');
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
          ? 'Plan bilgilerini ve yenileme tarihini güncelleyin.'
          : 'Üç alanla hızlıca ekleyin; ek ayarlar için Detaylar bölümünü açın.'
      }
      icon={<CreditCard size={17} />}
      size="md"
      onClose={onClose}
    >
      <form className="payment-form" onSubmit={(e) => { void handleSubmit(e); }}>
        {error && (
          <div className="personal-alert is-error" role="alert">
            {error}
          </div>
        )}

        {/* 1. Core Field: Ad / Site */}
        <div className="payment-field">
          <label className="payment-field-label" htmlFor="plan-name-input">
            Ad / Site
          </label>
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
        </div>

        {/* 2. Core Field: Tutar + Para Birimi */}
        <div className="payment-field">
          <label className="payment-field-label" htmlFor="plan-amount-input">
            Tutar
          </label>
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
            <div className="payment-segmented" role="group" aria-label="Para birimi">
              {CURRENCIES.map((code) => (
                <button
                  key={code}
                  type="button"
                  className={currency === code ? 'is-active' : undefined}
                  aria-pressed={currency === code}
                  onClick={() => setCurrency(code)}
                >
                  {CURRENCY_SYMBOLS[code]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 3. Core Field: Tarih + Sıklık */}
        <div className="payment-field">
          <label className="payment-field-label" htmlFor="plan-due-date">
            Tarih ve sıklık
          </label>
          <div className="payment-form-grid-2">
            <input
              id="plan-due-date"
              type="date"
              className="payment-input"
              value={nextDueDate}
              onChange={(e) => setNextDueDate(e.target.value)}
            />
            <div className="payment-segmented is-wrap" role="group" aria-label="Ödeme sıklığı">
              {CADENCES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={cadence === item.value ? 'is-active' : undefined}
                  aria-pressed={cadence === item.value}
                  onClick={() => setCadence(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {isEditing && (
          <div className="payment-field">
            <span className="payment-field-label">Durum</span>
            <div className="payment-segmented is-wrap" role="group" aria-label="Plan durumu">
              {STATUS_OPTIONS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={status === item.value ? 'is-active' : undefined}
                  aria-pressed={status === item.value}
                  onClick={() => setStatus(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Collapsible Details Section */}
        <button
          type="button"
          className="payment-details-toggle"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((prev) => !prev)}
        >
          <span>Detaylar</span>
          {detailsOpen ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
        </button>

        {detailsOpen && (
          <div className="payment-details-panel">
            <div className="payment-field">
              <label className="payment-field-label" htmlFor="plan-category-input">
                Kategori
              </label>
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
            </div>

            <div className="payment-form-grid-2">
              <div className="payment-field">
                <label className="payment-field-label" htmlFor="plan-payment-label">
                  Ödeme aracı / kart etiketi
                </label>
                <input
                  id="plan-payment-label"
                  type="text"
                  className="payment-input"
                  value={paymentLabel}
                  onChange={(e) => setPaymentLabel(e.target.value)}
                  maxLength={60}
                  placeholder="ör. Garanti Sanal Kart"
                />
              </div>

              <div className="payment-field">
                <span className="payment-field-label">Hatırlatma (gün önceden)</span>
                <div className="payment-segmented is-wrap" role="group" aria-label="Hatırlatma süresi">
                  {REMINDER_OPTIONS.map((days) => (
                    <button
                      key={days}
                      type="button"
                      className={reminderDaysBefore === days ? 'is-active' : undefined}
                      aria-pressed={reminderDaysBefore === days}
                      onClick={() => setReminderDaysBefore(days)}
                    >
                      {days}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="payment-form-grid-2">
              <div className="payment-field">
                <label className="payment-field-label" htmlFor="plan-inst-paid">
                  Ödenen taksit (isteğe bağlı)
                </label>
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
              </div>
              <div className="payment-field">
                <label className="payment-field-label" htmlFor="plan-inst-total">
                  Toplam taksit (isteğe bağlı)
                </label>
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
              </div>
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

            <div className="payment-field">
              <label className="payment-field-label" htmlFor="plan-site-domain">
                Özel site adresi ve logo
              </label>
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
            </div>

            <div className="payment-field">
              <label className="payment-field-label" htmlFor="plan-note-input">
                Not
              </label>
              <textarea
                id="plan-note-input"
                className="payment-input payment-textarea"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                placeholder="İptal hatırlatması, paket detayı veya açıklama..."
              />
            </div>
          </div>
        )}

        <div className="payment-dialog-footer">
          <button type="button" className="personal-btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="submit" className="personal-btn-primary" disabled={busy}>
            {busy ? 'Kaydediliyor...' : isEditing ? 'Değişiklikleri kaydet' : 'Ödemeyi ekle'}
          </button>
        </div>
      </form>
    </PersonalDialog>
  );
}
