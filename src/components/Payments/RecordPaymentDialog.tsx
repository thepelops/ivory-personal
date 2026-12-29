import { useId, useState, type FormEvent } from 'react';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { FormField, SegmentedControl } from '../../personal/ui/Primitives';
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
  const formId = useId();
  const amountId = useId();
  const dateId = useId();
  const noteId = useId();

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
      size="sm"
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="personal-btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="submit" form={formId} className="personal-btn-primary" disabled={busy}>
            {busy ? 'Kaydediliyor...' : 'Ödemeyi kaydet'}
          </button>
        </>
      )}
    >
      <form id={formId} className="payment-form" onSubmit={(e) => { void handleSubmit(e); }}>
        {error && (
          <div className="personal-alert is-error" role="alert">
            {error}
          </div>
        )}

        <FormField label="Tutar" htmlFor={amountId} required>
          <div className="payment-form-row">
            <input
              id={amountId}
              type="text"
              inputMode="decimal"
              className="payment-input"
              aria-label="Ödenen tutar"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder="0,00"
              autoFocus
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

        <FormField label="Ödeme tarihi" htmlFor={dateId} required>
          <input
            id={dateId}
            type="date"
            className="payment-input"
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
          />
        </FormField>

        <FormField label="Not (isteğe bağlı)" htmlFor={noteId}>
          <textarea
            id={noteId}
            className="payment-input payment-textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder="Dekont, indirim veya açıklama..."
          />
        </FormField>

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
      </form>
    </PersonalDialog>
  );
}
