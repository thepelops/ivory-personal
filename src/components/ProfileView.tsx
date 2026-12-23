import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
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
}

function formatDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(totalMinutes));
  if (safe < 60) return `${safe} dk`;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hours} sa ${mins} dk` : `${hours} sa`;
}

function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Günaydın';
  if (hour >= 12 && hour < 18) return 'İyi günler';
  if (hour >= 18 && hour < 23) return 'İyi akşamlar';
  return 'İyi geceler';
}

const CHART_HEIGHT = 176;
const CHART_TOP_PAD = 18;
const CHART_BOTTOM_PAD = 4;
const CHART_INNER_HEIGHT = CHART_HEIGHT - CHART_TOP_PAD - CHART_BOTTOM_PAD;

export const ProfileView: React.FC<ProfileViewProps> = ({ notes, onNavigate }) => {
  const stats = useStudyStats();
  const contentStats = useMemo(() => computeLiveContentStats(notes), [notes]);
  const last7Days = useMemo(() => getLast7DaysActivity(stats), [stats]);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [plotWidth, setPlotWidth] = useState(560);
  const [resolvedColorMode, setResolvedColorMode] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.colorMode === 'light' ? 'light' : 'dark'
  );
  useEffect(() => {
    const onTheme = (e: Event) => {
      const mode = (e as CustomEvent<{ resolved?: 'light' | 'dark' }>).detail?.resolved;
      setResolvedColorMode(mode === 'light' ? 'light' : 'dark');
    };
    window.addEventListener('ivory:theme-mode-changed', onTheme);
    return () => window.removeEventListener('ivory:theme-mode-changed', onTheme);
  }, []);
  const isLight = resolvedColorMode === 'light';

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
  const showMinUnit = slotWidth >= 58;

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

  const habitCards: {
    id: string;
    label: string;
    value: string;
    subtitle: string;
    Icon: React.FC<{ size?: number; className?: string }>;
  }[] = [
    {
      id: 'study',
      label: 'Odaklanma Süresi',
      value: formatDuration(stats.totalStudyMin),
      subtitle:
        stats.pomodoroSessions > 0
          ? `${stats.pomodoroSessions} pomodoro oturumu tamamlandı`
          : 'İlk pomodoro oturumun seni bekliyor',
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
          ? 'Adım adım büyüyen ritmin'
          : 'Bugün küçük bir adım yeter',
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
      <div className="max-w-4xl mx-auto space-y-6 pb-4">
        {/* 1. Personal Companion Hero Card */}
        <header className="relative rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 sm:p-7 overflow-hidden">
          <div className="flex flex-col sm:flex-row items-center sm:items-center gap-5 sm:gap-7">
            {/* Owl Mascot framed cleanly as a dark medallion */}
            <div className="relative shrink-0 w-28 h-28 sm:w-32 sm:h-32 rounded-2xl bg-[#181818] border border-[var(--border-subtle)] flex items-center justify-center overflow-hidden shadow-sm">
              <img
                src="/brand/ivory-owl.png"
                alt="Ivory baykuş çalışma arkadaşı"
                className="w-full h-full object-cover select-none pointer-events-none"
              />
            </div>

            <div className="flex-1 min-w-0 text-center sm:text-left space-y-3">
              <div className="space-y-1">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--text-primary)] !m-0">
                  {greeting}
                </h1>
                <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] !m-0 leading-relaxed">
                  {stats.streakDays > 0
                    ? `${stats.streakDays} günlük ritmin harika gidiyor.`
                    : 'Bugün sakin bir başlangıç yapalım.'}
                </p>
                <p className="text-xs text-[var(--text-muted)] !m-0">
                  Tüm notların ve sürelerin yalnızca bu cihazda saklanır.
                </p>
              </div>

              {/* Sharp monochrome architectural switch control */}
              <div className="pt-1 flex items-center justify-center sm:justify-start">
                <button
                  type="button"
                  role="switch"
                  aria-checked={stats.recordStudyTime}
                  onClick={() => setRecordStudyTime(!stats.recordStudyTime)}
                  className="inline-flex items-center justify-between gap-2.5 sm:gap-4 border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--window-frame-border)] hover:bg-[var(--bg-hover)] px-2.5 sm:px-3 py-2 min-h-[38px] [@media(pointer:coarse)]:min-h-[44px] w-full sm:w-auto sm:min-w-[290px] transition-colors cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--accent-primary)]"
                >
                  <span className="inline-flex items-center gap-2 min-w-0 text-left">
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 shrink-0 border transition-colors ${
                        stats.recordStudyTime
                          ? 'bg-[var(--accent-button)] border-[var(--accent-button)]'
                          : 'bg-transparent border-[var(--border-subtle)]'
                      }`}
                    />
                    <span className="text-[11px] sm:text-xs text-[var(--text-primary)] truncate">
                      Çalışma sürelerimi hatırla
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="inline-flex shrink-0 border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[10px] font-medium tracking-wide"
                  >
                    <span
                      className={`px-1.5 sm:px-2 py-0.5 transition-colors ${
                        stats.recordStudyTime
                          ? 'bg-[var(--accent-button)] text-[var(--on-accent)]'
                          : 'bg-transparent text-[var(--text-muted)]'
                      }`}
                    >
                      Açık
                    </span>
                    <span className="w-px bg-[var(--border-subtle)]" />
                    <span
                      className={`px-1.5 sm:px-2 py-0.5 transition-colors ${
                        !stats.recordStudyTime
                          ? 'bg-[var(--bg-hover)] text-[var(--text-muted)]'
                          : 'bg-transparent text-[var(--text-muted)]'
                      }`}
                    >
                      Kapalı
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* 2. Everyday Highlight Strip (3 warm habit cards) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {habitCards.map(card => {
            const Icon = card.Icon;
            return (
              <div
                key={card.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 flex flex-col justify-between gap-4 transition-colors hover:bg-[var(--bg-hover)] hover:border-[var(--window-frame-border)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    {card.label}
                  </span>
                  <span className="w-8 h-8 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
                    <Icon size={15} />
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="text-2xl sm:text-[26px] font-semibold tabular-nums tracking-tight text-[var(--text-primary)] leading-none">
                    {card.value}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] !m-0 leading-snug">
                    {card.subtitle}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* 3. Library Shortcuts Row */}
        <section aria-label="Kütüphane kısayolları" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <h2 className="text-sm font-medium text-[var(--text-primary)] !m-0">
              Çalışma Alanların
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <Type size={13} className="opacity-75" />
              <span>
                Toplam{' '}
                <strong className="font-medium text-[var(--text-secondary)] tabular-nums">
                  {contentStats.totalWords.toLocaleString('tr-TR')}
                </strong>{' '}
                kelime
              </span>
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {libraryTiles.map(tile => {
              const Icon = tile.Icon;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => onNavigate(tile.target)}
                  className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] hover:border-[var(--window-frame-border)] p-4 text-left transition-all duration-150 cursor-pointer flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="w-8 h-8 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors">
                      <Icon size={15} />
                    </span>
                    <ArrowUpRight
                      size={14}
                      className="text-[var(--text-muted)] opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-xl font-semibold tabular-nums tracking-tight text-[var(--text-primary)] leading-tight">
                      {tile.count}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors">
                      {tile.label}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Interactive Last-7-Days Rhythm SVG Chart */}
        <section
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-6 space-y-4"
          aria-label="Haftalık çalışma ritmi"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3.5 border-b border-[var(--border-subtle)]">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-medium text-[var(--text-primary)] !m-0">
                  Haftalık Ritmin
                </h2>
                {selectedDay && (
                  <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-none border border-[var(--window-frame-border)] bg-[var(--bg-active)] text-[var(--text-primary)] tabular-nums">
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
              className="grid grid-cols-3 md:flex md:items-stretch gap-2 tabular-nums shrink-0"
              aria-live="polite"
            >
              <div className="bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 min-w-[78px] flex flex-col justify-between gap-1">
                <span className="inline-flex items-center gap-1.5 text-[10px] leading-none text-[var(--text-muted)]">
                  <span className="w-2 h-2 bg-[var(--accent-button)] inline-block shrink-0" aria-hidden="true" />
                  <span className="truncate">Odak</span>
                </span>
                <strong className="text-xs font-medium text-[var(--text-primary)] leading-none">
                  {formatDuration(readoutStudyMin)}
                </strong>
              </div>
              <div className="bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 min-w-[88px] flex flex-col justify-between gap-1">
                <span className="inline-flex items-center gap-1.5 text-[10px] leading-none text-[var(--text-muted)]">
                  <span className="w-2 h-2 bg-[var(--text-muted)] inline-block shrink-0" aria-hidden="true" />
                  <span className="truncate">Ortam Sesi</span>
                </span>
                <strong className="text-xs font-medium text-[var(--text-primary)] leading-none">
                  {formatDuration(readoutAudioMin)}
                </strong>
              </div>
              <div className="bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] px-2.5 py-1.5 min-w-[78px] flex flex-col justify-between gap-1">
                <span className="inline-flex items-center gap-1.5 text-[10px] leading-none text-[var(--text-muted)]">
                  <span className="w-2 h-2 bg-[var(--accent-primary)] border border-[var(--border-subtle)] inline-block shrink-0" aria-hidden="true" />
                  <span className="truncate">Toplam</span>
                </span>
                <strong className="text-xs font-medium text-[var(--text-primary)] leading-none">
                  {formatDuration(readoutTotalMin)}
                </strong>
              </div>
            </div>
          </div>

          <div className="flex items-stretch gap-1.5 sm:gap-2 pt-1">
            {/* Y-axis minute labels aligned to 0%, 50%, 100% gridlines */}
            <div
              className="relative w-7 sm:w-8 shrink-0 text-[10px] leading-none tabular-nums text-[var(--text-muted)] select-none"
              style={{ height: `${CHART_HEIGHT}px` }}
              aria-hidden="true"
            >
              <span
                className="absolute right-0 -translate-y-1/2"
                style={{ top: `${y100}px` }}
              >
                {chartMax}
              </span>
              <span
                className="absolute right-0 -translate-y-1/2"
                style={{ top: `${y50}px` }}
              >
                {chartMax / 2}
              </span>
              <span
                className="absolute right-0 -translate-y-1/2"
                style={{ top: `${y0}px` }}
              >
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
                  {/* Subtle horizontal dashed gridlines at 100%, 50%, 0% */}
                  <line
                    x1={0}
                    y1={y100}
                    x2={plotWidth}
                    y2={y100}
                    stroke={isLight ? '#dedbd2' : '#222222'}
                    strokeWidth={1}
                    strokeDasharray="2 4"
                  />
                  <line
                    x1={0}
                    y1={y50}
                    x2={plotWidth}
                    y2={y50}
                    stroke={isLight ? '#dedbd2' : '#222222'}
                    strokeWidth={1}
                    strokeDasharray="2 4"
                  />
                  <line
                    x1={0}
                    y1={y0}
                    x2={plotWidth}
                    y2={y0}
                    stroke={isLight ? '#dedbd2' : '#222222'}
                    strokeWidth={1}
                    strokeDasharray="2 4"
                  />

                  {/* 7 vertical architectural column tracks */}
                  {chartPoints.map(p => {
                    const isSelected = selectedDayIndex === p.idx;
                    const isToday = p.day.isToday;
                    const trackFill = isSelected
                      ? (isLight ? '#e5e2da' : '#191a1e')
                      : isToday
                        ? (isLight ? '#eceae4' : '#151518')
                        : (isLight ? '#f4f3ef' : '#131313');
                    const trackStroke = isSelected
                      ? isToday
                        ? (isLight ? '#222228' : '#8f949e')
                        : (isLight ? '#9b9890' : '#5c6069')
                      : isToday
                        ? (isLight ? '#b4b0a5' : '#4a4e57')
                        : (isLight ? '#dedbd2' : '#232323');
                    return (
                      <rect
                        key={`track-${p.day.dateKey}`}
                        x={p.trackX}
                        y={y100}
                        width={trackWidth}
                        height={CHART_INNER_HEIGHT}
                        fill={trackFill}
                        stroke={trackStroke}
                        strokeWidth={1}
                      />
                    );
                  })}

                  {/* Stacked sharp-cornered monochrome columns for active days */}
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
                            fill={isLight ? (isSelected ? '#1f1f24' : '#3a3a44') : (isSelected ? '#e6e7ea' : '#d2d4d8')}
                          />
                        )}
                        {p.audioH > 0 && (
                          <rect
                            x={p.barX}
                            y={p.audioY}
                            width={barWidth}
                            height={p.audioH}
                            fill={isLight ? (isSelected ? '#63636c' : '#9b9890') : (isSelected ? '#6a707d' : '#565b66')}
                          />
                        )}
                        {p.studyH > 0 && p.audioH > 0 && (
                          <line
                            x1={p.barX}
                            y1={p.studyY}
                            x2={p.barX + barWidth}
                            y2={p.studyY}
                            stroke={isLight ? '#faf9f6' : '#131313'}
                            strokeWidth={1}
                          />
                        )}
                        {p.totalH > 0 && (
                          <rect
                            x={p.barX}
                            y={p.totalY}
                            width={barWidth}
                            height={Math.min(2, p.totalH)}
                            fill={isLight ? '#1f1f24' : '#ffffff'}
                          />
                        )}
                      </g>
                    );
                  })}

                  {/* Trend polyline & 4x4 square nodes rendered only when there is activity */}
                  {hasWeeklyActivity && (
                    <>
                      <polyline
                        points={trendPolylinePoints}
                        fill="none"
                        stroke={isLight ? '#6e6c75' : '#7c828d'}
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
                                x={p.cx - 4}
                                y={p.totalY - 4}
                                width={8}
                                height={8}
                                fill="none"
                                stroke={isLight ? '#1f1f24' : '#d2d4d8'}
                                strokeWidth={1}
                              />
                            )}
                            <rect
                              x={p.cx - 2}
                              y={p.totalY - 2}
                              width={4}
                              height={4}
                              fill={isActive ? (isLight ? '#1f1f24' : (isSelected ? '#ffffff' : '#e6e7ea')) : (isLight ? '#cbc7bc' : '#2e3138')}
                              stroke={isLight ? '#faf9f6' : '#131313'}
                              strokeWidth={0.75}
                            />
                          </g>
                        );
                      })}
                    </>
                  )}

                  {/* Compact tabular-nums minute value labels just above active bars */}
                  {chartPoints.map(p => {
                    if (p.day.totalMin <= 0) return null;
                    const isSelected = selectedDayIndex === p.idx;
                    return (
                      <text
                        key={`val-${p.day.dateKey}`}
                        x={p.cx}
                        y={Math.max(10, p.totalY - 7)}
                        textAnchor="middle"
                        fontSize={10}
                        fill={isLight ? (isSelected ? '#1f1f24' : '#63636c') : (isSelected ? '#e6e7ea' : '#919191')}
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {showMinUnit ? `${p.day.totalMin} dk` : p.day.totalMin}
                      </text>
                    );
                  })}

                  {/* Interactive hit columns for hover & tap */}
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

              {/* Day label strip with keyboard focus & tap support */}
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
                        className={`inline-flex items-center justify-center px-1.5 py-0.5 leading-none border transition-colors truncate max-w-full ${
                          day.isToday
                            ? isSelected
                              ? 'bg-[var(--bg-active)] border-[var(--accent-primary)] text-[var(--text-primary)] font-medium'
                              : 'bg-[var(--bg-active)] border-[var(--window-frame-border)] text-[var(--text-primary)] font-medium'
                            : isSelected
                              ? 'bg-[var(--bg-sidebar)] border-[var(--border-subtle)] text-[var(--text-primary)]'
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
              Henüz kayıtlı bir oturum yok — kısa bir 15 dakikalık başlangıç bile ritmini canlandırmaya yeter.
            </p>
          )}
        </section>

        {/* 5. Quiet Architectural Footer Strip */}
        <footer className="rounded-b-2xl border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-muted)] !m-0 leading-relaxed">
            Bir sonraki oturumun için PDF çalışma alanında Pomodoro sayacını başlatabilirsin.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('pdfs')}
            className="shrink-0 inline-flex items-center justify-center gap-2 border border-[var(--window-frame-border)] bg-transparent hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium text-xs px-3.5 py-2 min-h-[36px] [@media(pointer:coarse)]:min-h-[40px] transition-colors cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--accent-primary)]"
          >
            <FileUp size={13} className="text-[var(--text-muted)]" />
            <span>PDF Çalışma Alanına Git</span>
          </button>
        </footer>
      </div>
    </section>
  );
};

export default ProfileView;
