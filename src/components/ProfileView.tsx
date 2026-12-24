import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckSquare,
  FileText,
  FileUp,
  Flame,
  Headphones,
  PenTool,
  Timer,
  Type,
} from 'lucide-react';
import type { AppViewType, Note } from '../types/note';
import {
  computeLiveContentStats,
  getLast7DaysActivity,
  setRecordStudyTime,
  useStudyStats,
} from '../utils/studyStats';

export interface ProfileViewProps {
  notes: Note[];
  onNavigate: (view: AppViewType) => void;
  onSelectNote?: (noteId: string) => void;
}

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

const CHART_HEIGHT = 212;
const CHART_TOP_PAD = 20;
const CHART_BOTTOM_PAD = 6;
const CHART_INNER_HEIGHT = CHART_HEIGHT - CHART_TOP_PAD - CHART_BOTTOM_PAD;

export const ProfileView: React.FC<ProfileViewProps> = ({ notes, onNavigate, onSelectNote }) => {
  const stats = useStudyStats();
  const contentStats = useMemo(() => computeLiveContentStats(notes), [notes]);
  const last7Days = useMemo(() => getLast7DaysActivity(stats), [stats]);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [plotWidth, setPlotWidth] = useState(540);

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

  const chartMax = useMemo(() => {
    const rawMax = Math.max(30, ...last7Days.map(d => d.totalMin));
    return Math.ceil(rawMax / 10) * 10;
  }, [last7Days]);

  const weeklyStudyMin = useMemo(
    () => last7Days.reduce((sum, d) => sum + d.studyMin, 0),
    [last7Days],
  );
  const weeklyAudioMin = useMemo(
    () => last7Days.reduce((sum, d) => sum + d.focusAudioMin, 0),
    [last7Days],
  );
  const weeklyTotalMin = weeklyStudyMin + weeklyAudioMin;
  const hasWeeklyActivity = weeklyTotalMin > 0;
  const selectedDay =
    selectedDayIndex !== null ? (last7Days[selectedDayIndex] ?? null) : null;

  const y0 = CHART_TOP_PAD + CHART_INNER_HEIGHT;
  const y50 = CHART_TOP_PAD + CHART_INNER_HEIGHT / 2;
  const y100 = CHART_TOP_PAD;
  const slotWidth = plotWidth / Math.max(1, last7Days.length);
  const trackGap = Math.max(4, Math.min(10, Math.round(slotWidth * 0.14)));
  const trackWidth = Math.max(14, slotWidth - trackGap);
  const barWidth = Math.max(8, Math.min(34, Math.min(trackWidth - 6, Math.round(trackWidth * 0.58))));
  const showMinUnit = slotWidth >= 56;

  const chartPoints = useMemo(() => {
    return last7Days.map((day, idx) => {
      const slotX = idx * slotWidth;
      const trackX = slotX + trackGap / 2;
      const cx = slotX + slotWidth / 2;
      const barX = cx - barWidth / 2;

      let studyH = day.studyMin > 0 ? Math.max(3, (day.studyMin / chartMax) * CHART_INNER_HEIGHT) : 0;
      let audioH =
        day.focusAudioMin > 0 ? Math.max(3, (day.focusAudioMin / chartMax) * CHART_INNER_HEIGHT) : 0;
      const stackedH = studyH + audioH;
      if (stackedH > CHART_INNER_HEIGHT) {
        const scale = CHART_INNER_HEIGHT / stackedH;
        studyH *= scale;
        audioH *= scale;
      }

      const studyY = y0 - studyH;
      const audioY = studyY - audioH;
      const totalH = studyH + audioH;
      const totalY = day.totalMin > 0 ? audioY : y0;

      return { day, idx, slotX, trackX, cx, barX, studyH, audioH, totalH, studyY, audioY, totalY };
    });
  }, [last7Days, slotWidth, trackGap, barWidth, chartMax, y0]);

  const trendPolylinePoints = useMemo(
    () => chartPoints.map(p => `${p.cx.toFixed(1)},${p.totalY.toFixed(1)}`).join(' '),
    [chartPoints],
  );

  const readoutStudyMin = selectedDay ? selectedDay.studyMin : weeklyStudyMin;
  const readoutAudioMin = selectedDay ? selectedDay.focusAudioMin : weeklyAudioMin;
  const readoutTotalMin = selectedDay ? selectedDay.totalMin : weeklyTotalMin;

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

  return (
    <section
      className="h-full overflow-y-auto px-4 py-6 sm:px-7 sm:py-8 lg:px-10 text-[var(--text-primary)]"
      aria-label="Profil ve çalışma özeti"
    >
      <div className="max-w-5xl mx-auto space-y-5 pb-6">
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

        {/* 2. İki Sütunlu Bütünleşik Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Sol Sütun: Haftalık Ritim Grafiği */}
          <section
            className="lg:col-span-7 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-6 space-y-4"
            aria-label="Haftalık çalışma ritmi"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-[var(--border-subtle)]">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-[var(--text-primary)] !m-0 tracking-tight">
                    Haftalık Ritmin
                  </h2>
                  {selectedDay && (
                    <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-none rounded-[var(--radius-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-primary)] tabular-nums">
                      {selectedDay.label}
                      {selectedDay.isToday ? ' · Bugün' : ''}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--text-muted)] !m-0">
                  Son 7 gündeki odaklanma ve ortam sesi dengen
                </p>
              </div>

              <div
                className="grid grid-cols-3 sm:flex sm:items-stretch gap-2 tabular-nums shrink-0"
                aria-live="polite"
              >
                <div className="rounded-[var(--radius-xs)] bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 min-w-[74px] flex flex-col justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 text-[10px] leading-none text-[var(--text-muted)]">
                    <span
                      className="w-2 h-2 rounded-[1px] inline-block shrink-0"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                      aria-hidden="true"
                    />
                    <span className="truncate">Odak</span>
                  </span>
                  <strong className="text-xs font-semibold text-[var(--text-primary)] leading-none">
                    {formatDuration(readoutStudyMin)}
                  </strong>
                </div>
                <div className="rounded-[var(--radius-xs)] bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 min-w-[84px] flex flex-col justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 text-[10px] leading-none text-[var(--text-muted)]">
                    <span
                      className="w-2 h-2 rounded-[1px] inline-block shrink-0"
                      style={{ backgroundColor: 'var(--accent-primary)', opacity: 0.45 }}
                      aria-hidden="true"
                    />
                    <span className="truncate">Ses</span>
                  </span>
                  <strong className="text-xs font-semibold text-[var(--text-primary)] leading-none">
                    {formatDuration(readoutAudioMin)}
                  </strong>
                </div>
                <div className="rounded-[var(--radius-xs)] bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 min-w-[74px] flex flex-col justify-between gap-1">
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
                    {formatDuration(readoutTotalMin)}
                  </strong>
                </div>
              </div>
            </div>

            <div className="flex items-stretch gap-1.5 sm:gap-2 pt-1">
              <div
                className="relative w-7 sm:w-8 shrink-0 text-[10px] leading-none tabular-nums text-[var(--text-muted)] select-none"
                style={{ height: `${CHART_HEIGHT}px` }}
                aria-hidden="true"
              >
                <span className="absolute right-0 -translate-y-1/2" style={{ top: `${y100}px` }}>
                  {chartMax}
                </span>
                <span className="absolute right-0 -translate-y-1/2" style={{ top: `${y50}px` }}>
                  {chartMax / 2}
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
                    aria-label={`Son 7 günde toplam ${formatDuration(weeklyStudyMin)} odaklanma ve ${formatDuration(weeklyAudioMin)} ortam sesi, toplam ${formatDuration(weeklyTotalMin)}`}
                  >
                    {/* Kesikli yatay referans çizgileri */}
                    <line
                      x1={0}
                      y1={y100}
                      x2={plotWidth}
                      y2={y100}
                      style={{ stroke: 'var(--border-subtle)' }}
                      strokeWidth={1}
                      strokeDasharray="2 4"
                    />
                    <line
                      x1={0}
                      y1={y50}
                      x2={plotWidth}
                      y2={y50}
                      style={{ stroke: 'var(--border-subtle)' }}
                      strokeWidth={1}
                      strokeDasharray="2 4"
                    />
                    <line
                      x1={0}
                      y1={y0}
                      x2={plotWidth}
                      y2={y0}
                      style={{ stroke: 'var(--border-subtle)' }}
                      strokeWidth={1}
                      strokeDasharray="2 4"
                    />

                    {/* 7 günlük sütun yuvaları */}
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
                                : 'var(--bg-sidebar)',
                            stroke: isSelected
                              ? 'var(--accent-primary)'
                              : isToday
                                ? 'var(--border-strong)'
                                : 'var(--border-subtle)',
                          }}
                          strokeWidth={1}
                        />
                      );
                    })}

                    {/* Odak + ortam sesi yığılmış çubuklar */}
                    {chartPoints.map(p => {
                      if (p.day.totalMin <= 0) return null;
                      const isSelected = selectedDayIndex === p.idx;
                      return (
                        <g key={p.day.dateKey}>
                          {p.studyH > 0 && (
                            <rect
                              x={p.barX}
                              y={p.studyY}
                              width={barWidth}
                              height={p.studyH}
                              style={{
                                fill: 'var(--accent-primary)',
                                opacity: isSelected ? 1 : 0.88,
                              }}
                            />
                          )}
                          {p.audioH > 0 && (
                            <rect
                              x={p.barX}
                              y={p.audioY}
                              width={barWidth}
                              height={p.audioH}
                              style={{
                                fill: 'var(--accent-primary)',
                                opacity: isSelected ? 0.58 : 0.42,
                              }}
                            />
                          )}
                          {p.studyH > 0 && p.audioH > 0 && (
                            <line
                              x1={p.barX}
                              y1={p.studyY}
                              x2={p.barX + barWidth}
                              y2={p.studyY}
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
                    {hasWeeklyActivity && (
                      <>
                        <polyline
                          points={trendPolylinePoints}
                          fill="none"
                          style={{ stroke: 'var(--accent-primary)', opacity: 0.65 }}
                          strokeWidth={1.25}
                          strokeLinejoin="miter"
                          strokeLinecap="square"
                        />
                        {chartPoints.map(p => {
                          const isActive = p.day.totalMin > 0;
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

                    {/* Aktif çubukların üstündeki dakika değerleri */}
                    {chartPoints.map(p => {
                      if (p.day.totalMin <= 0) return null;
                      const isSelected = selectedDayIndex === p.idx;
                      return (
                        <text
                          key={`val-${p.day.dateKey}`}
                          x={p.cx}
                          y={Math.max(11, p.totalY - 7)}
                          textAnchor="middle"
                          fontSize={10}
                          style={{
                            fill: isSelected ? 'var(--text-primary)' : 'var(--text-muted)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {showMinUnit ? `${p.day.totalMin} dk` : p.day.totalMin}
                        </text>
                      );
                    })}

                    {/* Etkileşimli seçim sütunları */}
                    {chartPoints.map(p => (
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
                        <title>{`${p.day.label}: ${p.day.studyMin} dk odak, ${p.day.focusAudioMin} dk ortam sesi, toplam ${p.day.totalMin} dk`}</title>
                      </rect>
                    ))}
                  </svg>
                </div>

                <div className="grid grid-cols-7 mt-2" role="group" aria-label="Gün seçimi">
                  {last7Days.map((day, idx) => {
                    const isSelected = selectedDayIndex === idx;
                    return (
                      <button
                        key={day.dateKey}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${day.label}: ${day.studyMin} dk odak, ${day.focusAudioMin} dk ortam sesi, toplam ${day.totalMin} dk`}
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

            {!hasWeeklyActivity && (
              <p className="text-center text-xs text-[var(--text-muted)] !m-0 pt-3 border-t border-[var(--border-subtle)]">
                Henüz kayıtlı bir oturum yok. Kısa bir PDF Pomodoro oturumuyla haftalık ritmini başlatabilirsin.
              </p>
            )}
          </section>

          {/* Sağ Sütun: Çalışma Alanların + Kaldığın Yerden Devam Et */}
          <div className="lg:col-span-5 space-y-4">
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
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden"
            >
              <div className="px-4 py-3 sm:px-5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)] !m-0 tracking-tight">
                  Kaldığın Yerden Devam Et
                </h2>
                <span className="text-[10.5px] font-mono text-[var(--text-muted)]">
                  Son {recentItems.length}
                </span>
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

              <div className="px-4 py-3 sm:px-5 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 grid grid-cols-2 gap-2">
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
