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
  PenTool,
  Timer,
} from 'lucide-react';
import type { AppViewType, Note } from '../types/note';
import type { PaymentEntry, PaymentPlan } from '../types/payment';
import {
  computeLiveContentStats,
  getLast7DaysActivity,
  setRecordStudyTime,
  useStudyStats,
} from '../utils/studyStats';
import { extractTasks } from '../utils/tasks';
import { formatMinor, getHomeAlertPlans, getPlanUrgency, todayIso as getTodayIso } from '../utils/paymentCore';
import { SegmentedControl } from '../personal/ui/Primitives';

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

const DATE_HEADER_FMT = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
const SHORT_DATE_FMT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const SHORT_TIME_FMT = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const NUM_FMT = new Intl.NumberFormat('tr-TR');

const CHART_HEIGHT_DESKTOP = 220;
const CHART_HEIGHT_MOBILE = 160;
const CHART_TOP_PAD = 18;
const CHART_BOTTOM_PAD = 6;

function formatDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(totalMinutes));
  if (safe < 60) return `${safe} dk`;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hours} sa ${mins} dk` : `${hours} sa`;
}

function formatDueDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : SHORT_DATE_FMT.format(d);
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
  if (note.kind === 'notebook') return { label: 'Defter', target: 'notebooks', Icon: BookOpen };
  if (note.kind === 'pdf') return { label: 'PDF', target: 'pdfs', Icon: FileUp };
  if (note.mode === 'canvas') return { label: 'Tuval', target: 'canvas', Icon: PenTool };
  return { label: 'Not', target: 'notes', Icon: FileText };
}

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
  const [plotWidth, setPlotWidth] = useState(440);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobileViewport(mql.matches);
    sync();
    mql.addEventListener('change', sync);
    return () => mql.removeEventListener('change', sync);
  }, []);

  const chartHeight = isMobileViewport ? CHART_HEIGHT_MOBILE : CHART_HEIGHT_DESKTOP;
  const chartInnerHeight = chartHeight - CHART_TOP_PAD - CHART_BOTTOM_PAD;

  const resolvedTodayIso = todayIso || getTodayIso();
  const todayLabel = useMemo(() => DATE_HEADER_FMT.format(new Date()), []);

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

  const recentItems = useMemo(
    () =>
      notes
        .filter(n => !n.isTrashed && !n.isLocked && n.kind !== 'notebook-page')
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 3),
    [notes],
  );

  const last7DaysCombined = useMemo(() => {
    const dayKeySet = new Set(last7DaysFocus.map(d => d.dateKey));
    const bucketByDay = new Map<
      string,
      { contentEvents: number; taskEvents: number; paymentEvents: number }
    >();

    const ensureBucket = (key: string) => {
      let b = bucketByDay.get(key);
      if (!b) {
        b = { contentEvents: 0, taskEvents: 0, paymentEvents: 0 };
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
        for (const h of note.history) bumpContent(h.timestamp);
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
      const extraRevisions = Math.max(0, revisionEvents - contentEvents);
      const totalEvents = contentEvents + taskEvents + paymentEvents + extraRevisions;
      return {
        ...day,
        contentEvents,
        taskEvents,
        paymentEvents,
        extraRevisions,
        totalEvents,
      };
    });
  }, [last7DaysFocus, notes, tasks, paymentEntries, revisionTimestamps]);

  const weeklyStudyMin = useMemo(() => last7DaysCombined.reduce((sum, d) => sum + d.studyMin, 0), [last7DaysCombined]);
  const weeklyAudioMin = useMemo(() => last7DaysCombined.reduce((sum, d) => sum + d.focusAudioMin, 0), [last7DaysCombined]);
  const weeklyFocusTotalMin = weeklyStudyMin + weeklyAudioMin;
  const weeklyEventsTotal = useMemo(() => last7DaysCombined.reduce((sum, d) => sum + d.totalEvents, 0), [last7DaysCombined]);
  const weeklyContentEvents = useMemo(
    () => last7DaysCombined.reduce((sum, d) => sum + d.contentEvents + d.extraRevisions, 0),
    [last7DaysCombined],
  );
  const weeklyTaskPaymentEvents = useMemo(
    () => last7DaysCombined.reduce((sum, d) => sum + d.taskEvents + d.paymentEvents, 0),
    [last7DaysCombined],
  );

  const activeMode: ChartMode = chartModeOverride ?? (weeklyFocusTotalMin > 0 ? 'focus' : 'workspace');
  const isFocusMode = activeMode === 'focus';
  const hasModeData = isFocusMode ? weeklyFocusTotalMin > 0 : weeklyEventsTotal > 0;
  const selectedDay = selectedDayIndex !== null ? (last7DaysCombined[selectedDayIndex] ?? null) : null;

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

  const y0 = CHART_TOP_PAD + chartInnerHeight;
  const y50 = CHART_TOP_PAD + chartInnerHeight / 2;
  const y100 = CHART_TOP_PAD;
  const slotWidth = plotWidth / Math.max(1, last7DaysCombined.length);
  const trackGap = Math.max(6, Math.min(12, Math.round(slotWidth * 0.16)));
  const trackWidth = Math.max(14, slotWidth - trackGap);
  const barWidth = Math.max(10, Math.min(30, Math.min(trackWidth - 8, Math.round(trackWidth * 0.56))));

  const chartPoints = useMemo(
    () =>
      last7DaysCombined.map((day, idx) => {
        const slotX = idx * slotWidth;
        const trackX = slotX + trackGap / 2;
        const cx = slotX + slotWidth / 2;
        const barX = cx - barWidth / 2;

        const primaryVal = isFocusMode ? day.studyMin : day.contentEvents + day.extraRevisions;
        const secondaryVal = isFocusMode ? day.focusAudioMin : day.taskEvents + day.paymentEvents;
        const totalVal = isFocusMode ? day.totalMin : day.totalEvents;

        let primaryH = primaryVal > 0 ? Math.max(4, (primaryVal / chartMax) * chartInnerHeight) : 0;
        let secondaryH = secondaryVal > 0 ? Math.max(4, (secondaryVal / chartMax) * chartInnerHeight) : 0;
        const stackedH = primaryH + secondaryH;
        if (stackedH > chartInnerHeight) {
          const scale = chartInnerHeight / stackedH;
          primaryH *= scale;
          secondaryH *= scale;
        }

        const primaryY = y0 - primaryH;
        const secondaryY = primaryY - secondaryH;
        const totalY = totalVal > 0 ? secondaryY : y0;

        return { day, idx, trackX, cx, barX, primaryH, secondaryH, totalVal, primaryY, secondaryY, totalY };
      }),
    [last7DaysCombined, slotWidth, trackGap, barWidth, chartMax, chartInnerHeight, y0, isFocusMode],
  );

  const openTaskCount = useMemo(() => {
    let open = 0;
    for (const t of extractTasks(notes)) if (t.status !== 'completed') open += 1;
    for (const t of tasks) if (!t.deleted && t.status !== 'completed') open += 1;
    return open;
  }, [notes, tasks]);

  const upcomingPlans = useMemo(
    () => getHomeAlertPlans(paymentPlans, resolvedTodayIso).slice(0, 4),
    [paymentPlans, resolvedTodayIso],
  );

  const distribution = [
    { id: 'notes', label: 'Not', count: contentStats.notes, target: 'notes' as AppViewType, Icon: FileText, shade: 1 },
    { id: 'canvas', label: 'Tuval', count: contentStats.canvases, target: 'canvas' as AppViewType, Icon: PenTool, shade: 0.75 },
    { id: 'notebooks', label: 'Defter', count: contentStats.notebooks, target: 'notebooks' as AppViewType, Icon: BookOpen, shade: 0.5 },
    { id: 'pdfs', label: 'PDF', count: contentStats.pdfs, target: 'pdfs' as AppViewType, Icon: FileUp, shade: 0.3 },
  ];
  const distributionTotal = distribution.reduce((sum, d) => sum + d.count, 0);

  const focusMin = stats.totalStudyMin + stats.totalFocusAudioMin;
  const hasResponsibilities = openTaskCount > 0 || upcomingPlans.length > 0;

  const readoutPrimary = isFocusMode
    ? formatDuration(selectedDay ? selectedDay.studyMin : weeklyStudyMin)
    : NUM_FMT.format(selectedDay ? selectedDay.contentEvents + selectedDay.extraRevisions : weeklyContentEvents);
  const readoutSecondary = isFocusMode
    ? formatDuration(selectedDay ? selectedDay.focusAudioMin : weeklyAudioMin)
    : NUM_FMT.format(selectedDay ? selectedDay.taskEvents + selectedDay.paymentEvents : weeklyTaskPaymentEvents);
  const readoutTotal = isFocusMode
    ? formatDuration(selectedDay ? selectedDay.totalMin : weeklyFocusTotalMin)
    : NUM_FMT.format(selectedDay ? selectedDay.totalEvents : weeklyEventsTotal);

  return (
    <section
      className="h-full overflow-y-auto px-[14px] pt-4 pb-10 sm:px-[28px] sm:pt-7 sm:pb-12 text-[var(--text-primary)]"
      aria-label="Profil ve çalışma özeti"
    >
      <div className="w-full min-h-full flex flex-col">
        {/* Üst Başlık Şeridi */}
        <header className="pb-5 border-b border-[var(--border-subtle)] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-mono uppercase tracking-[0.08em] text-[var(--text-muted)]">{todayLabel}</div>
            <h1 className="text-[26px] sm:text-[28px] font-bold tracking-tight !m-0 leading-tight text-[var(--text-strong)]">
              Çalışma özeti
            </h1>
            <p className="text-sm text-[var(--text-secondary)] !m-0">Verilerin yalnızca bu cihazda tutulur.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 lg:justify-end">
            <button
              type="button"
              onClick={() => onNavigate('pdfs')}
              className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-transparent hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)] text-[var(--text-primary)] text-xs font-medium px-3 min-h-[34px] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2"
            >
              <Timer size={13} className="text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
              <span>PDF Pomodoro</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('kanban')}
              className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-transparent hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)] text-[var(--text-primary)] text-xs font-medium px-3 min-h-[34px] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2"
            >
              <CheckSquare size={13} className="text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
              <span>Görevlere Git</span>
            </button>

            <span className="hidden sm:inline-block h-5 w-px bg-[var(--border-subtle)] mx-0.5" aria-hidden="true" />

            <label className="inline-flex items-center gap-2.5 text-xs text-[var(--text-secondary)] min-h-[34px] cursor-pointer select-none">
              <span className="whitespace-nowrap">Çalışma süremi takip et</span>
              <button
                type="button"
                role="switch"
                aria-checked={stats.recordStudyTime}
                aria-label="Çalışma süremi takip et"
                className={`personal-switch${stats.recordStudyTime ? ' is-on' : ''}`}
                onClick={() => setRecordStudyTime(!stats.recordStudyTime)}
              >
                <span className="personal-switch-thumb" aria-hidden="true" />
              </button>
            </label>
          </div>
        </header>

        {/* KPI Özeti Bandı (Mobilde 2×2 kompakt kartlar, masaüstünde 4 sütun) */}
        <div className="py-4 sm:py-5 border-b border-[var(--border-subtle)] space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="p-3.5 sm:p-4 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-card)] flex flex-col justify-between gap-2 min-w-0">
              <div className="text-[11.5px] sm:text-xs leading-4 text-[var(--text-muted)] inline-flex items-center gap-1.5">
                <Flame size={13} className="text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                <span className="truncate">Seri</span>
              </div>
              <div className="text-[20px] sm:text-[26px] font-bold tabular-nums leading-none tracking-tight text-[var(--text-strong)]">
                {NUM_FMT.format(stats.streakDays)}{' '}
                <span className="text-[12px] sm:text-sm font-medium text-[var(--text-secondary)]">gün</span>
              </div>
            </div>
            <div className="p-3.5 sm:p-4 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-card)] flex flex-col justify-between gap-2 min-w-0">
              <div className="text-[11.5px] sm:text-xs leading-4 text-[var(--text-muted)] inline-flex items-center gap-1.5">
                <Timer size={13} className="text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                <span className="truncate">Odak süresi</span>
              </div>
              <div className="text-[20px] sm:text-[26px] font-bold tabular-nums leading-none tracking-tight text-[var(--text-strong)]">
                {formatDuration(focusMin)}
              </div>
            </div>
            <div className="p-3.5 sm:p-4 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-card)] flex flex-col justify-between gap-2 min-w-0">
              <div className="text-[11.5px] sm:text-xs leading-4 text-[var(--text-muted)] inline-flex items-center truncate">
                Pomodoro
              </div>
              <div className="text-[20px] sm:text-[26px] font-bold tabular-nums leading-none tracking-tight text-[var(--text-strong)]">
                {NUM_FMT.format(stats.pomodoroSessions)}
              </div>
            </div>
            <div className="p-3.5 sm:p-4 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-card)] flex flex-col justify-between gap-2 min-w-0">
              <div className="text-[11.5px] sm:text-xs leading-4 text-[var(--text-muted)] inline-flex items-center gap-1.5">
                <CheckSquare size={13} className="text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                <span className="truncate">Açık görev</span>
              </div>
              <div className="text-[20px] sm:text-[26px] font-bold tabular-nums leading-none tracking-tight text-[var(--text-strong)]">
                {NUM_FMT.format(openTaskCount)}
              </div>
            </div>
          </div>

          {focusMin === 0 && stats.streakDays === 0 && (
            <div
              className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)]"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <div className="flex items-center gap-2.5 min-w-0 text-xs text-[var(--text-secondary)]">
                <Timer size={14} className="text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                <span className="leading-snug">
                  Henüz odak kaydı yok. İlk oturumdan sonra seri ve süreler burada görünür.
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('pdfs')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-primary)] hover:underline shrink-0 cursor-pointer"
              >
                <span>Odak başlat</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Ana 2 Sütunlu Alan */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.85fr)] lg:items-start">
          {/* Sol Sütun — Genişleyen Grafik Alanı */}
          <section
            className="py-6 lg:pr-8 flex flex-col gap-5 min-w-0"
            aria-label="Son 7 günlük aktivite ve odak grafiği"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 min-w-0">
                <Activity size={15} className="text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                <h2 className="text-[15px] font-semibold !m-0 tracking-tight text-[var(--text-strong)]">Son 7 gün</h2>
                {selectedDay && (
                  <button
                    type="button"
                    onClick={() => setSelectedDayIndex(null)}
                    className="text-xs text-[var(--accent-primary)] hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2 rounded-[2px]"
                  >
                    {selectedDay.label} · Tümünü göster
                  </button>
                )}
              </div>

              <SegmentedControl<ChartMode>
                size="sm"
                ariaLabel="Grafik görünümü"
                value={activeMode}
                onChange={mode => setChartModeOverride(mode)}
                options={[
                  { value: 'workspace', label: 'Hareket' },
                  { value: 'focus', label: 'Odak' },
                ]}
              />
            </div>

            {/* Satır içi kutusuz metrik özeti */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 tabular-nums">
              <div className="inline-flex items-baseline gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <span
                    className="w-2 h-2 rounded-full inline-block shrink-0"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                    aria-hidden="true"
                  />
                  <span>{isFocusMode ? 'Odak' : 'İçerik'}</span>
                </span>
                <strong className="text-sm font-semibold text-[var(--text-strong)] leading-none">{readoutPrimary}</strong>
              </div>

              <div className="inline-flex items-baseline gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <span
                    className="w-2 h-2 rounded-full inline-block shrink-0"
                    style={{
                      backgroundColor: isFocusMode ? 'var(--accent-primary)' : 'var(--accent-warm)',
                      opacity: isFocusMode ? 0.45 : 0.9,
                    }}
                    aria-hidden="true"
                  />
                  <span>{isFocusMode ? 'Ses' : 'Görev / Ödeme'}</span>
                </span>
                <strong className="text-sm font-semibold text-[var(--text-strong)] leading-none">{readoutSecondary}</strong>
              </div>

              <div className="inline-flex items-baseline gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <span
                    className="w-2 h-2 rounded-full inline-block shrink-0"
                    style={{ backgroundColor: 'var(--accent-soft)', border: '1px solid var(--accent-primary)' }}
                    aria-hidden="true"
                  />
                  <span>Toplam</span>
                </span>
                <strong className="text-sm font-semibold text-[var(--text-strong)] leading-none">{readoutTotal}</strong>
              </div>
            </div>

            {/* Grafik alanı */}
            <div className="flex items-stretch gap-2.5 pt-1">
              <div
                className="relative w-7 shrink-0 text-xs leading-none tabular-nums text-[var(--text-muted)] select-none"
                style={{ height: `${chartHeight}px` }}
                aria-hidden="true"
              >
                <span className="absolute right-0 -translate-y-1/2" style={{ top: `${y100}px` }}>{chartMax}</span>
                <span className="absolute right-0 -translate-y-1/2" style={{ top: `${y50}px` }}>{Math.round(chartMax / 2)}</span>
                <span className="absolute right-0 -translate-y-1/2" style={{ top: `${y0}px` }}>0</span>
              </div>

              <div className="flex-1 min-w-0">
                <div ref={chartContainerRef} className="w-full" style={{ height: `${chartHeight}px` }}>
                  <svg
                    width={plotWidth}
                    height={chartHeight}
                    viewBox={`0 0 ${plotWidth} ${chartHeight}`}
                    className="w-full h-full block"
                    role="img"
                    aria-label={
                      isFocusMode
                        ? `Son 7 günde toplam ${formatDuration(weeklyStudyMin)} odaklanma ve ${formatDuration(weeklyAudioMin)} ortam sesi`
                        : `Son 7 günde toplam ${weeklyEventsTotal} çalışma alanı hareketi`
                    }
                  >
                    <line x1={0} y1={y100} x2={plotWidth} y2={y100} style={{ stroke: 'var(--border-subtle)', opacity: hasModeData ? 0.9 : 0.45 }} strokeWidth={1} strokeDasharray="2 4" />
                    <line x1={0} y1={y50} x2={plotWidth} y2={y50} style={{ stroke: 'var(--border-subtle)', opacity: hasModeData ? 0.75 : 0.35 }} strokeWidth={1} strokeDasharray="2 4" />
                    <line x1={0} y1={y0} x2={plotWidth} y2={y0} style={{ stroke: 'var(--border-strong)', opacity: 0.75 }} strokeWidth={1} />

                    {chartPoints.map(p => {
                      const isSelected = selectedDayIndex === p.idx;
                      const valueLabel = isFocusMode
                        ? p.day.totalMin > 0 ? formatDuration(p.day.totalMin) : 'Kayıt yok'
                        : p.day.totalEvents > 0 ? `${p.day.totalEvents} hareket` : 'Kayıt yok';
                      return (
                        <g
                          key={p.day.dateKey}
                          onClick={() => setSelectedDayIndex(prev => (prev === p.idx ? null : p.idx))}
                          className="cursor-pointer"
                        >
                          <title>{`${p.day.label}: ${valueLabel}`}</title>
                          <rect
                            x={p.trackX}
                            y={CHART_TOP_PAD}
                            width={trackWidth}
                            height={chartInnerHeight}
                            rx={3}
                            style={{ fill: isSelected ? 'var(--accent-soft)' : 'transparent' }}
                          />
                          {p.primaryH > 0 && (
                            <rect
                              x={p.barX}
                              y={p.primaryY}
                              width={barWidth}
                              height={p.primaryH}
                              rx={2}
                              style={{ fill: 'var(--accent-primary)' }}
                            />
                          )}
                          {p.secondaryH > 0 && (
                            <rect
                              x={p.barX}
                              y={p.secondaryY}
                              width={barWidth}
                              height={p.secondaryH}
                              rx={2}
                              style={{
                                fill: isFocusMode ? 'var(--accent-primary)' : 'var(--accent-warm)',
                                opacity: isFocusMode ? 0.45 : 0.9,
                              }}
                            />
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div className="grid grid-cols-7 mt-2 pb-1 text-center">
                  {last7DaysCombined.map((day, idx) => {
                    const isSelected = selectedDayIndex === idx;
                    return (
                      <button
                        key={day.dateKey}
                        type="button"
                        onClick={() => setSelectedDayIndex(prev => (prev === idx ? null : idx))}
                        className={`text-xs py-1 rounded-[var(--radius-xs)] tabular-nums cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-1 ${
                          isSelected
                            ? 'text-[var(--accent-primary)] bg-[var(--accent-soft)] font-semibold'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Çalışma dağılımı — grafiğin altında ince ayraçla */}
            {distributionTotal > 0 && (
              <div className="pt-5 mt-1 border-t border-[var(--border-subtle)] space-y-3" aria-label="Çalışma dağılımı">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] !m-0">
                    Çalışma dağılımı
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                    {NUM_FMT.format(distributionTotal)} öğe
                  </span>
                </div>
                <div
                  className="flex h-1.5 overflow-hidden rounded-[2px] bg-[var(--bg-hover)]"
                  role="img"
                  aria-label={`Toplam ${distributionTotal} çalışma`}
                >
                  {distribution.filter(d => d.count > 0).map(d => (
                    <span
                      key={d.id}
                      style={{
                        width: `${(d.count / distributionTotal) * 100}%`,
                        background: 'var(--accent-primary)',
                        opacity: d.shade,
                      }}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                  {distribution.filter(d => d.count > 0).map(d => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onNavigate(d.target)}
                      className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-strong)] min-h-[28px] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-2 rounded-[2px]"
                    >
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-[1px] inline-block shrink-0"
                        style={{ background: 'var(--accent-primary)', opacity: d.shade }}
                      />
                      <span>{d.label}</span>
                      <strong className="tabular-nums text-[var(--text-strong)] font-semibold">{NUM_FMT.format(d.count)}</strong>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Sağ Sütun — Kaldığın yerden devam et */}
          <aside
            className="py-6 border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] lg:pl-8 flex flex-col gap-6 min-w-0"
            aria-label="Kaldığın yerden devam et"
          >
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[var(--text-strong)] !m-0 tracking-tight">
                  Kaldığın yerden devam et
                </h2>
                <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">Son {recentItems.length}</span>
              </div>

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
                          if (onSelectNote) onSelectNote(item.id);
                          else onNavigate(meta.target);
                        }}
                        className="w-[calc(100%+16px)] -mx-2 px-2 py-3 flex items-center gap-3 text-left rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-[-2px]"
                      >
                        <span className="w-7 h-7 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] shrink-0 transition-colors">
                          <ItemIcon size={13} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-medium text-[var(--text-strong)] truncate">{displayTitle}</span>
                          <span className="block text-xs text-[var(--text-muted)] tabular-nums">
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
                <div className="py-4 space-y-3">
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed !m-0">
                    Henüz açık çalışma yok. Yeni bir not veya PDF açtığında burada görünecek.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <button
                      type="button"
                      onClick={() => onNavigate('notes')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      <span>Notları aç</span>
                      <ArrowUpRight size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('pdfs')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      <span>PDF yükle</span>
                      <ArrowUpRight size={12} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {hasResponsibilities && (
              <div className="pt-5 border-t border-[var(--border-subtle)] space-y-3" aria-label="Yaklaşan sorumluluklar">
                <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] !m-0">
                  Yaklaşan sorumluluklar
                </h2>
                <ul className="!m-0 !p-0 list-none divide-y divide-[var(--border-subtle)]">
                  {openTaskCount > 0 && (
                    <li>
                      <button
                        type="button"
                        onClick={() => onNavigate('kanban')}
                        className="w-[calc(100%+16px)] -mx-2 px-2 py-2.5 flex items-center justify-between gap-3 rounded-[var(--radius-sm)] text-left text-sm cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-[-2px]"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <CheckSquare size={14} className="text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                          <span>Açık görevler</span>
                        </span>
                        <span className="tabular-nums text-xs font-medium text-[var(--text-secondary)]">
                          {NUM_FMT.format(openTaskCount)}
                        </span>
                      </button>
                    </li>
                  )}
                  {upcomingPlans.map(plan => {
                    const overdue = getPlanUrgency(plan, resolvedTodayIso) === 'overdue';
                    return (
                      <li key={plan.id}>
                        <button
                          type="button"
                          onClick={() => onNavigate('payments')}
                          className="w-[calc(100%+16px)] -mx-2 px-2 py-2.5 flex items-center justify-between gap-3 rounded-[var(--radius-sm)] text-left text-sm cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--accent-primary)] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--focus)] focus-visible:outline-offset-[-2px]"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <CreditCard size={14} className="text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                            <span className="truncate">{plan.name}</span>
                          </span>
                          <span className={`tabular-nums text-xs shrink-0 ${overdue ? 'text-[var(--accent-warm)] font-medium' : 'text-[var(--text-secondary)]'}`}>
                            {formatDueDate(plan.nextDueDate)}{overdue ? ' · gecikmiş' : ''} · {formatMinor(plan.amountMinor, plan.currency)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
};

export default ProfileView;
