import { useMemo, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import type { CurrencyCode, FxRatesCache, PaymentEntry, PaymentPlan } from '../../types/payment';
import {
  convertMinor,
  findLatestCyclePaymentEntry,
  formatMinor,
  getHomeAlertPlans,
  getPlanUrgency,
  getUrgencyLabel,
  parseIsoDate,
} from '../../utils/paymentCore';
import { PaymentLogo } from './PaymentLogo';
import './payments.css';

export interface HomePaymentsStripProps {
  plans: PaymentPlan[];
  entries?: PaymentEntry[];
  todayIso: string;
  fxRates: FxRatesCache;
  defaultCurrency: CurrencyCode;
  readLogoDataUrl: (assetPath: string, mime: string) => Promise<string | null>;
  onQuickMarkPaid: (plan: PaymentPlan) => Promise<void>;
  onRollbackPlanPayment?: (plan: PaymentPlan, entry: PaymentEntry) => Promise<void> | void;
  onOpenPayments: () => void;
}

const SHORT_DATE_FMT = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

function formatShortIsoDate(iso: string): string {
  const dt = parseIsoDate(iso);
  return dt ? SHORT_DATE_FMT.format(dt) : iso;
}

export function HomePaymentsStrip({
  plans,
  entries,
  todayIso,
  fxRates,
  defaultCurrency,
  readLogoDataUrl,
  onQuickMarkPaid,
  onRollbackPlanPayment,
  onOpenPayments,
}: HomePaymentsStripProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const alerts = useMemo(() => getHomeAlertPlans(plans, todayIso), [plans, todayIso]);
  const paidCycleEntryByPlanId = useMemo(() => {
    const map = new Map<string, PaymentEntry>();
    if (!entries || entries.length === 0) return map;
    for (const plan of alerts) {
      const paid = findLatestCyclePaymentEntry(plan, entries, todayIso);
      if (paid) map.set(plan.id, paid);
    }
    return map;
  }, [alerts, entries, todayIso]);

  if (alerts.length === 0) {
    return null;
  }

  const visible = alerts.slice(0, 4);
  const remainingCount = Math.max(0, alerts.length - visible.length);

  const handleMarkPaid = async (plan: PaymentPlan) => {
    if (busyId) return;
    setBusyId(plan.id);
    try {
      await onQuickMarkPaid(plan);
    } finally {
      setBusyId(null);
    }
  };

  const handleRollback = async (plan: PaymentPlan, entry: PaymentEntry) => {
    if (busyId || !onRollbackPlanPayment) return;
    setBusyId(plan.id);
    try {
      await onRollbackPlanPayment(plan, entry);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="payments-strip" aria-label="Yaklaşan ödemeler">
      <div className="payments-strip-header">
        <div className="payments-strip-title">
          <h2>Yaklaşan ödemeler</h2>
          <span className="payments-strip-count" aria-label={`${alerts.length} yaklaşan ödeme`}>
            {alerts.length}
          </span>
        </div>
        <button type="button" className="payments-strip-link" onClick={onOpenPayments}>
          <span>Tümünü gör</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </div>

      <div className="payments-strip-list">
        {visible.map((plan) => {
          const urgency = getPlanUrgency(plan, todayIso);
          const urgencyLabel = getUrgencyLabel(plan, todayIso);
          const isForeign = plan.currency !== defaultCurrency;
          const converted = isForeign
            ? convertMinor(plan.amountMinor, plan.currency, defaultCurrency, fxRates)
            : null;
          const isBusy = busyId === plan.id;
          const paidEntry = paidCycleEntryByPlanId.get(plan.id) ?? null;

          return (
            <div
              key={plan.id}
              className={`payment-strip-row is-${urgency}`}
              data-urgency={urgency}
            >
              <PaymentLogo
                name={plan.name}
                brandId={plan.logoBrandId}
                assetPath={plan.logoAssetPath}
                mime={plan.logoMime}
                size={32}
                readLogoDataUrl={readLogoDataUrl}
              />
              <div className="payment-strip-copy">
                <strong>{plan.name}</strong>
                <small>
                  {formatShortIsoDate(plan.nextDueDate)}
                  {plan.paymentLabel ? ` · ${plan.paymentLabel}` : ''}
                </small>
              </div>
              <div className="payment-strip-amount">
                <strong>{formatMinor(plan.amountMinor, plan.currency)}</strong>
                {converted !== null && (
                  <small>≈ {formatMinor(converted, defaultCurrency)}</small>
                )}
              </div>
              <span className={`payment-badge is-${urgency}`}>{urgencyLabel}</span>
              {paidEntry ? (
                <button
                  type="button"
                  className="payment-paid-btn is-paid-active"
                  disabled={isBusy || busyId !== null}
                  aria-pressed="true"
                  aria-label={`${plan.name} ödemesini geri al`}
                  title="Bu dönem ödendi — geri almak için tekrar tıklayın"
                  onClick={() => {
                    void handleRollback(plan, paidEntry);
                  }}
                >
                  <Check size={13} aria-hidden="true" />
                  <span>{isBusy ? 'Geri alınıyor...' : 'Ödendi'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="payment-paid-btn is-unpaid"
                  disabled={isBusy || busyId !== null}
                  aria-label={`${plan.name} ödendi olarak işaretle`}
                  onClick={() => {
                    void handleMarkPaid(plan);
                  }}
                >
                  <span>{isBusy ? 'Kaydediliyor...' : 'Öde'}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {remainingCount > 0 && (
        <button type="button" className="payments-strip-footer" onClick={onOpenPayments}>
          <span>+{remainingCount} ödeme daha · Tümünü gör</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
