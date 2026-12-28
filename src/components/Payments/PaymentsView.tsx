import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  History,
  LayoutGrid,
  List,
  Pause,
  Pencil,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Table2,
  Trash2,
} from 'lucide-react';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { PersonalSelect } from '../PersonalSelect';
import type {
  CurrencyCode,
  FxRatesCache,
  PaymentCadence,
  PaymentEntry,
  PaymentPlan,
  PaymentPreferences,
} from '../../types/payment';
import { trLowercase } from '../../utils/brandCatalog';
import {
  computePaymentAnalyticsViaRust,
  isTauriCoreAvailable,
  type RustPaymentAnalyticsSnapshot,
} from '../../utils/rustCore';
import {
  CADENCE_LABELS,
  CURRENCY_SYMBOLS,
  STATUS_LABELS,
  computeCurrentMonthProgress,
  computeMonthlyBurden,
  computeYearlySummary,
  convertMinor,
  daysBetweenIso,
  daysInMonth,
  findLatestCyclePaymentEntry,
  formatMinor,
  formatMinorInput,
  getPlanUrgency,
  getUrgencyLabel,
  isValidIsoDate,
  parseAmountToMinor,
  parseIsoDate,
  projectPlanDatesInMonth,
  recordPlanPayment,
  searchPaymentPlans,
  sortPaymentEntriesNewestFirst,
} from '../../utils/paymentCore';
import { buildPaymentsBackupText, type PaymentExportFormat } from '../../utils/paymentExport';
import { PaymentLogo } from './PaymentLogo';
import { PaymentPlanDialog } from './PaymentPlanDialog';
import { RecordPaymentDialog } from './RecordPaymentDialog';
import './payments.css';

export interface PaymentsViewProps {
  plans: PaymentPlan[];
  entries: PaymentEntry[];
  todayIso: string;
  fxRates: FxRatesCache;
  preferences: PaymentPreferences;
  readLogoDataUrl: (assetPath: string, mime: string) => Promise<string | null>;
  putLogoAsset: (bytes: Uint8Array, ext: string) => Promise<string>;
  onSavePlan: (plan: PaymentPlan) => Promise<void>;
  onDeletePlan: (id: string) => Promise<void>;
  onSaveEntry: (entry: PaymentEntry) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
  onQuickMarkPaid: (plan: PaymentPlan) => Promise<void>;
  onRollbackPlanPayment?: (plan: PaymentPlan, entry: PaymentEntry) => Promise<void> | void;
  onRefreshFxRates: () => Promise<void>;
  onExportPaymentsText?: (format: 'md' | 'txt') => void;
  openCreateSignal?: number;
}

type PaymentsTab = 'plans' | 'calendar' | 'history';
type StatusFilter = 'active' | 'all' | 'paused' | 'completed';
type CadenceFilter = 'all' | PaymentCadence;
type ViewMode = 'list' | 'table' | 'grid';
type SortBy = 'due' | 'amount-desc' | 'amount-asc' | 'name' | 'category';

const VIEW_MODE_STORAGE_KEY = 'ivory-payments-view-mode';
const SORT_BY_STORAGE_KEY = 'ivory-payments-sort';

const MONTH_SHORT_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const MONTH_LONG_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];
const WEEKDAYS_TR = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const CURRENCIES: CurrencyCode[] = ['TRY', 'USD', 'EUR', 'GBP'];

const DATE_FMT_TR = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const DATETIME_FMT_TR = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function readStoredViewMode(): ViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === 'list' || raw === 'table' || raw === 'grid') return raw;
  } catch {
    // Ignore storage access errors.
  }
  return 'list';
}

