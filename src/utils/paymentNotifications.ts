import {
  DEFAULT_PAYMENT_PREFERENCES,
  type PaymentPlan,
  type PaymentPreferences,
} from '../types/payment.ts';
import {
  formatMinor,
  getHomeAlertPlans,
  getUrgencyLabel,
  todayIso,
} from './paymentCore.ts';

async function loadLocalStore() {
  return import('../personal/workspace/local.ts');
}

const PREFS_KEY = 'payment-prefs-v1';
const NOTIFIED_KEYS_KEY = 'payment-notified-keys-v1';
const MAX_STORED_KEYS = 300;

interface NotificationPluginApi {
  isPermissionGranted: () => Promise<boolean>;
  requestPermission: () => Promise<string>;
  sendNotification: (options: { title: string; body: string }) => void;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function loadNotificationPlugin(): Promise<NotificationPluginApi | null> {
  if (!isTauriRuntime()) return null;
  try {
    const mod = (await import('@tauri-apps/plugin-notification')) as Partial<NotificationPluginApi>;
    if (
      typeof mod.isPermissionGranted === 'function' &&
      typeof mod.requestPermission === 'function' &&
      typeof mod.sendNotification === 'function'
    ) {
      return mod as NotificationPluginApi;
    }
    return null;
  } catch {
    return null;
  }
}

export async function loadPaymentPreferences(): Promise<PaymentPreferences> {
  if (typeof indexedDB === 'undefined') return { ...DEFAULT_PAYMENT_PREFERENCES };
  try {
    const { readPreference } = await loadLocalStore();
    const stored = await readPreference<Partial<PaymentPreferences>>(PREFS_KEY);
    if (!stored || typeof stored !== 'object') {
      return { ...DEFAULT_PAYMENT_PREFERENCES };
    }
    return {
      defaultCurrency:
        stored.defaultCurrency === 'TRY' ||
        stored.defaultCurrency === 'USD' ||
        stored.defaultCurrency === 'EUR' ||
        stored.defaultCurrency === 'GBP'
          ? stored.defaultCurrency
          : DEFAULT_PAYMENT_PREFERENCES.defaultCurrency,
      autoFetchLogos:
        typeof stored.autoFetchLogos === 'boolean'
          ? stored.autoFetchLogos
          : DEFAULT_PAYMENT_PREFERENCES.autoFetchLogos,
      autoFetchFxRates:
        typeof stored.autoFetchFxRates === 'boolean'
          ? stored.autoFetchFxRates
          : DEFAULT_PAYMENT_PREFERENCES.autoFetchFxRates,
      notificationsEnabled:
        typeof stored.notificationsEnabled === 'boolean'
          ? stored.notificationsEnabled
          : DEFAULT_PAYMENT_PREFERENCES.notificationsEnabled,
      defaultReminderDays:
        typeof stored.defaultReminderDays === 'number' &&
        Number.isFinite(stored.defaultReminderDays) &&
        stored.defaultReminderDays >= 0
          ? Math.trunc(stored.defaultReminderDays)
          : DEFAULT_PAYMENT_PREFERENCES.defaultReminderDays,
    };
  } catch {
    return { ...DEFAULT_PAYMENT_PREFERENCES };
  }
}

export async function savePaymentPreferences(prefs: PaymentPreferences): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const { writePreference } = await loadLocalStore();
  await writePreference(PREFS_KEY, prefs);
}

export function buildDailyNotificationKey(plan: PaymentPlan, todayIsoStr: string): string {
  return `${todayIsoStr}:${plan.id}:${plan.nextDueDate}`;
}

export async function requestPaymentNotificationPermission(): Promise<boolean> {
  const plugin = await loadNotificationPlugin();
  if (!plugin) return false;
  try {
    let granted = await plugin.isPermissionGranted();
    if (!granted) {
      const result = await plugin.requestPermission();
      granted = result === 'granted';
    }
    return granted;
  } catch {
    return false;
  }
}

export async function sendTestPaymentNotification(): Promise<boolean> {
  const plugin = await loadNotificationPlugin();
  if (!plugin) return false;
  try {
    const granted = await requestPaymentNotificationPermission();
    if (!granted) return false;
    plugin.sendNotification({
      title: 'Ivory Personal',
      body: 'Ödeme hatırlatıcı bildirimleri etkinleştirildi.',
    });
    return true;
  } catch {
    return false;
  }
}

function pruneOldKeys(keys: string[], todayIsoStr: string): string[] {
  const todayPrefix = `${todayIsoStr}:`;
  const currentDayKeys = keys.filter((k) => k.startsWith(todayPrefix));
  if (currentDayKeys.length <= MAX_STORED_KEYS) return currentDayKeys;
  return currentDayKeys.slice(currentDayKeys.length - MAX_STORED_KEYS);
}

export async function checkAndSendPaymentNotifications(
  plans: PaymentPlan[],
  prefs: PaymentPreferences,
  todayIsoStr: string = todayIso(),
): Promise<number> {
  if (!prefs.notificationsEnabled || !isTauriRuntime()) return 0;

  const plugin = await loadNotificationPlugin();
  if (!plugin) return 0;

  let granted = false;
  try {
    granted = await plugin.isPermissionGranted();
    if (!granted) {
      const permission = await plugin.requestPermission();
      granted = permission === 'granted';
    }
  } catch {
    return 0;
  }
  if (!granted) return 0;

  const localStore = typeof indexedDB !== 'undefined' ? await loadLocalStore().catch(() => null) : null;
  const existingRaw = localStore
    ? await localStore.readPreference<string[]>(NOTIFIED_KEYS_KEY).catch(() => undefined)
    : undefined;
  const existingKeys = Array.isArray(existingRaw) ? existingRaw : [];
  const pruned = pruneOldKeys(existingKeys, todayIsoStr);
  const seen = new Set(pruned);

  const duePlans = getHomeAlertPlans(plans, todayIsoStr);
  let sentCount = 0;

  for (const plan of duePlans) {
    const key = buildDailyNotificationKey(plan, todayIsoStr);
    if (seen.has(key)) continue;

    try {
      plugin.sendNotification({
        title: `Ödeme Hatırlatıcısı: ${plan.name}`,
        body: `${getUrgencyLabel(plan, todayIsoStr)} • ${formatMinor(plan.amountMinor, plan.currency)}`,
      });
      seen.add(key);
      sentCount += 1;
    } catch {
      // Ignore individual notification dispatch failure.
    }
  }

  if (localStore && (sentCount > 0 || pruned.length !== existingKeys.length)) {
    await localStore.writePreference(NOTIFIED_KEYS_KEY, Array.from(seen)).catch(() => undefined);
  }

  return sentCount;
}
