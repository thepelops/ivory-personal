import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  CheckSquare,
  CreditCard,
  FileText,
  FileUp,
  Flame,
  Headphones,
  PenTool,
  Timer,
  Type,
} from 'lucide-react';
import type { AppViewType, Note } from '../types/note';
import type { CurrencyCode, PaymentEntry, PaymentPlan } from '../types/payment';
import {
  computeLiveContentStats,
  getLast7DaysActivity,
  setRecordStudyTime,
  useStudyStats,
} from '../utils/studyStats';
import { extractTasks } from '../utils/tasks';
import {
  formatMinor,
  getHomeAlertPlans,
  getPlanUrgency,
  todayIso as getTodayIso,
} from '../utils/paymentCore';

export interface ProfileTaskSummary {
  id: string;
  status: 'todo' | 'inprogress' | 'completed';
  createdAt?: number;
  updatedAt?: number;
  deleted?: boolean;
}

export interface ProfileViewProps {
  notes: Note[];
  tasks?: ProfileTaskSummary[];
  paymentPlans?: PaymentPlan[];
  paymentEntries?: PaymentEntry[];
  revisionTimestamps?: number[];
  todayIso?: string;
  onNavigate: (view: AppViewType) => void;
  onSelectNote?: (noteId: string) => void;
}

type ChartMode = 'workspace' | 'focus';

const DATE_HEADER_FMT = new Intl.DateTimeFormat('tr-TR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const SHORT_DATE_FMT = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
});

const SHORT_TIME_FMT = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit',
  minute: '2-digit',
});

function formatDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(totalMinutes));
  if (safe < 60) return `${safe} dk`;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hours} sa ${mins} dk` : `${hours} sa`;
}

function formatRelativeDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return `Bugün ${SHORT_TIME_FMT.format(date)}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Dün';
  return SHORT_DATE_FMT.format(date);
}

function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Günaydın';
  if (hour >= 12 && hour < 18) return 'İyi günler';
  if (hour >= 18 && hour < 23) return 'İyi akşamlar';
  return 'İyi geceler';
}

