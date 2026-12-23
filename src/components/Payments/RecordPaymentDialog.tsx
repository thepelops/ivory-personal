import { useState, type FormEvent } from 'react';
import { Receipt } from 'lucide-react';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import type { CurrencyCode, PaymentPlan } from '../../types/payment';
import {
  CURRENCY_SYMBOLS,
  formatMinorInput,
  isValidIsoDate,
  parseAmountToMinor,
} from '../../utils/paymentCore';

export interface RecordPaymentDialogProps {
  plan: PaymentPlan;
  todayIso: string;
  onRecord: (opts: {
    plan: PaymentPlan;
    amountMinor: number;
    currency: CurrencyCode;
    paidAt: string;
    note?: string;
    advanceSchedule: boolean;
  }) => Promise<void>;
  onClose: () => void;
}

const CURRENCIES: CurrencyCode[] = ['TRY', 'USD', 'EUR', 'GBP'];

export function RecordPaymentDialog({
  plan,
  todayIso,
  onRecord,
  onClose,
}: RecordPaymentDialogProps) {
  const [amountText, setAmountText] = useState(() => formatMinorInput(plan.amountMinor));
  const [currency, setCurrency] = useState<CurrencyCode>(plan.currency);
  const [paidAt, setPaidAt] = useState(todayIso);
  const [note, setNote] = useState('');
  const [advanceSchedule, setAdvanceSchedule] = useState(plan.cadence !== 'once');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const amountMinor = parseAmountToMinor(amountText);
    if (amountMinor === null) {
      setError('Geçerli bir tutar girin (ör. 299,90).');
      return;
    }
    if (!isValidIsoDate(paidAt)) {
      setError('Geçerli bir ödeme tarihi seçin.');
      return;
    }

    setBusy(true);
    try {
      await onRecord({
        plan,
        amountMinor,
        currency,
        paidAt,
        note: note.trim() || undefined,
        advanceSchedule: plan.cadence === 'once' ? true : advanceSchedule,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ödeme kaydedilemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PersonalDialog
      title="Özel ödeme kaydet"
      subtitle={plan.name}
      icon={<Receipt size={17} />}
      size="sm"
      onClose={onClose}
    >
      <form className="payment-form" onSubmit={(e) => { void handleSubmit(e); }}>
        {error && (
          <div className="personal-alert is-error" role="alert">
            {error}
          </div>
        )}

        <div className="payment-field">
          <span className="payment-field-label">Tutar</span>
          <div className="payment-form-row">
            <input
              type="text"
              inputMode="decimal"
              className="payment-input"
              aria-label="Ödenen tutar"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder="0,00"
              autoFocus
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

        <div className="payment-field">
          <label className="payment-field-label" htmlFor="record-payment-date">
            Ödeme tarihi
          </label>
          <input
            id="record-payment-date"
            type="date"
            className="payment-input"
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
          />
        </div>

        <div className="payment-field">
          <label className="payment-field-label" htmlFor="record-payment-note">
            Not (isteğe bağlı)
          </label>
          <textarea
            id="record-payment-note"
            className="payment-input payment-textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder="Dekont, indirim veya açıklama..."
          />
        </div>

        {plan.cadence !== 'once' && (
          <label className="payment-check">
            <input
              type="checkbox"
              checked={advanceSchedule}
              onChange={(e) => setAdvanceSchedule(e.target.checked)}
            />
            <span>Sonraki ödeme tarihini ilerlet</span>
          </label>
        )}

        <div className="payment-dialog-footer">
          <button type="button" className="personal-btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="submit" className="personal-btn-primary" disabled={busy}>
            {busy ? 'Kaydediliyor...' : 'Ödemeyi kaydet'}
          </button>
        </div>
      </form>
    </PersonalDialog>
  );
}
