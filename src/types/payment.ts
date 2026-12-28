export type CurrencyCode = 'TRY' | 'USD' | 'EUR' | 'GBP';

export type PaymentCadence = 'monthly' | 'yearly' | 'weekly' | 'once';

export type PaymentPlanStatus = 'active' | 'paused' | 'completed' | 'cancelled';

export type PaymentUrgency = 'overdue' | 'critical' | 'upcoming' | 'normal';

export interface PaymentPlan {
  id: string;
  name: string;
  siteDomain?: string;
  logoAssetPath?: string;
  logoMime?: string;
  logoBrandId?: string;
  amountMinor: number;
  currency: CurrencyCode;
  cadence: PaymentCadence;
  nextDueDate: string;
  scheduleAnchorDay: number;
  status: PaymentPlanStatus;
  category?: string;
  paymentLabel?: string;
  reminderDaysBefore?: number;
  autoRenew?: boolean;
  isTrial?: boolean;
  installmentTotal?: number;
  installmentPaid?: number;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PaymentEntry {
  id: string;
  planId: string;
  planName: string;
  amountMinor: number;
  currency: CurrencyCode;
  paidAt: string;
  forDueDate?: string;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface FxRatesCache {
  base: 'TRY';
  ratesToTry: Record<CurrencyCode, number>;
  updatedAt: number;
  source: 'auto' | 'manual' | 'fallback';
}

export interface PaymentPreferences {
  defaultCurrency: CurrencyCode;
  autoFetchLogos: boolean;
  autoFetchFxRates: boolean;
  notificationsEnabled: boolean;
  defaultReminderDays: number;
}

export const DEFAULT_PAYMENT_PREFERENCES: PaymentPreferences = {
  defaultCurrency: 'TRY',
  autoFetchLogos: true,
  autoFetchFxRates: true,
  notificationsEnabled: false,
  defaultReminderDays: 7,
};

export const MAX_AMOUNT_MINOR = 999_999_999_999;

export const LOGO_ASSET_PATH_RE = /^assets\/[a-f0-9]{64}\.[a-z0-9]{1,8}$/;