function readStoredSortBy(): SortBy {
  try {
    const raw = window.localStorage.getItem(SORT_BY_STORAGE_KEY);
    if (
      raw === 'due' ||
      raw === 'amount-desc' ||
      raw === 'amount-asc' ||
      raw === 'name' ||
      raw === 'category'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage access errors.
  }
  return 'due';
}

function formatDateTr(iso: string): string {
  const dt = parseIsoDate(iso);
  return dt ? DATE_FMT_TR.format(dt) : iso;
}

function makeMonthKey(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

function formatMonthKeyLabel(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || m < 1 || m > 12) return ym;
  return `${MONTH_LONG_TR[m - 1]} ${y}`;
}

function formatCompactChartAmount(amountMinor: number, currency: CurrencyCode): string {
  if (amountMinor <= 0) return '';
  const major = amountMinor / 100;
  const sym = CURRENCY_SYMBOLS[currency];
  if (major >= 1000) {
    return `${sym}${(major / 1000).toFixed(1).replace('.', ',')}b`;
  }
  return `${sym}${Math.round(major)}`;
}

function parseIsoYearMonth(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  if (y && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
    return { year: y, month: m, day: d };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

interface CalendarCellModel {
  key: string;
  iso: string | null;
  dayNum: number;
  formattedDate: string;
  duesCount: number;
  paidCount: number;
  hasOverdue: boolean;
  hasUpcoming: boolean;
  totalMinor: number;
}

interface YearlyChartPanelProps {
  selectedYear: number;
  currentYear: number;
  currentMonth: number;
  calendarMonth: number;
  byMonth: number[];
  actualPaidInTargetMinor: number;
  maxChartMonth: number;
  defaultCurrency: CurrencyCode;
  onSelectMonth: (month: number) => void;
}

const YearlyChartPanel = memo(function YearlyChartPanel({
  selectedYear,
  currentYear,
  currentMonth,
  calendarMonth,
  byMonth,
  actualPaidInTargetMinor,
  maxChartMonth,
  defaultCurrency,
  onSelectMonth,
}: YearlyChartPanelProps) {
  return (
    <section className="payments-chart-panel" aria-label="Aylık ödeme grafiği">
      <div className="personal-section-heading">
        <h2>Aylık gerçekleşen dağılım</h2>
        <span>{formatMinor(actualPaidInTargetMinor, defaultCurrency)}</span>
      </div>
      <div className="payments-chart-grid">
        {byMonth.map((val, idx) => {
          const ratio = maxChartMonth > 0 && val > 0 ? Math.max(0.04, val / maxChartMonth) : 0;
          const isCurrent = selectedYear === currentYear && idx + 1 === currentMonth;
          const isSelected = idx + 1 === calendarMonth;
          const formatted = formatMinor(val, defaultCurrency);
          return (
            <button
              key={MONTH_SHORT_TR[idx]}
              type="button"
              className={[
                'payments-chart-col',
                isCurrent ? 'is-current' : '',
                isSelected ? 'is-selected' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              title={`${MONTH_LONG_TR[idx]} ${selectedYear}: ${formatted}`}
              aria-label={`${MONTH_LONG_TR[idx]} ${selectedYear}: ${formatted}`}
              onClick={() => onSelectMonth(idx + 1)}
            >
              <span className="payments-chart-val">
                {formatCompactChartAmount(val, defaultCurrency)}
              </span>
              <div className="payments-chart-bar-wrap">
                <div
                  className={val > 0 ? 'payments-chart-bar' : 'payments-chart-bar is-zero'}
                  style={{ transform: `scaleY(${ratio})` }}
                />
              </div>
              <span className="payments-chart-label">{MONTH_SHORT_TR[idx]}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
});

interface MonthlyCalendarGridProps {
  cells: CalendarCellModel[];
  todayIso: string;
  selectedDayIso: string;
  onSelectDay: (iso: string) => void;
}

const MonthlyCalendarGrid = memo(function MonthlyCalendarGrid({
  cells,
  todayIso,
  selectedDayIso,
  onSelectDay,
}: MonthlyCalendarGridProps) {
  return (
    <div>
      <div className="payments-calendar-weekdays" aria-hidden="true">
        {WEEKDAYS_TR.map((wd) => (
          <span key={wd}>{wd}</span>
        ))}
      </div>
      <div className="payments-calendar-grid">
        {cells.map((cell) => {
          if (!cell.iso) {
            return <div key={cell.key} className="payments-cal-cell is-empty" aria-hidden="true" />;
          }
          const isToday = cell.iso === todayIso;
          const isSelected = cell.iso === selectedDayIso;
          const totalCount = cell.duesCount + cell.paidCount;
          return (
            <button
              key={cell.key}
              type="button"
              className={[
                'payments-cal-cell',
                isToday ? 'is-today' : '',
                isSelected ? 'is-selected' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-label={`${cell.formattedDate}: ${cell.duesCount} yaklaşan, ${cell.paidCount} ödenen`}
              aria-pressed={isSelected}
              onClick={() => onSelectDay(cell.iso!)}
            >
              <span className="payments-cal-day">{cell.dayNum}</span>
              {totalCount > 0 && (
                <div className="payments-cal-markers">
                  {cell.duesCount > 0 && (
                    <span
                      className={`payments-cal-dot ${cell.hasOverdue ? 'is-overdue' : 'is-due'}`}
                      title={`${cell.duesCount} planlanan`}
                    />
                  )}
                  {cell.paidCount > 0 && (
                    <span
                      className="payments-cal-dot is-paid"
                      title={`${cell.paidCount} ödenen`}
                    />
                  )}
                  <span className="payments-cal-count">{totalCount}</span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
});

interface EditEntryDialogProps {
  entry: PaymentEntry;
  onSave: (entry: PaymentEntry) => Promise<void>;
  onClose: () => void;
}

function EditEntryDialog({ entry, onSave, onClose }: EditEntryDialogProps) {
  const [amountText, setAmountText] = useState(() => formatMinorInput(entry.amountMinor));
  const [currency, setCurrency] = useState<CurrencyCode>(entry.currency);
  const [paidAt, setPaidAt] = useState(entry.paidAt);
  const [note, setNote] = useState(entry.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const amountMinor = parseAmountToMinor(amountText);
    if (amountMinor === null) {
      setError('Geçerli bir tutar girin.');
      return;
    }
    if (!isValidIsoDate(paidAt)) {
      setError('Geçerli bir ödeme tarihi seçin.');
      return;
    }
    setBusy(true);
    try {
      await onSave({
        ...entry,
        amountMinor,
        currency,
        paidAt,
        note: note.trim() || undefined,
        updatedAt: Date.now(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıt güncellenemedi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PersonalDialog
      title="Ödeme kaydını düzenle"
      subtitle={entry.planName}
      icon={<Pencil size={16} />}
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
              aria-label="Ödeme tutarı"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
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
          <label className="payment-field-label" htmlFor="edit-entry-date">
            Ödeme tarihi
          </label>
          <input
            id="edit-entry-date"
            type="date"
            className="payment-input"
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
          />
        </div>
        <div className="payment-field">
          <label className="payment-field-label" htmlFor="edit-entry-note">
            Not
          </label>
          <textarea
            id="edit-entry-note"
            className="payment-input payment-textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
          />
        </div>
        <div className="payment-dialog-footer">
          <button type="button" className="personal-btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="submit" className="personal-btn-primary" disabled={busy}>
            {busy ? 'Kaydediliyor...' : 'Kaydet'}
          </button>
        </div>
      </form>
    </PersonalDialog>
  );
}

export const PaymentsView = memo(function PaymentsView({
  plans,
  entries,
  todayIso,
  fxRates,
  preferences,
  readLogoDataUrl,
  putLogoAsset,
  onSavePlan,
  onDeletePlan,
  onSaveEntry,
  onDeleteEntry,
  onQuickMarkPaid,
  onRollbackPlanPayment,
  onRefreshFxRates,
  onExportPaymentsText,
  openCreateSignal,
}: PaymentsViewProps) {
  const defaultCurrency = preferences.defaultCurrency;
  const todayParts = useMemo(() => parseIsoYearMonth(todayIso), [todayIso]);

  const [activeTab, setActiveTab] = useState<PaymentsTab>('plans');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [cadenceFilter, setCadenceFilter] = useState<CadenceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);
  const [sortBy, setSortBy] = useState<SortBy>(readStoredSortBy);

  const [selectedYear, setSelectedYear] = useState(todayParts.year);
  const [calendarMonth, setCalendarMonth] = useState(todayParts.month);
  const [selectedDayIso, setSelectedDayIso] = useState<string>(todayIso);

  const [historyQuery, setHistoryQuery] = useState('');
  const [historyMonth, setHistoryMonth] = useState<string>('all');

  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PaymentPlan | null>(null);
  const [recordingPlan, setRecordingPlan] = useState<PaymentPlan | null>(null);
  const [deletingPlan, setDeletingPlan] = useState<PaymentPlan | null>(null);
  const [editingEntry, setEditingEntry] = useState<PaymentEntry | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<PaymentEntry | null>(null);

  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [fxBusy, setFxBusy] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const exportMenuRef = useRef<HTMLDivElement>(null);
  const lastCreateSignalRef = useRef<number>(openCreateSignal ?? 0);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [exportMenuOpen]);

  useEffect(() => {
    const next = openCreateSignal ?? 0;
    if (next > 0 && next !== lastCreateSignalRef.current) {
      lastCreateSignalRef.current = next;
      setEditingPlan(null);
      setPlanDialogOpen(true);
    }
  }, [openCreateSignal]);

  const handleSetViewMode = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const handleSetSortBy = useCallback((nextSort: SortBy) => {
    setSortBy(nextSort);
    try {
      window.localStorage.setItem(SORT_BY_STORAGE_KEY, nextSort);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const planById = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans]);

  const paidCycleEntryByPlanId = useMemo(() => {
    const map = new Map<string, PaymentEntry>();
    for (const plan of plans) {
      const paid = findLatestCyclePaymentEntry(plan, entries, todayIso);
      if (paid) map.set(plan.id, paid);
    }
    return map;
  }, [plans, entries, todayIso]);

  const [rustAnalytics, setRustAnalytics] = useState<{
    key: string;
    value: RustPaymentAnalyticsSnapshot;
  } | null>(null);
  const analyticsKey = useMemo(
    () =>
      `${todayIso}|${selectedYear}|${activeTab}|${defaultCurrency}|${fxRates.updatedAt}|${plans.length}|${entries.length}|${plans.map((p) => `${p.id}:${p.updatedAt}`).join(',')}|${entries.map((e) => `${e.id}:${e.updatedAt}`).join(',')}`,
    [todayIso, selectedYear, activeTab, defaultCurrency, fxRates.updatedAt, plans, entries],
  );

  useEffect(() => {
    if (!isTauriCoreAvailable()) return;
    let cancelled = false;
    const requestedYear =
      activeTab === 'calendar' && selectedYear !== todayParts.year ? selectedYear : null;
    void computePaymentAnalyticsViaRust({
      plans,
      entries,
      todayIso,
      selectedYear: requestedYear,
      targetCurrency: defaultCurrency,
      fx: fxRates,
    }).then((snapshot) => {
      if (!cancelled && snapshot) {
        setRustAnalytics({ key: analyticsKey, value: snapshot });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [analyticsKey, activeTab, selectedYear, todayParts.year, plans, entries, todayIso, defaultCurrency, fxRates]);

  const activeRustAnalytics = rustAnalytics?.key === analyticsKey ? rustAnalytics.value : null;

  const monthlyBurdenMinor = useMemo(
    () => activeRustAnalytics?.monthlyBurdenMinor ?? computeMonthlyBurden(plans, defaultCurrency, fxRates),
    [activeRustAnalytics, plans, defaultCurrency, fxRates],
  );

  const hasForeignActivePlans = useMemo(
    () => plans.some((p) => p.status === 'active' && p.cadence !== 'once' && p.currency !== defaultCurrency),
    [plans, defaultCurrency],
  );

  const currentMonthProgress = useMemo(
    () =>
      activeRustAnalytics?.currentMonthProgress ??
      computeCurrentMonthProgress(plans, entries, todayIso, defaultCurrency, fxRates),
    [activeRustAnalytics, plans, entries, todayIso, defaultCurrency, fxRates],
  );

  const currentYearSummary = useMemo(
    () =>
      activeRustAnalytics?.currentYearSummary ??
      computeYearlySummary(plans, entries, todayParts.year, defaultCurrency, fxRates),
    [activeRustAnalytics, plans, entries, todayParts.year, defaultCurrency, fxRates],
  );

  const otherYearSummary = useMemo(() => {
    if (activeTab !== 'calendar' || selectedYear === todayParts.year) return null;
    if (activeRustAnalytics?.selectedYearSummary) return activeRustAnalytics.selectedYearSummary;
    return computeYearlySummary(plans, entries, selectedYear, defaultCurrency, fxRates);
  }, [activeRustAnalytics, activeTab, selectedYear, todayParts.year, plans, entries, defaultCurrency, fxRates]);

  const selectedYearSummary =
    selectedYear === todayParts.year ? currentYearSummary : (otherYearSummary ?? currentYearSummary);

  const filteredPlans = useMemo(() => {
    let list = searchPaymentPlans(plans, searchQuery);
    if (statusFilter !== 'all') {
      list = list.filter((p) => p.status === statusFilter);
    }
    if (cadenceFilter !== 'all') {
      list = list.filter((p) => p.cadence === cadenceFilter);
    }
    return [...list].sort((a, b) => {
      const aActive = a.status === 'active' ? 0 : 1;
      const bActive = b.status === 'active' ? 0 : 1;

      if (sortBy === 'amount-desc' || sortBy === 'amount-asc') {
        const aVal = convertMinor(a.amountMinor, a.currency, defaultCurrency, fxRates) ?? a.amountMinor;
        const bVal = convertMinor(b.amountMinor, b.currency, defaultCurrency, fxRates) ?? b.amountMinor;
        if (aVal !== bVal) return sortBy === 'amount-desc' ? bVal - aVal : aVal - bVal;
        return a.name.localeCompare(b.name, 'tr-TR');
      }

      if (sortBy === 'name') {
        return a.name.localeCompare(b.name, 'tr-TR');
      }

      if (sortBy === 'category') {
        const aCat = a.category?.trim() || 'Diğer';
        const bCat = b.category?.trim() || 'Diğer';
        const catCmp = aCat.localeCompare(bCat, 'tr-TR');
        if (catCmp !== 0) return catCmp;
        return a.name.localeCompare(b.name, 'tr-TR');
      }

      // Default: 'due'
      if (aActive !== bActive) return aActive - bActive;
      if (aActive === 0) {
        const da = daysBetweenIso(todayIso, a.nextDueDate);
        const db = daysBetweenIso(todayIso, b.nextDueDate);
        if (da !== db) return da - db;
      }
      return a.name.localeCompare(b.name, 'tr-TR');
    });
  }, [plans, searchQuery, statusFilter, cadenceFilter, sortBy, defaultCurrency, fxRates, todayIso]);

  const sortedEntries = useMemo(() => sortPaymentEntriesNewestFirst(entries), [entries]);

  const availableHistoryMonths = useMemo(() => {
    const set = new Set<string>();
    for (const entry of sortedEntries) {
      if (entry.paidAt.length >= 7) {
        set.add(entry.paidAt.slice(0, 7));
      }
    }
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [sortedEntries]);

  const filteredEntries = useMemo(() => {
    const needle = trLowercase(historyQuery.trim());
    return sortedEntries.filter((entry) => {
      if (historyMonth !== 'all' && !entry.paidAt.startsWith(historyMonth)) {
        return false;
      }
      if (!needle) return true;
      const hay = [entry.planName, entry.note, entry.paidAt];
      return hay.some((v) => (v ? trLowercase(v).includes(needle) : false));
    });
  }, [sortedEntries, historyMonth, historyQuery]);

  // Calendar projection only computed when calendar tab is active
  const calendarData = useMemo(() => {
    if (activeTab !== 'calendar') {
      return {
        duesByDate: new Map<string, PaymentPlan[]>(),
        paidByDate: new Map<string, PaymentEntry[]>(),
        cells: [] as CalendarCellModel[],
        formattedByDate: new Map<string, string>(),
      };
    }

    const duesByDate = new Map<string, PaymentPlan[]>();
    for (const plan of plans) {
      if (plan.status !== 'active') continue;
      const dates = projectPlanDatesInMonth(plan, selectedYear, calendarMonth);
      for (const iso of dates) {
        const arr = duesByDate.get(iso) ?? [];
        arr.push(plan);
        duesByDate.set(iso, arr);
      }
    }

    const paidByDate = new Map<string, PaymentEntry[]>();
    const ymPrefix = makeMonthKey(selectedYear, calendarMonth);
    for (const entry of sortedEntries) {
      if (!entry.paidAt.startsWith(ymPrefix)) continue;
      const arr = paidByDate.get(entry.paidAt) ?? [];
      arr.push(entry);
      paidByDate.set(entry.paidAt, arr);
    }

    const totalDays = daysInMonth(selectedYear, calendarMonth);
    const firstUtc = new Date(Date.UTC(selectedYear, calendarMonth - 1, 1));
    const leadingBlanks = (firstUtc.getUTCDay() + 6) % 7; // Monday-first
    const cells: CalendarCellModel[] = [];
    const formattedByDate = new Map<string, string>();

    for (let i = 0; i < leadingBlanks; i += 1) {
      cells.push({
        key: `blank-lead-${i}`,
        iso: null,
        dayNum: 0,
        formattedDate: '',
        duesCount: 0,
        paidCount: 0,
        hasOverdue: false,
        hasUpcoming: false,
        totalMinor: 0,
      });
    }

    for (let d = 1; d <= totalDays; d += 1) {
      const iso = `${ymPrefix}-${String(d).padStart(2, '0')}`;
      const dues = duesByDate.get(iso) ?? [];
      const paid = paidByDate.get(iso) ?? [];
      const formattedDate = formatDateTr(iso);
      formattedByDate.set(iso, formattedDate);

      let hasOverdue = false;
      let hasUpcoming = false;
      let totalMinor = 0;

      for (const plan of dues) {
        const urg = getPlanUrgency(plan, todayIso);
        if (urg === 'overdue') hasOverdue = true;
        else if (urg === 'critical' || urg === 'upcoming') hasUpcoming = true;
        totalMinor += convertMinor(plan.amountMinor, plan.currency, defaultCurrency, fxRates) ?? plan.amountMinor;
      }

      for (const entry of paid) {
        totalMinor += convertMinor(entry.amountMinor, entry.currency, defaultCurrency, fxRates) ?? entry.amountMinor;
      }

      cells.push({
        key: iso,
        iso,
        dayNum: d,
        formattedDate,
        duesCount: dues.length,
        paidCount: paid.length,
        hasOverdue,
        hasUpcoming,
        totalMinor,
      });
    }

    let trailing = 0;
    while (cells.length % 7 !== 0) {
      cells.push({
        key: `blank-tail-${trailing}`,
        iso: null,
        dayNum: 0,
        formattedDate: '',
        duesCount: 0,
        paidCount: 0,
        hasOverdue: false,
        hasUpcoming: false,
        totalMinor: 0,
      });
      trailing += 1;
    }

    return { duesByDate, paidByDate, cells, formattedByDate };
  }, [activeTab, plans, sortedEntries, selectedYear, calendarMonth, todayIso, defaultCurrency, fxRates]);

  const progressRatio =
    currentMonthProgress.dueCount > 0
      ? Math.min(100, Math.round((currentMonthProgress.paidCount / currentMonthProgress.dueCount) * 100))
      : 0;

  const maxChartMonth = useMemo(
    () => Math.max(0, ...selectedYearSummary.byMonth),
    [selectedYearSummary.byMonth],
  );

  const fxStatusText = useMemo(() => {
    if (fxRates.source === 'fallback') return 'Varsayılan kur';
    if (fxRates.updatedAt > 0) {
      return `Kur: ${DATETIME_FMT_TR.format(new Date(fxRates.updatedAt))}`;
    }
    return fxRates.source === 'manual' ? 'Manuel kur' : 'Otomatik kur';
  }, [fxRates]);

  const handleQuickMarkPaid = async (plan: PaymentPlan) => {
    if (busyPlanId) return;
    setBannerError(null);
    setBusyPlanId(plan.id);
    try {
      await onQuickMarkPaid(plan);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Ödeme işaretlenemedi.');
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleRollbackPayment = async (plan: PaymentPlan, entry: PaymentEntry) => {
    if (!onRollbackPlanPayment || busyPlanId) return;
    setBannerError(null);
    setBusyPlanId(plan.id);
    try {
      await onRollbackPlanPayment(plan, entry);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Ödeme geri alınamadı.');
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleTogglePause = async (plan: PaymentPlan) => {
    if (busyPlanId) return;
    setBannerError(null);
    setBusyPlanId(plan.id);
    try {
      await onSavePlan({
        ...plan,
        status: plan.status === 'paused' ? 'active' : 'paused',
        updatedAt: Date.now(),
      });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Plan durumu güncellenemedi.');
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleRecordCustomPayment = async (opts: {
    plan: PaymentPlan;
    amountMinor: number;
    currency: CurrencyCode;
    paidAt: string;
    note?: string;
    advanceSchedule: boolean;
  }) => {
    const { updatedPlan, entry } = recordPlanPayment(opts.plan, {
      paidAt: opts.paidAt,
      amountMinor: opts.amountMinor,
      currency: opts.currency,
      note: opts.note,
      advanceSchedule: opts.advanceSchedule,
    });
    await onSaveEntry(entry);
    await onSavePlan(updatedPlan);
  };

  const handleRefreshFx = async () => {
    if (fxBusy) return;
    setBannerError(null);
    setFxBusy(true);
    try {
      await onRefreshFxRates();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Döviz kurları güncellenemedi.');
    } finally {
      setFxBusy(false);
    }
  };

  const handleExportText = useCallback(
    (format: PaymentExportFormat) => {
      setExportMenuOpen(false);
      if (onExportPaymentsText) {
        onExportPaymentsText(format);
        return;
      }
      const text = buildPaymentsBackupText({
        plans,
        entries,
        displayCurrency: defaultCurrency,
        rates: fxRates,
        format,
      });
      const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ivory-odemeler-${todayIso}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    [onExportPaymentsText, plans, entries, defaultCurrency, fxRates, todayIso],
  );

  const handleConfirmDeletePlan = async () => {
    if (!deletingPlan || deleteBusy) return;
    setDeleteBusy(true);
    setBannerError(null);
    try {
      await onDeletePlan(deletingPlan.id);
      setDeletingPlan(null);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Ödeme planı silinemedi.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleConfirmDeleteEntry = async () => {
    if (!deletingEntry || deleteBusy) return;
    setDeleteBusy(true);
    setBannerError(null);
    try {
      await onDeleteEntry(deletingEntry.id);
      setDeletingEntry(null);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Ödeme kaydı silinemedi.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSelectChartMonth = useCallback(
    (month: number) => {
      setCalendarMonth(month);
      setSelectedDayIso(`${makeMonthKey(selectedYear, month)}-01`);
    },
    [selectedYear],
  );

  const handleSelectDay = useCallback((iso: string) => {
    setSelectedDayIso(iso);
  }, []);

  const handleStepCalendarMonth = useCallback(
    (delta: number) => {
      let nextMonth = calendarMonth + delta;
      let nextYear = selectedYear;
      if (nextMonth < 1) {
        nextMonth = 12;
        nextYear -= 1;
      } else if (nextMonth > 12) {
        nextMonth = 1;
        nextYear += 1;
      }
      setCalendarMonth(nextMonth);
      setSelectedYear(nextYear);
      setSelectedDayIso(`${makeMonthKey(nextYear, nextMonth)}-01`);
    },
    [calendarMonth, selectedYear],
  );

  const selectedDayDues = calendarData.duesByDate.get(selectedDayIso) ?? [];
  const selectedDayPaid = calendarData.paidByDate.get(selectedDayIso) ?? [];
  const selectedDayLabel = calendarData.formattedByDate.get(selectedDayIso) ?? formatDateTr(selectedDayIso);

  const clearFilters = () => {
    setStatusFilter('all');
    setCadenceFilter('all');
    setSearchQuery('');
  };

  const renderPaidActionButton = (plan: PaymentPlan, compact = false) => {
    const paidEntry = paidCycleEntryByPlanId.get(plan.id) ?? null;
    const isBusy = busyPlanId === plan.id;

    if (paidEntry) {
      return (
        <button
          type="button"
          className="payment-paid-btn is-paid-active"
          disabled={isBusy || busyPlanId !== null}
          aria-pressed="true"
          aria-label={`${plan.name} ödemesini geri al`}
          title="Bu dönem ödendi — geri almak için tekrar tıklayın"
          onClick={() => {
            void handleRollbackPayment(plan, paidEntry);
          }}
        >
          <Check size={compact ? 12 : 13} aria-hidden="true" />
          <span>{isBusy ? 'Geri alınıyor...' : 'Ödendi'}</span>
        </button>
      );
    }

    if (plan.status === 'active') {
      return (
        <button
          type="button"
          className="payment-paid-btn is-unpaid"
          disabled={isBusy || busyPlanId !== null}
          aria-label={`${plan.name} ödendi olarak işaretle`}
          onClick={() => {
            void handleQuickMarkPaid(plan);
          }}
        >
          <span>{isBusy ? 'Kaydediliyor...' : 'Öde'}</span>
        </button>
      );
    }

    return null;
  };

  const renderPlanUtilityActions = (plan: PaymentPlan) => {
    const isBusy = busyPlanId === plan.id;
    return (
      <div className="payment-row-actions">
        <button
          type="button"
          className="payment-icon-btn"
          title="Özel ödeme kaydet"
          aria-label={`${plan.name} için özel ödeme kaydet`}
          onClick={() => setRecordingPlan(plan)}
        >
          <Receipt size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="payment-icon-btn"
          title="Düzenle"
          aria-label={`${plan.name} düzenle`}
          onClick={() => {
            setEditingPlan(plan);
            setPlanDialogOpen(true);
          }}
        >
          <Pencil size={15} aria-hidden="true" />
        </button>
        {(plan.status === 'active' || plan.status === 'paused') && (
          <button
            type="button"
            className="payment-icon-btn"
            title={plan.status === 'paused' ? 'Devam ettir' : 'Duraklat'}
            aria-label={
              plan.status === 'paused'
                ? `${plan.name} devam ettir`
                : `${plan.name} duraklat`
            }
            disabled={isBusy || busyPlanId !== null}
            onClick={() => {
              void handleTogglePause(plan);
            }}
          >
            {plan.status === 'paused' ? (
              <Play size={15} aria-hidden="true" />
            ) : (
              <Pause size={15} aria-hidden="true" />
            )}
          </button>
        )}
        <button
          type="button"
          className="payment-icon-btn is-danger"
          title="Sil"
          aria-label={`${plan.name} sil`}
          onClick={() => setDeletingPlan(plan)}
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
    );
  };

  return (
    <div className="payments-view">
      <header className="payments-header">
        <div className="payments-header-copy">
          <h1>Ödemeler</h1>
          <p>Abonelikler, faturalar, taksitler ve yıllık harcama özeti</p>
        </div>
        <div className="payments-header-actions">
          <div className="payments-export-wrap" ref={exportMenuRef}>
            <button
              type="button"
              className="personal-btn-secondary"
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              onClick={() => setExportMenuOpen((prev) => !prev)}
            >
              <Download size={15} aria-hidden="true" />
              <span>Yedeği İndir</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            {exportMenuOpen && (
              <div className="payments-export-menu" role="menu" aria-label="Yedek biçimi">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleExportText('md')}
                >
                  <strong>Markdown (.md)</strong>
                  <small>Tablolu, okunaklı rapor (önerilen)</small>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleExportText('txt')}
                >
                  <strong>Düz metin (.txt)</strong>
                  <small>Hizalı metin yedeği</small>
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            className="personal-btn-primary"
            onClick={() => {
              setEditingPlan(null);
              setPlanDialogOpen(true);
            }}
          >
            <Plus size={15} aria-hidden="true" />
            <span>Yeni Ödeme</span>
          </button>
        </div>
      </header>

      {bannerError && (
        <div className="personal-alert is-error" role="alert">
          {bannerError}
        </div>
      )}

      <div className="personal-dialog-tabs payments-tabs" role="tablist" aria-label="Ödemeler bölümleri">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'plans'}
          className={activeTab === 'plans' ? 'is-active' : undefined}
          onClick={() => setActiveTab('plans')}
        >
          <CreditCard size={14} aria-hidden="true" />
          <span>Ödemeler</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'calendar'}
          className={activeTab === 'calendar' ? 'is-active' : undefined}
          onClick={() => setActiveTab('calendar')}
        >
          <CalendarIcon size={14} aria-hidden="true" />
          <span>Yıllık &amp; Takvim</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          className={activeTab === 'history' ? 'is-active' : undefined}
          onClick={() => setActiveTab('history')}
        >
          <History size={14} aria-hidden="true" />
          <span>Geçmiş</span>
        </button>
      </div>

      {activeTab === 'plans' && (
        <>
          {/* 3 Compact KPI Cards */}
          <section className="payments-kpi-grid" aria-label="Ödeme özeti">
            <article className="payments-kpi-card">
              <div className="payments-kpi-top">
                <span>Aylık Sabit Yük</span>
                <button
                  type="button"
                  className="payments-kpi-refresh"
                  aria-label="Döviz kurlarını güncelle"
                  title="Döviz kurlarını güncelle"
                  disabled={fxBusy}
                  onClick={() => {
                    void handleRefreshFx();
                  }}
                >
                  <RefreshCw size={13} className={fxBusy ? 'payment-spin' : undefined} aria-hidden="true" />
                </button>
              </div>
              <strong className="payments-kpi-value">
                {formatMinor(monthlyBurdenMinor, defaultCurrency)}
              </strong>
              <div className="payments-kpi-meta">
                <span>{hasForeignActivePlans ? 'USD/EUR/GBP varsa dönüştürüldü' : 'Aktif yinelenen planlar'}</span>
                <span>{fxStatusText}</span>
              </div>
            </article>

            <article className="payments-kpi-card">
              <div className="payments-kpi-top">
                <span>Bu Ay Durumu</span>
                <span>{MONTH_SHORT_TR[currentMonthProgress.month - 1]}</span>
              </div>
              <strong className="payments-kpi-value">
                {currentMonthProgress.paidCount} / {currentMonthProgress.dueCount} ödendi
              </strong>
              <div className="payments-progress-track" aria-hidden="true">
                <div className="payments-progress-fill" style={{ width: `${progressRatio}%` }} />
              </div>
              <div className="payments-kpi-meta">
                <span>Kalan: {formatMinor(currentMonthProgress.remainingAmountMinor, defaultCurrency)}</span>
                <span>%{progressRatio}</span>
              </div>
            </article>

            <button
              type="button"
              className="payments-kpi-card"
              onClick={() => setActiveTab('calendar')}
              aria-label={`${todayParts.year} yıllık özet ve takvim görünümüne geç`}
            >
              <div className="payments-kpi-top">
                <span>Yıllık Toplam ({todayParts.year})</span>
                <ChevronRight size={14} aria-hidden="true" />
              </div>
              <strong className="payments-kpi-value">
                {formatMinor(currentYearSummary.actualPaidInTargetMinor, defaultCurrency)}
              </strong>
              <div className="payments-kpi-meta">
                <span>Ödenen gerçekleşen</span>
                <span>Kalan tahmin: {formatMinor(currentYearSummary.projectedRemainingInYearMinor, defaultCurrency)}</span>
              </div>
            </button>
          </section>

          {/* Filter Bar */}
          {plans.length > 0 && (
            <div className="payments-filter-bar">
              <div className="payments-filter-group" role="group" aria-label="Durum filtresi">
                {(
                  [
                    { value: 'active', label: 'Aktif' },
                    { value: 'all', label: 'Tümü' },
                    { value: 'paused', label: 'Duraklatılmış' },
                    { value: 'completed', label: 'Tamamlanan' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={statusFilter === item.value ? 'payments-pill is-active' : 'payments-pill'}
                    aria-pressed={statusFilter === item.value}
                    onClick={() => setStatusFilter(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="payments-search-controls">
                <PersonalSelect
                  className="payments-select"
                  ariaLabel="Sıklık filtresi"
                  value={cadenceFilter}
                  onChange={(value) => setCadenceFilter(value as CadenceFilter)}
                  options={[
                    { value: 'all', label: 'Tüm sıklıklar' },
                    { value: 'monthly', label: 'Aylık' },
                    { value: 'yearly', label: 'Yıllık' },
                    { value: 'weekly', label: 'Haftalık' },
                    { value: 'once', label: 'Tek Sefer' },
                  ]}
                />
                <PersonalSelect
                  className="payments-select"
                  ariaLabel="Sıralama"
                  value={sortBy}
                  onChange={(value) => handleSetSortBy(value as SortBy)}
                  options={[
                    { value: 'due', label: 'Yaklaşan tarih' },
                    { value: 'amount-desc', label: 'Tutar (Yüksek → Düşük)' },
                    { value: 'amount-asc', label: 'Tutar (Düşük → Yüksek)' },
                    { value: 'name', label: 'Ada göre (A–Z)' },
                    { value: 'category', label: 'Kategoriye göre' },
                  ]}
                />
                <div className="payments-view-switch" role="group" aria-label="Görünüm modu">
                  <button
                    type="button"
                    className={viewMode === 'list' ? 'is-active' : undefined}
                    aria-pressed={viewMode === 'list'}
                    onClick={() => handleSetViewMode('list')}
                  >
                    <List size={13} aria-hidden="true" />
                    <span>Liste</span>
                  </button>
                  <button
                    type="button"
                    className={viewMode === 'table' ? 'is-active' : undefined}
                    aria-pressed={viewMode === 'table'}
                    onClick={() => handleSetViewMode('table')}
                  >
                    <Table2 size={13} aria-hidden="true" />
                    <span>Tablo</span>
                  </button>
                  <button
                    type="button"
                    className={viewMode === 'grid' ? 'is-active' : undefined}
                    aria-pressed={viewMode === 'grid'}
                    onClick={() => handleSetViewMode('grid')}
                  >
                    <LayoutGrid size={13} aria-hidden="true" />
                    <span>Kartlar</span>
                  </button>
                </div>
                <div className="payments-search">
                  <Search size={14} aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Ödeme, kategori veya kart ara..."
                    aria-label="Ödemelerde ara"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Plan Views / Empty State */}
          {plans.length === 0 ? (
            <div className="payments-empty">
              <CreditCard size={28} aria-hidden="true" />
              <h2>Henüz kayıtlı ödeme yok</h2>
              <p>
                Aboneliklerini, faturalarını ve taksitlerini ekleyerek aylık yükünü ve ödeme geçmişini
                tek bakışta takip edebilirsin.
              </p>
              <div className="payments-empty-actions">
                <button
                  type="button"
                  className="personal-btn-primary"
                  onClick={() => {
                    setEditingPlan(null);
                    setPlanDialogOpen(true);
                  }}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>İlk ödemeni ekle</span>
                </button>
              </div>
            </div>
          ) : filteredPlans.length === 0 ? (
            <div className="payments-empty">
              <h2>Filtreye uyan ödeme bulunamadı</h2>
              <p>Arama metnini veya seçili durum/sıklık filtrelerini değiştirin.</p>
              <div className="payments-empty-actions">
                <button type="button" className="personal-btn-secondary" onClick={clearFilters}>
                  Filtreleri temizle
                </button>
              </div>
            </div>
          ) : viewMode === 'table' ? (
            <div className="payments-table-wrap">
              <table className="payments-table">
                <thead>
                  <tr>
                    <th>Ödeme</th>
                    <th>Tarih</th>
                    <th>Sıklık</th>
                    <th>Kategori</th>
                    <th className="is-right">Tutar</th>
                    <th>Durum</th>
                    <th className="is-right">İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlans.map((plan) => {
                    const urgency = getPlanUrgency(plan, todayIso);
                    const urgencyLabel = getUrgencyLabel(plan, todayIso);
                    const isActive = plan.status === 'active';
                    const isForeign = plan.currency !== defaultCurrency;
                    const converted = isForeign
                      ? convertMinor(plan.amountMinor, plan.currency, defaultCurrency, fxRates)
                      : null;
                    const rowClasses = [
                      isActive && urgency !== 'normal' ? `is-${urgency}` : '',
                      !isActive ? 'is-inactive' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    const badgeClass =
                      !isActive
                        ? plan.status === 'completed'
                          ? 'payment-badge is-success'
                          : 'payment-badge is-neutral'
                        : urgency !== 'normal'
                          ? `payment-badge is-${urgency}`
                          : 'payment-badge is-neutral';

                    return (
                      <tr
                        key={plan.id}
                        className={rowClasses || undefined}
                        data-urgency={isActive ? urgency : 'inactive'}
                      >
                        <td>
                          <div className="payments-table-plan-cell">
                            <PaymentLogo
                              name={plan.name}
                              brandId={plan.logoBrandId}
                              assetPath={plan.logoAssetPath}
                              mime={plan.logoMime}
                              size={34}
                              readLogoDataUrl={readLogoDataUrl}
                            />
                            <div className="payments-table-plan-copy">
                              <strong>{plan.name}</strong>
                              {(plan.paymentLabel || plan.isTrial || (plan.installmentTotal ?? 0) > 0) && (
                                <small>
                                  {[
                                    plan.paymentLabel,
                                    plan.isTrial ? 'Deneme' : null,
                                    typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0
                                      ? `${plan.installmentPaid ?? 0}/${plan.installmentTotal}`
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </small>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>{formatDateTr(plan.nextDueDate)}</td>
                        <td>
                          <span className="payment-meta-chip">{CADENCE_LABELS[plan.cadence]}</span>
                        </td>
                        <td>
                          {plan.category ? (
                            <span className="payment-meta-chip">{plan.category}</span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                        <td className="is-right">
                          <div className="payments-table-amount">
                            <strong>{formatMinor(plan.amountMinor, plan.currency)}</strong>
                            {converted !== null && (
                              <small>≈ {formatMinor(converted, defaultCurrency)}</small>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className={badgeClass}>
                            {isActive ? urgencyLabel : STATUS_LABELS[plan.status]}
                          </span>
                        </td>
                        <td className="is-right">
                          <div className="payments-table-actions">
                            {renderPaidActionButton(plan, true)}
                            {renderPlanUtilityActions(plan)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="payments-grid">
              {filteredPlans.map((plan) => {
                const urgency = getPlanUrgency(plan, todayIso);
                const urgencyLabel = getUrgencyLabel(plan, todayIso);
                const isActive = plan.status === 'active';
                const isForeign = plan.currency !== defaultCurrency;
                const converted = isForeign
                  ? convertMinor(plan.amountMinor, plan.currency, defaultCurrency, fxRates)
                  : null;
                const cardClasses = [
                  'payment-card',
                  isActive && urgency !== 'normal' ? `is-${urgency}` : '',
                  !isActive ? 'is-inactive' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const badgeClass =
                  !isActive
                    ? plan.status === 'completed'
                      ? 'payment-badge is-success'
                      : 'payment-badge is-neutral'
                    : urgency !== 'normal'
                      ? `payment-badge is-${urgency}`
                      : 'payment-badge is-neutral';

                return (
                  <article
                    key={plan.id}
                    className={cardClasses}
                    data-urgency={isActive ? urgency : 'inactive'}
                  >
                    <div className="payment-card-head">
                      <PaymentLogo
                        name={plan.name}
                        brandId={plan.logoBrandId}
                        assetPath={plan.logoAssetPath}
                        mime={plan.logoMime}
                        size={46}
                        readLogoDataUrl={readLogoDataUrl}
                      />
                      <div className="payment-card-copy">
                        <strong>{plan.name}</strong>
                        <small>{formatDateTr(plan.nextDueDate)}</small>
                      </div>
                    </div>

                    <div className="payment-card-body">
                      <div className="payment-card-amount">
                        <strong>{formatMinor(plan.amountMinor, plan.currency)}</strong>
                        {converted !== null && (
                          <small>≈ {formatMinor(converted, defaultCurrency)}</small>
                        )}
                      </div>
                      <span className={badgeClass}>
                        {isActive ? urgencyLabel : STATUS_LABELS[plan.status]}
                      </span>
                    </div>

                    <div className="payment-card-meta">
                      <span className="payment-meta-chip">{CADENCE_LABELS[plan.cadence]}</span>
                      {plan.category && <span className="payment-meta-chip">{plan.category}</span>}
                      {plan.paymentLabel && <span className="payment-meta-chip">{plan.paymentLabel}</span>}
                      {plan.isTrial && <span className="payment-badge is-upcoming">Deneme</span>}
                      {typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0 && (
                        <span className="payment-badge is-neutral">
                          {plan.installmentPaid ?? 0}/{plan.installmentTotal}
                        </span>
                      )}
                    </div>

                    <div className="payment-card-footer">
                      {renderPaidActionButton(plan)}
                      {renderPlanUtilityActions(plan)}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="payments-list">
              {filteredPlans.map((plan) => {
                const urgency = getPlanUrgency(plan, todayIso);
                const urgencyLabel = getUrgencyLabel(plan, todayIso);
                const isActive = plan.status === 'active';
                const isForeign = plan.currency !== defaultCurrency;
                const converted = isForeign
                  ? convertMinor(plan.amountMinor, plan.currency, defaultCurrency, fxRates)
                  : null;
                const rowClasses = [
                  'payment-row',
                  isActive && urgency !== 'normal' ? `is-${urgency}` : '',
                  !isActive ? 'is-inactive' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const badgeClass =
                  !isActive
                    ? plan.status === 'completed'
                      ? 'payment-badge is-success'
                      : 'payment-badge is-neutral'
                    : urgency !== 'normal'
                      ? `payment-badge is-${urgency}`
                      : 'payment-badge is-neutral';

                return (
                  <article
                    key={plan.id}
                    className={rowClasses}
                    data-urgency={isActive ? urgency : 'inactive'}
                  >
                    <PaymentLogo
                      name={plan.name}
                      brandId={plan.logoBrandId}
                      assetPath={plan.logoAssetPath}
                      mime={plan.logoMime}
                      size={46}
                      readLogoDataUrl={readLogoDataUrl}
                    />

                    <div className="payment-row-main">
                      <div className="payment-row-title-line">
                        <strong>{plan.name}</strong>
                        {plan.isTrial && <span className="payment-badge is-upcoming">Deneme</span>}
                        {typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0 && (
                          <span className="payment-badge is-neutral">
                            {plan.installmentPaid ?? 0}/{plan.installmentTotal}
                          </span>
                        )}
                      </div>
                      <div className="payment-row-meta">
                        <span>{formatDateTr(plan.nextDueDate)}</span>
                        <span className="payment-meta-chip">{CADENCE_LABELS[plan.cadence]}</span>
                        {plan.category && <span className="payment-meta-chip">{plan.category}</span>}
                        {plan.paymentLabel && <span className="payment-meta-chip">{plan.paymentLabel}</span>}
                      </div>
                    </div>

                    <div className="payment-row-side">
                      <div className="payment-row-amount">
                        <strong>{formatMinor(plan.amountMinor, plan.currency)}</strong>
                        {converted !== null && (
                          <small>≈ {formatMinor(converted, defaultCurrency)}</small>
                        )}
                      </div>

                      <span className={badgeClass}>
                        {isActive ? urgencyLabel : STATUS_LABELS[plan.status]}
                      </span>

                      {renderPaidActionButton(plan)}

                      {renderPlanUtilityActions(plan)}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {activeTab === 'calendar' && (
        <>
          <div className="payments-yearly-head">
            <div className="personal-section-heading" style={{ flex: 1, borderBottom: 0, paddingBottom: 0 }}>
              <h2>{selectedYear} Yıllık Harcama Özeti</h2>
            </div>
            <div className="payments-switcher" role="group" aria-label="Yıl seçici">
              <button
                type="button"
                aria-label="Önceki yıl"
                onClick={() => setSelectedYear((y) => y - 1)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <span>{selectedYear}</span>
              <button
                type="button"
                aria-label="Sonraki yıl"
                onClick={() => setSelectedYear((y) => y + 1)}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <section className="payments-kpi-grid" aria-label="Yıllık özet rakamları">
            <article className="payments-kpi-card">
              <div className="payments-kpi-top">
                <span>Gerçekleşen ({selectedYear})</span>
              </div>
              <strong className="payments-kpi-value">
                {formatMinor(selectedYearSummary.actualPaidInTargetMinor, defaultCurrency)}
              </strong>
              <div className="payments-kpi-meta">
                <span>Tek seferlikler dahil tüm kayıtlı ödemeler</span>
              </div>
            </article>
            <article className="payments-kpi-card">
              <div className="payments-kpi-top">
                <span>Yıllık Sabit Tahmin</span>
              </div>
              <strong className="payments-kpi-value">
                {formatMinor(selectedYearSummary.projectedAnnualRecurringMinor, defaultCurrency)}
              </strong>
              <div className="payments-kpi-meta">
                <span>Aktif yinelenen planların 12 aylık karşılığı</span>
              </div>
            </article>
            <article className="payments-kpi-card">
              <div className="payments-kpi-top">
                <span>Yıl Sonuna Kalan</span>
              </div>
              <strong className="payments-kpi-value">
                {formatMinor(selectedYearSummary.projectedRemainingInYearMinor, defaultCurrency)}
              </strong>
              <div className="payments-kpi-meta">
                <span>{selectedYear} içindeki bekleyen planlar</span>
              </div>
            </article>
          </section>

          <YearlyChartPanel
            selectedYear={selectedYear}
            currentYear={todayParts.year}
            currentMonth={todayParts.month}
            calendarMonth={calendarMonth}
            byMonth={selectedYearSummary.byMonth}
            actualPaidInTargetMinor={selectedYearSummary.actualPaidInTargetMinor}
            maxChartMonth={maxChartMonth}
            defaultCurrency={defaultCurrency}
            onSelectMonth={handleSelectChartMonth}
          />

          <section className="payments-calendar-panel" aria-label="Aylık ödeme takvimi">
            <div className="payments-yearly-head">
              <div className="personal-section-heading" style={{ flex: 1, borderBottom: 0, paddingBottom: 0 }}>
                <h2>{MONTH_LONG_TR[calendarMonth - 1]} {selectedYear} Takvimi</h2>
              </div>
              <div className="payments-switcher" role="group" aria-label="Ay seçici">
                <button
                  type="button"
                  aria-label="Önceki ay"
                  onClick={() => handleStepCalendarMonth(-1)}
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                <span>{MONTH_SHORT_TR[calendarMonth - 1]}</span>
                <button
                  type="button"
                  aria-label="Sonraki ay"
                  onClick={() => handleStepCalendarMonth(1)}
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            <MonthlyCalendarGrid
              cells={calendarData.cells}
              todayIso={todayIso}
              selectedDayIso={selectedDayIso}
              onSelectDay={handleSelectDay}
            />

            <div className="payments-day-detail">
              <h3>{selectedDayLabel}</h3>
              {selectedDayDues.length === 0 && selectedDayPaid.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
                  Bu gün için planlanan veya kayıtlı ödeme yok.
                </p>
              ) : (
                <>
                  {selectedDayDues.map((plan) => (
                    <div key={`due-${plan.id}-${selectedDayIso}`} className="payments-day-item">
                      <div className="payments-day-item-copy">
                        <strong>{plan.name}</strong>
                        <small>Planlanan · {CADENCE_LABELS[plan.cadence]}</small>
                      </div>
                      <div className="payments-day-item-right">
                        <span>{formatMinor(plan.amountMinor, plan.currency)}</span>
                        <span className={`payment-badge is-${getPlanUrgency(plan, todayIso)}`}>
                          {getUrgencyLabel(plan, todayIso)}
                        </span>
                        {renderPaidActionButton(plan, true)}
                      </div>
                    </div>
                  ))}
                  {selectedDayPaid.map((entry) => {
                    const matchedPlan = planById.get(entry.planId);
                    const canRollback =
                      matchedPlan && paidCycleEntryByPlanId.get(matchedPlan.id)?.id === entry.id;
                    return (
                      <div key={`paid-${entry.id}`} className="payments-day-item">
                        <div className="payments-day-item-copy">
                          <strong>{entry.planName}</strong>
                          <small>
                            Ödendi{entry.note ? ` · ${entry.note}` : ''}
                          </small>
                        </div>
                        <div className="payments-day-item-right">
                          {canRollback && matchedPlan ? (
                            renderPaidActionButton(matchedPlan, true)
                          ) : (
                            <span className="payment-badge is-success">Ödendi</span>
                          )}
                          <strong>{formatMinor(entry.amountMinor, entry.currency)}</strong>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </section>
        </>
      )}

      {activeTab === 'history' && (
        <>
          <div className="payments-filter-bar">
            <div className="payments-filter-group">
              <PersonalSelect
                className="payments-select"
                ariaLabel="Ay filtresi"
                value={historyMonth}
                onChange={setHistoryMonth}
                options={[
                  { value: 'all', label: 'Tüm aylar' },
                  ...availableHistoryMonths.map((ym) => ({
                    value: ym,
                    label: formatMonthKeyLabel(ym),
                  })),
                ]}
              />
            </div>
            <div className="payments-search-controls">
              <div className="payments-search">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Geçmişte ara..."
                  aria-label="Ödeme geçmişinde ara"
                />
              </div>
            </div>
          </div>

          {sortedEntries.length === 0 ? (
            <div className="payments-empty">
              <History size={28} aria-hidden="true" />
              <h2>Henüz ödeme kaydı yok</h2>
              <p>Bir ödemeyi “Ödendi” olarak işaretlediğinde burada kronolojik olarak listelenir.</p>
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="payments-empty">
              <h2>Filtreye uyan kayıt bulunamadı</h2>
              <div className="payments-empty-actions">
                <button
                  type="button"
                  className="personal-btn-secondary"
                  onClick={() => {
                    setHistoryMonth('all');
                    setHistoryQuery('');
                  }}
                >
                  Filtreleri temizle
                </button>
              </div>
            </div>
          ) : (
            <div className="payments-history-list">
              {filteredEntries.map((entry) => {
                const matchedPlan = planById.get(entry.planId);
                const isForeign = entry.currency !== defaultCurrency;
                const converted = isForeign
                  ? convertMinor(entry.amountMinor, entry.currency, defaultCurrency, fxRates)
                  : null;
                return (
                  <article key={entry.id} className="payment-history-row">
                    <PaymentLogo
                      name={entry.planName}
                      brandId={matchedPlan?.logoBrandId}
                      assetPath={matchedPlan?.logoAssetPath}
                      mime={matchedPlan?.logoMime}
                      size={38}
                      readLogoDataUrl={readLogoDataUrl}
                    />
                    <div className="payment-history-copy">
                      <strong>{entry.planName}</strong>
                      <small>
                        {formatDateTr(entry.paidAt)}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </small>
                    </div>
                    <div className="payment-history-amount">
                      <strong>{formatMinor(entry.amountMinor, entry.currency)}</strong>
                      {converted !== null && (
                        <small>≈ {formatMinor(converted, defaultCurrency)}</small>
                      )}
                    </div>
                    <div className="payment-row-actions">
                      <button
                        type="button"
                        className="payment-icon-btn"
                        title="Düzenle"
                        aria-label={`${entry.planName} kaydını düzenle`}
                        onClick={() => setEditingEntry(entry)}
                      >
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="payment-icon-btn is-danger"
                        title="Sil"
                        aria-label={`${entry.planName} kaydını sil`}
                        onClick={() => setDeletingEntry(entry)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Dialogs */}
      {planDialogOpen && (
        <PaymentPlanDialog
          plan={editingPlan}
          todayIso={todayIso}
          defaultCurrency={defaultCurrency}
          defaultReminderDays={preferences.defaultReminderDays}
          autoFetchLogos={preferences.autoFetchLogos}
          readLogoDataUrl={readLogoDataUrl}
          putLogoAsset={putLogoAsset}
          onSave={onSavePlan}
          onClose={() => {
            setPlanDialogOpen(false);
            setEditingPlan(null);
          }}
        />
      )}

      {recordingPlan && (
        <RecordPaymentDialog
          plan={recordingPlan}
          todayIso={todayIso}
          onRecord={handleRecordCustomPayment}
          onClose={() => setRecordingPlan(null)}
        />
      )}

      {editingEntry && (
        <EditEntryDialog
          entry={editingEntry}
          onSave={onSaveEntry}
          onClose={() => setEditingEntry(null)}
        />
      )}

      {deletingPlan && (
        <PersonalDialog
          title="Ödeme planını sil"
          subtitle={deletingPlan.name}
          icon={<Trash2 size={16} />}
          size="sm"
          onClose={() => setDeletingPlan(null)}
        >
          <p>
            <strong>{deletingPlan.name}</strong> ödeme planı kaldırılacak. Geçmişte kaydedilmiş ödeme
            hareketleri korunur.
          </p>
          <div className="payment-dialog-footer">
            <button
              type="button"
              className="personal-btn-secondary"
              disabled={deleteBusy}
              onClick={() => setDeletingPlan(null)}
            >
              Vazgeç
            </button>
            <button
              type="button"
              className="personal-btn-danger"
              disabled={deleteBusy}
              onClick={() => {
                void handleConfirmDeletePlan();
              }}
            >
              {deleteBusy ? 'Siliniyor...' : 'Sil'}
            </button>
          </div>
        </PersonalDialog>
      )}

      {deletingEntry && (
        <PersonalDialog
          title="Ödeme kaydını sil"
          subtitle={`${deletingEntry.planName} · ${formatDateTr(deletingEntry.paidAt)}`}
          icon={<Trash2 size={16} />}
          size="sm"
          onClose={() => setDeletingEntry(null)}
        >
          <p>
            <strong>{formatMinor(deletingEntry.amountMinor, deletingEntry.currency)}</strong> tutarındaki
            ödeme kaydı silinecek.
          </p>
          <div className="payment-dialog-footer">
            <button
              type="button"
              className="personal-btn-secondary"
              disabled={deleteBusy}
              onClick={() => setDeletingEntry(null)}
            >
              Vazgeç
            </button>
            <button
              type="button"
              className="personal-btn-danger"
              disabled={deleteBusy}
              onClick={() => {
                void handleConfirmDeleteEntry();
              }}
            >
              {deleteBusy ? 'Siliniyor...' : 'Kaydı sil'}
            </button>
          </div>
        </PersonalDialog>
      )}
    </div>
  );
});