function toLocalDateKey(timestamp: number): string | null {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getItemKindMeta(note: Note): {
  label: string;
  target: AppViewType;
  Icon: React.FC<{ size?: number; className?: string }>;
} {
  if (note.kind === 'notebook') {
    return { label: 'Defter', target: 'notebooks', Icon: BookOpen };
  }
  if (note.kind === 'pdf') {
    return { label: 'PDF', target: 'pdfs', Icon: FileUp };
  }
  if (note.mode === 'canvas') {
    return { label: 'Tuval', target: 'canvas', Icon: PenTool };
  }
  return { label: 'Not', target: 'notes', Icon: FileText };
}

const CHART_HEIGHT = 200;
const CHART_TOP_PAD = 22;
const CHART_BOTTOM_PAD = 6;
const CHART_INNER_HEIGHT = CHART_HEIGHT - CHART_TOP_PAD - CHART_BOTTOM_PAD;

export const ProfileView: React.FC<ProfileViewProps> = ({
  notes,
  tasks = [],
  paymentPlans = [],
  paymentEntries = [],
  revisionTimestamps = [],
  todayIso,
  onNavigate,
  onSelectNote,
}) => {
  const stats = useStudyStats();
  const contentStats = useMemo(() => computeLiveContentStats(notes), [notes]);
  const last7DaysFocus = useMemo(() => getLast7DaysActivity(stats), [stats]);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
  const [chartModeOverride, setChartModeOverride] = useState<ChartMode | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [plotWidth, setPlotWidth] = useState(540);

  const resolvedTodayIso = todayIso || getTodayIso();

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setPlotWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const greeting = useMemo(() => getTimeOfDayGreeting(), []);
  const todayLabel = useMemo(() => DATE_HEADER_FMT.format(new Date()), []);

  const recentItems = useMemo(
    () =>
      notes
        .filter(n => !n.isTrashed && !n.isLocked && n.kind !== 'notebook-page')
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 3),
    [notes],
  );

  // Real workspace activity over the last 7 days (notes, history, revisions, tasks, payments)
  const last7DaysCombined = useMemo(() => {
    const dayKeySet = new Set(last7DaysFocus.map(d => d.dateKey));
    const bucketByDay = new Map<
      string,
      { contentEvents: number; taskEvents: number; paymentEvents: number; revisionEvents: number }
    >();

    const ensureBucket = (key: string) => {
      let b = bucketByDay.get(key);
      if (!b) {
        b = { contentEvents: 0, taskEvents: 0, paymentEvents: 0, revisionEvents: 0 };
        bucketByDay.set(key, b);
      }
      return b;
    };

    const recordedNoteDayPairs = new Set<string>();
    const bumpContent = (ts: number, dedupeKey?: string) => {
      const key = toLocalDateKey(ts);
      if (!key || !dayKeySet.has(key)) return;
      if (dedupeKey) {
        const pair = `${dedupeKey}:${key}`;
        if (recordedNoteDayPairs.has(pair)) return;
        recordedNoteDayPairs.add(pair);
      }
      ensureBucket(key).contentEvents += 1;
    };

    for (const note of notes) {
      if (note.isTrashed) continue;
      bumpContent(note.createdAt, `nc-${note.id}`);
      bumpContent(note.updatedAt, `nu-${note.id}`);
      if (Array.isArray(note.history)) {
        for (const h of note.history) {
          bumpContent(h.timestamp);
        }
      }
    }

    for (const task of tasks) {
      if (task.deleted) continue;
      const seen = new Set<string>();
      for (const ts of [task.createdAt, task.updatedAt]) {
        if (!ts) continue;
        const key = toLocalDateKey(ts);
        if (!key || !dayKeySet.has(key) || seen.has(key)) continue;
        seen.add(key);
        ensureBucket(key).taskEvents += 1;
      }
    }

    for (const entry of paymentEntries) {
      const key = entry.paidAt;
      if (key && dayKeySet.has(key)) {
        ensureBucket(key).paymentEvents += 1;
      }
    }

    // Track real DAG revisions separately so we only fall back or enrich without inflating duplicate clicks.
    const revisionDayCounts = new Map<string, number>();
    for (const ts of revisionTimestamps) {
      const key = toLocalDateKey(ts);
      if (key && dayKeySet.has(key)) {
        revisionDayCounts.set(key, (revisionDayCounts.get(key) || 0) + 1);
      }
    }

    return last7DaysFocus.map(day => {
      const b = bucketByDay.get(day.dateKey);
      const contentEvents = b?.contentEvents || 0;
      const taskEvents = b?.taskEvents || 0;
      const paymentEvents = b?.paymentEvents || 0;
      const revisionEvents = revisionDayCounts.get(day.dateKey) || 0;
      // Primary count prefers explicit entity activity; if DAG has extra revisions beyond content events, include the delta.
      const extraRevisions = Math.max(0, revisionEvents - contentEvents);
      const totalEvents = contentEvents + taskEvents + paymentEvents + extraRevisions;
      return {
        ...day,
        contentEvents,
        taskEvents,
        paymentEvents,
        revisionEvents,
        extraRevisions,
        totalEvents,
      };
    });
  }, [last7DaysFocus, notes, tasks, paymentEntries, revisionTimestamps]);

  const weeklyStudyMin = useMemo(
    () => last7DaysCombined.reduce((sum, d) => sum + d.studyMin, 0),
    [last7DaysCombined],
  );
  const weeklyAudioMin = useMemo(
    () => last7DaysCombined.reduce((sum, d) => sum + d.focusAudioMin, 0),
    [last7DaysCombined],
  );
  const weeklyFocusTotalMin = weeklyStudyMin + weeklyAudioMin;
  const weeklyEventsTotal = useMemo(
    () => last7DaysCombined.reduce((sum, d) => sum + d.totalEvents, 0),
    [last7DaysCombined],
  );
  const weeklyContentEvents = useMemo(
    () => last7DaysCombined.reduce((sum, d) => sum + d.contentEvents + d.extraRevisions, 0),
    [last7DaysCombined],
  );
  const weeklyTaskPaymentEvents = useMemo(
    () => last7DaysCombined.reduce((sum, d) => sum + d.taskEvents + d.paymentEvents, 0),
    [last7DaysCombined],
  );

  // Choose the most informative mode automatically when user hasn't picked manually.
  const activeMode: ChartMode =
    chartModeOverride ?? (weeklyFocusTotalMin > 0 ? 'focus' : 'workspace');

  const isFocusMode = activeMode === 'focus';
  const hasModeData = isFocusMode ? weeklyFocusTotalMin > 0 : weeklyEventsTotal > 0;

  const selectedDay =
    selectedDayIndex !== null ? (last7DaysCombined[selectedDayIndex] ?? null) : null;

  const chartMax = useMemo(() => {
    if (isFocusMode) {
      const rawMax = Math.max(30, ...last7DaysCombined.map(d => d.totalMin));
      return Math.ceil(rawMax / 10) * 10;
    }
    const rawMax = Math.max(4, ...last7DaysCombined.map(d => d.totalEvents));
    if (rawMax <= 6) return 6;
    if (rawMax <= 10) return 10;
    return Math.ceil(rawMax / 4) * 4;
  }, [last7DaysCombined, isFocusMode]);

  const y0 = CHART_TOP_PAD + CHART_INNER_HEIGHT;
  const y50 = CHART_TOP_PAD + CHART_INNER_HEIGHT / 2;
  const y100 = CHART_TOP_PAD;
  const slotWidth = plotWidth / Math.max(1, last7DaysCombined.length);
  const trackGap = Math.max(6, Math.min(12, Math.round(slotWidth * 0.16)));
  const trackWidth = Math.max(14, slotWidth - trackGap);
  const barWidth = Math.max(10, Math.min(34, Math.min(trackWidth - 8, Math.round(trackWidth * 0.56))));
  const showUnit = slotWidth >= 56;

  const chartPoints = useMemo(() => {
    return last7DaysCombined.map((day, idx) => {
      const slotX = idx * slotWidth;
      const trackX = slotX + trackGap / 2;
      const cx = slotX + slotWidth / 2;
      const barX = cx - barWidth / 2;

      const primaryVal = isFocusMode ? day.studyMin : day.contentEvents + day.extraRevisions;
      const secondaryVal = isFocusMode ? day.focusAudioMin : day.taskEvents + day.paymentEvents;
      const totalVal = isFocusMode ? day.totalMin : day.totalEvents;

      let primaryH = primaryVal > 0 ? Math.max(4, (primaryVal / chartMax) * CHART_INNER_HEIGHT) : 0;
      let secondaryH =
        secondaryVal > 0 ? Math.max(4, (secondaryVal / chartMax) * CHART_INNER_HEIGHT) : 0;
      const stackedH = primaryH + secondaryH;
      if (stackedH > CHART_INNER_HEIGHT) {
        const scale = CHART_INNER_HEIGHT / stackedH;
        primaryH *= scale;
        secondaryH *= scale;
      }

      const primaryY = y0 - primaryH;
      const secondaryY = primaryY - secondaryH;
      const totalH = primaryH + secondaryH;
      const totalY = totalVal > 0 ? secondaryY : y0;

      return {
        day,
        idx,
        slotX,
        trackX,
        cx,
        barX,
        primaryVal,
        secondaryVal,
        totalVal,
        primaryH,
        secondaryH,
        totalH,
        primaryY,
        secondaryY,
        totalY,
      };
    });
  }, [last7DaysCombined, slotWidth, trackGap, barWidth, chartMax, y0, isFocusMode]);

  const trendPolylinePoints = useMemo(
    () => chartPoints.map(p => `${p.cx.toFixed(1)},${p.totalY.toFixed(1)}`).join(' '),
    [chartPoints],
  );

  // Task Summary (note-extracted + first-class DAG tasks)
  const taskSummary = useMemo(() => {
    const noteTasks = extractTasks(notes);
    let todo = 0;
    let inprogress = 0;
    let completed = 0;

    for (const t of noteTasks) {
      if (t.status === 'completed') completed += 1;
      else if (t.status === 'inprogress') inprogress += 1;
      else todo += 1;
    }

    for (const t of tasks) {
      if (t.deleted) continue;
      if (t.status === 'completed') completed += 1;
      else if (t.status === 'inprogress') inprogress += 1;
      else todo += 1;
    }

    const total = todo + inprogress + completed;
    const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { todo, inprogress, completed, total, completionPct };
  }, [notes, tasks]);

  // Payment Summary (never mix currencies)
  const paymentSummary = useMemo(() => {
    const activePlans = paymentPlans.filter(p => p.status === 'active');
    const alertPlans = getHomeAlertPlans(paymentPlans, resolvedTodayIso);
    const overdueCount = alertPlans.filter(p => getPlanUrgency(p, resolvedTodayIso) === 'overdue').length;
    const currentMonthPrefix = resolvedTodayIso.slice(0, 7);

    const monthPaidByCurrency = new Map<CurrencyCode, number>();
    let monthEntryCount = 0;
    for (const entry of paymentEntries) {
      if (entry.paidAt.startsWith(currentMonthPrefix)) {
        monthEntryCount += 1;
        monthPaidByCurrency.set(
          entry.currency,
          (monthPaidByCurrency.get(entry.currency) || 0) + entry.amountMinor,
        );
      }
    }

    const paidCurrencyTotals = Array.from(monthPaidByCurrency.entries()).sort((a, b) => b[1] - a[1]);

    return {
      activeCount: activePlans.length,
      alertCount: alertPlans.length,
      overdueCount,
      monthEntryCount,
      paidCurrencyTotals,
    };
  }, [paymentPlans, paymentEntries, resolvedTodayIso]);

  const habitMetrics: {
    id: string;
    label: string;
    value: string;
    subtitle: string;
    highlight?: boolean;
    Icon: React.FC<{ size?: number; className?: string }>;
  }[] = [
    {
      id: 'study',
      label: 'Odaklanma Süresi',
      value: formatDuration(stats.totalStudyMin),
      subtitle:
        stats.pomodoroSessions > 0
          ? `${stats.pomodoroSessions} pomodoro oturumu tamamlandı`
          : weeklyEventsTotal > 0
            ? `Bu hafta ${weeklyEventsTotal} çalışma hareketi`
            : 'İlk pomodoro oturumun hazır',
      Icon: Timer,
    },
    {
      id: 'audio',
      label: 'Ortam Sesi',
      value: formatDuration(stats.totalFocusAudioMin),
      subtitle:
        stats.totalFocusAudioMin > 0
          ? 'Sakin dinleme süresi'
          : 'Çalışırken hafif bir fon açabilirsin',
      Icon: Headphones,
    },
    {
      id: 'streak',
      label: 'Günlük Seri',
      value: `${stats.streakDays} gün`,
      subtitle:
        stats.streakDays > 0
          ? 'Düzenli ritmin sürüyor'
          : 'Bugün kısa bir başlangıç yeter',
      highlight: true,
      Icon: Flame,
    },
  ];

  const libraryTiles: {
    id: string;
    label: string;
    count: number;
    target: AppViewType;
    Icon: React.FC<{ size?: number; className?: string }>;
  }[] = [
    { id: 'notes', label: 'Notlar', count: contentStats.notes, target: 'notes', Icon: FileText },
    { id: 'canvas', label: 'Tuvaller', count: contentStats.canvases, target: 'canvas', Icon: PenTool },
    { id: 'notebooks', label: 'Defterler', count: contentStats.notebooks, target: 'notebooks', Icon: BookOpen },
    { id: 'pdfs', label: "PDF'ler", count: contentStats.pdfs, target: 'pdfs', Icon: FileUp },
  ];

  const readoutPrimary = isFocusMode
    ? formatDuration(selectedDay ? selectedDay.studyMin : weeklyStudyMin)
    : `${selectedDay ? selectedDay.contentEvents + selectedDay.extraRevisions : weeklyContentEvents}`;
  const readoutSecondary = isFocusMode
    ? formatDuration(selectedDay ? selectedDay.focusAudioMin : weeklyAudioMin)
    : `${selectedDay ? selectedDay.taskEvents + selectedDay.paymentEvents : weeklyTaskPaymentEvents}`;
  const readoutTotal = isFocusMode
    ? formatDuration(selectedDay ? selectedDay.totalMin : weeklyFocusTotalMin)
    : `${selectedDay ? selectedDay.totalEvents : weeklyEventsTotal}`;

  return (
    <section
      className="h-full overflow-y-auto px-4 py-6 sm:px-7 sm:py-8 lg:px-10 text-[var(--text-primary)]"
      aria-label="Profil ve çalışma özeti"
    >
      <div className="max-w-5xl mx-auto space-y-4 sm:space-y-5 pb-6">
        {/* 1. Bütünleşik Editoryal Hero + Metrik Şeridi */}
        <header className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] border-t-2 border-t-[var(--accent-primary)] bg-[var(--bg-card)] overflow-hidden">
          <div className="px-5 py-5 sm:px-6 sm:py-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 sm:gap-6">
            <div className="min-w-0 space-y-1.5 text-left">
              <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-[var(--text-muted)]">
                {todayLabel}
              </div>
              <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--text-primary)] !m-0 leading-tight">
                {greeting}
              </h1>
              <p className="text-sm text-[var(--text-secondary)] !m-0 leading-relaxed">
                {stats.streakDays > 0
                  ? `${stats.streakDays} günlük çalışma ritmin devam ediyor.`
                  : weeklyEventsTotal > 0
                    ? `Son 7 günde ${weeklyEventsTotal} çalışma hareketi kaydedildi. Tüm verilerin bu cihazda kalır.`
                    : 'Bugün sakin bir başlangıç yapabilirsin. Tüm verilerin bu cihazda kalır.'}
              </p>
            </div>

            <div className="shrink-0 flex items-center sm:justify-end">
              <button
                type="button"
                role="switch"
                aria-checked={stats.recordStudyTime}
                onClick={() => setRecordStudyTime(!stats.recordStudyTime)}
                className="inline-flex items-center justify-between gap-3 sm:gap-4 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] px-3 py-2 min-h-[38px] [@media(pointer:coarse)]:min-h-[44px] w-full sm:w-auto sm:min-w-[248px] transition-colors cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--accent-primary)]"
              >
                <span className="inline-flex items-center gap-2 min-w-0 text-left">
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-[2px] shrink-0 border transition-colors ${
                      stats.recordStudyTime
                        ? 'bg-[var(--accent-button)] border-[var(--accent-button)]'
                        : 'bg-transparent border-[var(--border-strong)]'
                    }`}
                  />
                  <span className="text-xs text-[var(--text-primary)] truncate">
                    Çalışma sürelerimi hatırla
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="inline-flex shrink-0 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-main)] text-[10px] font-medium tracking-wide overflow-hidden"
                >
                  <span
                    className={`px-2 py-0.5 transition-colors ${
                      stats.recordStudyTime
                        ? 'bg-[var(--accent-button)] text-[var(--on-accent)]'
                        : 'bg-transparent text-[var(--text-muted)]'
                    }`}
                  >
                    Açık
                  </span>
                  <span className="w-px bg-[var(--border-subtle)]" />
                  <span
                    className={`px-2 py-0.5 transition-colors ${
                      !stats.recordStudyTime
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        : 'bg-transparent text-[var(--text-muted)]'
                    }`}
                  >
                    Kapalı
                  </span>
                </span>
              </button>
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40">
            {habitMetrics.map(metric => {
              const Icon = metric.Icon;
              return (
                <div key={metric.id} className="px-5 py-4 sm:px-6 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                      {metric.label}
                    </div>
                    <div className="text-2xl font-bold tabular-nums tracking-tight text-[var(--text-primary)] leading-none">
                      {metric.value}
                    </div>
                    <p className="text-[11.5px] text-[var(--text-muted)] !m-0 leading-snug pt-0.5">
                      {metric.subtitle}
                    </p>
                  </div>
                  <span
                    className={`w-8 h-8 rounded-[var(--radius-sm)] border flex items-center justify-center shrink-0 ${
                      metric.highlight
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-primary)]'
                        : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    <Icon size={15} />
                  </span>
                </div>
              );
            })}
          </div>
        </header>

        {/* 2. İki Sütunlu Bütünleşik Bento Grid (eşit alt hiza) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Sol Sütun: Haftalık Ritim + Görev & Ödeme Özetleri */}
          <div className="lg:col-span-7 flex flex-col gap-4 min-w-0">
            <section
              className="flex-1 flex flex-col rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 gap-3.5"
              aria-label="Haftalık çalışma ritmi"
            >
              <div className="flex flex-col gap-3 pb-3 border-b border-[var(--border-subtle)]">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-[var(--text-primary)] !m-0 tracking-tight inline-flex items-center gap-1.5">
                        <Activity size={14} className="text-[var(--accent-primary)] shrink-0" />
                        <span>Haftalık Ritmin</span>
                      </h2>
                      {selectedDay && (
                        <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-none rounded-[var(--radius-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-primary)] tabular-nums">
                          {selectedDay.label}
                          {selectedDay.isToday ? ' · Bugün' : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-muted)] !m-0">
                      {isFocusMode
                        ? 'Son 7 gündeki odaklanma ve ortam sesi dengen'
                        : 'Son 7 gündeki not, görev, ödeme ve revizyon hareketlerin'}
                    </p>
                  </div>

                  {/* Mod geçişi: Çalışma Alanı ↔ Odak & Ses */}
                  <div
                    role="tablist"
                    aria-label="Grafik veri kaynağı"
                    className="inline-flex shrink-0 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={!isFocusMode}
                      onClick={() => {
                        setChartModeOverride('workspace');
                        setSelectedDayIndex(null);
                      }}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-[2px] transition-colors cursor-pointer min-h-[26px] ${
                        !isFocusMode
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Hareketler
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isFocusMode}
                      onClick={() => {
                        setChartModeOverride('focus');
                        setSelectedDayIndex(null);
                      }}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-[2px] transition-colors cursor-pointer min-h-[26px] ${
                        isFocusMode
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Odak &amp; Ses
                    </button>
                  </div>
                </div>

                <div
                  className="grid grid-cols-3 gap-2 tabular-nums"
                  aria-live="polite"
                >
                  <div className="rounded-[var(--radius-xs)] bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 flex flex-col justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-[10px] leading-none text-[var(--text-muted)]">
                      <span
                        className="w-2 h-2 rounded-[1px] inline-block shrink-0"
                        style={{ backgroundColor: 'var(--accent-primary)' }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{isFocusMode ? 'Odak' : 'İçerik'}</span>
                    </span>
                    <strong className="text-xs font-semibold text-[var(--text-primary)] leading-none">
                      {readoutPrimary}
                    </strong>
                  </div>
                  <div className="rounded-[var(--radius-xs)] bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 flex flex-col justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-[10px] leading-none text-[var(--text-muted)]">
                      <span
                        className="w-2 h-2 rounded-[1px] inline-block shrink-0"
                        style={{
                          backgroundColor: isFocusMode ? 'var(--accent-primary)' : 'var(--accent-warm)',
                          opacity: isFocusMode ? 0.45 : 0.9,
                        }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{isFocusMode ? 'Ses' : 'Görev / Ödeme'}</span>
                    </span>
                    <strong className="text-xs font-semibold text-[var(--text-primary)] leading-none">
                      {readoutSecondary}
                    </strong>
                  </div>
                  <div className="rounded-[var(--radius-xs)] bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 flex flex-col justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-[10px] leading-none text-[var(--text-muted)]">
                      <span
                        className="w-2 h-2 rounded-[1px] inline-block shrink-0"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          border: '1px solid var(--accent-primary)',
                        }}
                        aria-hidden="true"
                      />
                      <span className="truncate">Toplam</span>
                    </span>
                    <strong className="text-xs font-semibold text-[var(--text-primary)] leading-none">
                      {readoutTotal}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="flex-1 flex flex-col justify-center">
                <div className="flex items-stretch gap-1.5 sm:gap-2">
                  <div
                    className="relative w-6 sm:w-7 shrink-0 text-[10px] leading-none tabular-nums text-[var(--text-muted)] select-none"
                    style={{ height: `${CHART_HEIGHT}px` }}
                    aria-hidden="true"
                  >
                    <span className="absolute right-0 -translate-y-1/2" style={{ top: `${y100}px` }}>
                      {chartMax}
                    </span>
                    <span className="absolute right-0 -translate-y-1/2" style={{ top: `${y50}px` }}>
                      {Math.round(chartMax / 2)}
                    </span>
                    <span className="absolute right-0 -translate-y-1/2" style={{ top: `${y0}px` }}>
                      0
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div ref={chartContainerRef} className="w-full" style={{ height: `${CHART_HEIGHT}px` }}>
                      <svg
                        width={plotWidth}
                        height={CHART_HEIGHT}
                        viewBox={`0 0 ${plotWidth} ${CHART_HEIGHT}`}
                        className="w-full h-full block"
                        role="img"
                        aria-label={
                          isFocusMode
                            ? `Son 7 günde toplam ${formatDuration(weeklyStudyMin)} odaklanma ve ${formatDuration(weeklyAudioMin)} ortam sesi`
                            : `Son 7 günde toplam ${weeklyEventsTotal} çalışma alanı hareketi`
                        }
                      >
                        {/* Kesikli yatay referans çizgileri */}
                        <line
                          x1={0}
                          y1={y100}
                          x2={plotWidth}
                          y2={y100}
                          style={{ stroke: 'var(--border-subtle)', opacity: hasModeData ? 0.9 : 0.45 }}
                          strokeWidth={1}
                          strokeDasharray="2 4"
                        />
                        <line
                          x1={0}
                          y1={y50}
                          x2={plotWidth}
                          y2={y50}
                          style={{ stroke: 'var(--border-subtle)', opacity: hasModeData ? 0.9 : 0.45 }}
                          strokeWidth={1}
                          strokeDasharray="2 4"
                        />
                        <line
                          x1={0}
                          y1={y0}
                          x2={plotWidth}
                          y2={y0}
                          style={{ stroke: hasModeData ? 'var(--border-strong)' : 'var(--border-subtle)' }}
                          strokeWidth={1}
                        />

                        {/* 7 günlük sütun yuvaları (boş durumda yumuşak, düşük kontrast) */}
                        {chartPoints.map(p => {
                          const isSelected = selectedDayIndex === p.idx;
                          const isToday = p.day.isToday;
                          return (
                            <rect
                              key={`track-${p.day.dateKey}`}
                              x={p.trackX}
                              y={y100}
                              width={trackWidth}
                              height={CHART_INNER_HEIGHT}
                              rx={2}
                              style={{
                                fill: isSelected
                                  ? 'var(--accent-soft)'
                                  : isToday
                                    ? 'var(--bg-hover)'
                                    : hasModeData
                                      ? 'var(--bg-sidebar)'
                                      : 'transparent',
                                stroke: isSelected
                                  ? 'var(--accent-primary)'
                                  : isToday
                                    ? 'var(--border-subtle)'
                                    : 'transparent',
                                opacity: hasModeData || isSelected || isToday ? 1 : 0.5,
                              }}
                              strokeWidth={1}
                            />
                          );
                        })}

                        {/* Yığılmış çubuklar */}
                        {chartPoints.map(p => {
                          if (p.totalVal <= 0) return null;
                          const isSelected = selectedDayIndex === p.idx;
                          return (
                            <g key={p.day.dateKey}>
                              {p.primaryH > 0 && (
                                <rect
                                  x={p.barX}
                                  y={p.primaryY}
                                  width={barWidth}
                                  height={p.primaryH}
                                  rx={1}
                                  style={{
                                    fill: 'var(--accent-primary)',
                                    opacity: isSelected ? 1 : 0.86,
                                  }}
                                />
                              )}
                              {p.secondaryH > 0 && (
                                <rect
                                  x={p.barX}
                                  y={p.secondaryY}
                                  width={barWidth}
                                  height={p.secondaryH}
                                  rx={1}
                                  style={{
                                    fill: isFocusMode ? 'var(--accent-primary)' : 'var(--accent-warm)',
                                    opacity: isFocusMode ? (isSelected ? 0.56 : 0.42) : (isSelected ? 1 : 0.88),
                                  }}
                                />
                              )}
                              {p.primaryH > 0 && p.secondaryH > 0 && (
                                <line
                                  x1={p.barX}
                                  y1={p.primaryY}
                                  x2={p.barX + barWidth}
                                  y2={p.primaryY}
                                  style={{ stroke: 'var(--bg-card)' }}
                                  strokeWidth={1}
                                />
                              )}
                              {p.totalH > 0 && (
                                <rect
                                  x={p.barX}
                                  y={p.totalY}
                                  width={barWidth}
                                  height={Math.min(2, p.totalH)}
                                  style={{ fill: 'var(--text-primary)' }}
                                />
                              )}
                            </g>
                          );
                        })}

                        {/* Trend çizgisi ve düğümler */}
                        {hasModeData && (
                          <>
                            <polyline
                              points={trendPolylinePoints}
                              fill="none"
                              style={{ stroke: 'var(--accent-primary)', opacity: 0.5 }}
                              strokeWidth={1.25}
                              strokeLinejoin="miter"
                              strokeLinecap="square"
                            />
                            {chartPoints.map(p => {
                              const isActive = p.totalVal > 0;
                              const isSelected = selectedDayIndex === p.idx;
                              return (
                                <g key={`node-${p.day.dateKey}`}>
                                  {isSelected && (
                                    <rect
                                      x={p.cx - 4.5}
                                      y={p.totalY - 4.5}
                                      width={9}
                                      height={9}
                                      fill="none"
                                      style={{ stroke: 'var(--accent-primary)' }}
                                      strokeWidth={1}
                                    />
                                  )}
                                  <rect
                                    x={p.cx - 2}
                                    y={p.totalY - 2}
                                    width={4}
                                    height={4}
                                    style={{
                                      fill: isActive ? 'var(--accent-primary)' : 'var(--border-strong)',
                                      stroke: 'var(--bg-card)',
                                    }}
                                    strokeWidth={0.75}
                                  />
                                </g>
                              );
                            })}
                          </>
                        )}

                        {/* Aktif çubukların üstündeki değerler */}
                        {chartPoints.map(p => {
                          if (p.totalVal <= 0) return null;
                          const isSelected = selectedDayIndex === p.idx;
                          const label = isFocusMode
                            ? showUnit
                              ? `${p.totalVal} dk`
                              : `${p.totalVal}`
                            : `${p.totalVal}`;
                          return (
                            <text
                              key={`val-${p.day.dateKey}`}
                              x={p.cx}
                              y={Math.max(12, p.totalY - 7)}
                              textAnchor="middle"
                              fontSize={10}
                              style={{
                                fill: isSelected ? 'var(--text-primary)' : 'var(--text-muted)',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {label}
                            </text>
                          );
                        })}

                        {/* Etkileşimli seçim sütunları */}
                        {chartPoints.map(p => {
                          const title = isFocusMode
                            ? `${p.day.label}: ${p.day.studyMin} dk odak, ${p.day.focusAudioMin} dk ortam sesi`
                            : `${p.day.label}: ${p.primaryVal} içerik/revizyon, ${p.secondaryVal} görev/ödeme (toplam ${p.totalVal})`;
                          return (
                            <rect
                              key={`hit-${p.day.dateKey}`}
                              x={p.slotX}
                              y={0}
                              width={slotWidth}
                              height={CHART_HEIGHT}
                              fill="transparent"
                              className="cursor-pointer"
                              onPointerEnter={e => {
                                if (e.pointerType === 'mouse') setSelectedDayIndex(p.idx);
                              }}
                              onPointerLeave={e => {
                                if (e.pointerType === 'mouse') setSelectedDayIndex(null);
                              }}
                              onClick={() => setSelectedDayIndex(prev => (prev === p.idx ? null : p.idx))}
                            >
                              <title>{title}</title>
                            </rect>
                          );
                        })}
                      </svg>
                    </div>

                    <div className="grid grid-cols-7 mt-2" role="group" aria-label="Gün seçimi">
                      {last7DaysCombined.map((day, idx) => {
                        const isSelected = selectedDayIndex === idx;
                        return (
                          <button
                            key={day.dateKey}
                            type="button"
                            aria-pressed={isSelected}
                            aria-label={
                              isFocusMode
                                ? `${day.label}: ${day.studyMin} dk odak, ${day.focusAudioMin} dk ortam sesi`
                                : `${day.label}: ${day.totalEvents} hareket`
                            }
                            onPointerEnter={e => {
                              if (e.pointerType === 'mouse') setSelectedDayIndex(idx);
                            }}
                            onPointerLeave={e => {
                              if (e.pointerType === 'mouse') setSelectedDayIndex(null);
                            }}
                            onFocus={() => setSelectedDayIndex(idx)}
                            onBlur={() => setSelectedDayIndex(null)}
                            onClick={() => setSelectedDayIndex(prev => (prev === idx ? null : idx))}
                            className="flex items-center justify-center px-0.5 py-1 text-[10px] sm:text-[11px] tracking-wide cursor-pointer transition-colors bg-transparent border-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--accent-primary)] min-h-[28px] [@media(pointer:coarse)]:min-h-[36px]"
                          >
                            <span
                              className={`inline-flex items-center justify-center px-1.5 py-0.5 leading-none rounded-[var(--radius-xs)] border transition-colors truncate max-w-full ${
                                day.isToday
                                  ? isSelected
                                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                                    : 'bg-[var(--bg-hover)] border-[var(--border-strong)] text-[var(--text-primary)] font-medium'
                                  : isSelected
                                    ? 'bg-[var(--bg-sidebar)] border-[var(--border-strong)] text-[var(--text-primary)]'
                                    : 'bg-transparent border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {day.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {!hasModeData && (
                <p className="text-center text-xs text-[var(--text-muted)] !m-0 pt-2.5 border-t border-[var(--border-subtle)]">
                  {isFocusMode
                    ? 'Son 7 günde kayıtlı odak veya ortam sesi oturumu yok. Kısa bir PDF Pomodoro ile başlayabilirsin.'
                    : 'Son 7 günde çalışma alanı hareketi yok. Bir not oluşturduğunda veya görev güncellediğinde burada görünür.'}
                </p>
              )}
            </section>

            {/* Alt Satır: Görev Özeti + Ödeme Özeti */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => onNavigate('kanban')}
                className="group rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--accent-border)] p-4 sm:p-5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3.5"
                aria-label="Görev özeti"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--text-primary)] tracking-tight">
                    <CheckSquare size={14} className="text-[var(--accent-primary)] shrink-0" />
                    <span>Görevler</span>
                  </span>
                  <ArrowUpRight
                    size={14}
                    className="text-[var(--text-muted)] opacity-45 group-hover:opacity-100 group-hover:text-[var(--accent-primary)] transition-[opacity,color]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 tabular-nums">
                  <div className="rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-2.5 py-2">
                    <div className="text-[10px] text-[var(--text-muted)] truncate">Açık</div>
                    <div className="text-base font-bold text-[var(--text-primary)] leading-tight mt-0.5">
                      {taskSummary.todo}
                    </div>
                  </div>
                  <div className="rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-2.5 py-2">
                    <div className="text-[10px] text-[var(--text-muted)] truncate">Süren</div>
                    <div className="text-base font-bold text-[var(--accent-primary)] leading-tight mt-0.5">
                      {taskSummary.inprogress}
                    </div>
                  </div>
                  <div className="rounded-[var(--radius-xs)] border border-[var(--good-border)] bg-[var(--good-soft)] px-2.5 py-2">
                    <div className="text-[10px] text-[var(--good)] truncate">Biten</div>
                    <div className="text-base font-bold text-[var(--good)] leading-tight mt-0.5">
                      {taskSummary.completed}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5 w-full">
                  <div className="h-1.5 w-full rounded-[var(--radius-xs)] bg-[var(--bg-sidebar)] overflow-hidden">
                    <div
                      className="h-full transition-[width] duration-300"
                      style={{
                        width: `${taskSummary.completionPct}%`,
                        backgroundColor: 'var(--good)',
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span>
                      {taskSummary.total > 0
                        ? `${taskSummary.completed} / ${taskSummary.total} tamamlandı`
                        : 'Henüz görev yok'}
                    </span>
                    <span className="font-medium text-[var(--text-secondary)]">
                      %{taskSummary.completionPct}
                    </span>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('payments')}
                className="group rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--accent-border)] p-4 sm:p-5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3.5"
                aria-label="Ödeme özeti"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--text-primary)] tracking-tight">
                    <CreditCard size={14} className="text-[var(--accent-primary)] shrink-0" />
                    <span>Ödemeler</span>
                  </span>
                  <ArrowUpRight
                    size={14}
                    className="text-[var(--text-muted)] opacity-45 group-hover:opacity-100 group-hover:text-[var(--accent-primary)] transition-[opacity,color]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 tabular-nums">
                  <div className="rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-2.5 py-2">
                    <div className="text-[10px] text-[var(--text-muted)] truncate">Aktif plan</div>
                    <div className="text-base font-bold text-[var(--text-primary)] leading-tight mt-0.5">
                      {paymentSummary.activeCount}
                    </div>
                  </div>
                  <div
                    className={`rounded-[var(--radius-xs)] border px-2.5 py-2 ${
                      paymentSummary.overdueCount > 0
                        ? 'border-[var(--bad-border)] bg-[var(--bad-soft)]'
                        : paymentSummary.alertCount > 0
                          ? 'border-[var(--warn-border)] bg-[var(--warn-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60'
                    }`}
                  >
                    <div
                      className={`text-[10px] truncate ${
                        paymentSummary.overdueCount > 0
                          ? 'text-[var(--bad-strong)]'
                          : paymentSummary.alertCount > 0
                            ? 'text-[var(--warn)]'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      Yaklaşan / geciken
                    </div>
                    <div
                      className={`text-base font-bold leading-tight mt-0.5 ${
                        paymentSummary.overdueCount > 0
                          ? 'text-[var(--bad-strong)]'
                          : paymentSummary.alertCount > 0
                            ? 'text-[var(--warn)]'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {paymentSummary.alertCount}
                    </div>
                  </div>
                </div>

                <div className="flex items-baseline justify-between gap-2 text-[11px] text-[var(--text-muted)] tabular-nums border-t border-[var(--border-subtle)] pt-2.5">
                  <span className="truncate">Bu ay ödenen</span>
                  {paymentSummary.paidCurrencyTotals.length === 0 ? (
                    <span className="font-medium text-[var(--text-secondary)]">Kayıt yok</span>
                  ) : (
                    <span className="flex flex-col items-end gap-0.5 text-right">
                      {paymentSummary.paidCurrencyTotals.slice(0, 2).map(([currency, minor]) => (
                        <strong key={currency} className="font-semibold text-[var(--text-primary)]">
                          {formatMinor(minor, currency)}
                        </strong>
                      ))}
                      {paymentSummary.paidCurrencyTotals.length > 2 && (
                        <span className="text-[10px] text-[var(--text-muted)]">
                          +{paymentSummary.paidCurrencyTotals.length - 2} para birimi
                        </span>
                      )}
                    </span>
                  )}
                </div>
              </button>
            </div>
          </div>

          {/* Sağ Sütun: Çalışma Alanların + Kaldığın Yerden Devam Et */}
          <div className="lg:col-span-5 flex flex-col gap-4 min-w-0">
            <section
              aria-label="Çalışma alanların"
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
                <h2 className="text-sm font-bold text-[var(--text-primary)] !m-0 tracking-tight">
                  Çalışma Alanların
                </h2>
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] px-2 py-0.5 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] tabular-nums">
                  <Type size={12} className="opacity-75" />
                  <span>
                    <strong className="font-semibold text-[var(--text-primary)]">
                      {contentStats.totalWords.toLocaleString('tr-TR')}
                    </strong>{' '}
                    kelime
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {libraryTiles.map(tile => {
                  const Icon = tile.Icon;
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={() => onNavigate(tile.target)}
                      className="group rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 hover:bg-[var(--bg-hover)] hover:border-[var(--accent-border)] p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3 min-h-[88px]"
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="w-7 h-7 rounded-[var(--radius-xs)] bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] transition-colors">
                          <Icon size={14} />
                        </span>
                        <ArrowUpRight
                          size={13}
                          className="text-[var(--text-muted)] opacity-45 group-hover:opacity-100 group-hover:text-[var(--accent-primary)] transition-[opacity,color]"
                        />
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors truncate">
                          {tile.label}
                        </span>
                        <span className="text-lg font-bold tabular-nums tracking-tight text-[var(--text-primary)] leading-none">
                          {tile.count}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section
              aria-label="Kaldığın yerden devam et"
              className="flex-1 flex flex-col rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden"
            >
              <div className="px-4 py-3 sm:px-5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)] !m-0 tracking-tight">
                  Kaldığın Yerden Devam Et
                </h2>
                <span className="text-[10.5px] font-mono text-[var(--text-muted)]">
                  Son {recentItems.length}
                </span>
              </div>

              <div className="flex-1 flex flex-col justify-center">
                {recentItems.length > 0 ? (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {recentItems.map(item => {
                      const meta = getItemKindMeta(item);
                      const ItemIcon = meta.Icon;
                      const displayTitle =
                        item.title?.trim() ||
                        (meta.label === 'Not'
                          ? 'Başlıksız not'
                          : meta.label === 'Tuval'
                            ? 'Başlıksız tuval'
                            : meta.label === 'Defter'
                              ? 'Başlıksız defter'
                              : 'İsimsiz PDF');
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (onSelectNote) {
                              onSelectNote(item.id);
                            } else {
                              onNavigate(meta.target);
                            }
                          }}
                          className="w-full px-4 py-3 sm:px-5 flex items-center gap-3 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer group"
                        >
                          <span className="w-7 h-7 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] shrink-0 transition-colors">
                            <ItemIcon size={13} />
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-[13px] font-medium text-[var(--text-primary)] truncate">
                              {displayTitle}
                            </span>
                            <span className="block text-[11px] text-[var(--text-muted)] tabular-nums">
                              {meta.label} · {formatRelativeDate(item.updatedAt)}
                            </span>
                          </span>
                          <ArrowUpRight
                            size={14}
                            className="text-[var(--text-muted)] opacity-40 group-hover:opacity-100 group-hover:text-[var(--accent-primary)] shrink-0 transition-[opacity,color]"
                          />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-4 py-6 sm:px-5 text-center text-xs text-[var(--text-muted)]">
                    Henüz açık çalışma yok. Yeni bir not veya PDF açtığında burada görünecek.
                  </div>
                )}
              </div>

              <div className="mt-auto px-4 py-3 sm:px-5 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('pdfs')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] hover:border-[var(--accent-border)] text-[var(--text-primary)] text-xs font-medium px-2.5 py-2 min-h-[36px] transition-colors cursor-pointer"
                >
                  <Timer size={13} className="text-[var(--accent-primary)] shrink-0" />
                  <span className="truncate">PDF Pomodoro</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('kanban')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] hover:border-[var(--accent-border)] text-[var(--text-primary)] text-xs font-medium px-2.5 py-2 min-h-[36px] transition-colors cursor-pointer"
                >
                  <CheckSquare size={13} className="text-[var(--accent-primary)] shrink-0" />
                  <span className="truncate">Görevlere Git</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ProfileView;
