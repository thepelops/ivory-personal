import { useSyncExternalStore } from 'react';
import type { Note } from '../types/note';
import { readPreference, writePreference } from '../personal/workspace/local';

export interface DailyBucket {
  studyMin: number;
  focusAudioMin: number;
}

export interface StudyStats {
  totalStudyMin: number;
  totalFocusAudioMin: number;
  pomodoroSessions: number;
  streakDays: number;
  lastActiveDate: string | null;
  days: Record<string, DailyBucket>;
  recordStudyTime: boolean;
}

export interface LiveContentStats {
  notes: number;
  canvases: number;
  notebooks: number;
  pdfs: number;
  totalWords: number;
}

const STORAGE_KEY = 'study-stats-v1';
const MAX_DAYS_STORED = 14;

const DEFAULT_STATS: StudyStats = {
  totalStudyMin: 0,
  totalFocusAudioMin: 0,
  pomodoroSessions: 0,
  streakDays: 0,
  lastActiveDate: null,
  days: {},
  recordStudyTime: true,
};

function todayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function yesterdayKey(now = new Date()): string {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return todayKey(d);
}

function pruneDays(days: Record<string, DailyBucket>): Record<string, DailyBucket> {
  const keys = Object.keys(days).sort();
  if (keys.length <= MAX_DAYS_STORED) return days;
  const pruned: Record<string, DailyBucket> = {};
  for (const k of keys.slice(keys.length - MAX_DAYS_STORED)) {
    pruned[k] = days[k];
  }
  return pruned;
}

function sanitizeStats(raw: unknown): StudyStats {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STATS, days: {} };
  const obj = raw as Partial<StudyStats>;
  const rawDays = obj.days && typeof obj.days === 'object' ? obj.days : {};
  const days: Record<string, DailyBucket> = {};
  for (const [k, v] of Object.entries(rawDays)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
    const bucket = v as Partial<DailyBucket>;
    const studyMin = Number.isFinite(bucket.studyMin) ? Math.max(0, Math.floor(bucket.studyMin!)) : 0;
    const focusAudioMin = Number.isFinite(bucket.focusAudioMin) ? Math.max(0, Math.floor(bucket.focusAudioMin!)) : 0;
    if (studyMin > 0 || focusAudioMin > 0) {
      days[k] = { studyMin, focusAudioMin };
    }
  }
  return {
    totalStudyMin: Number.isFinite(obj.totalStudyMin) ? Math.max(0, Math.floor(obj.totalStudyMin!)) : 0,
    totalFocusAudioMin: Number.isFinite(obj.totalFocusAudioMin) ? Math.max(0, Math.floor(obj.totalFocusAudioMin!)) : 0,
    pomodoroSessions: Number.isFinite(obj.pomodoroSessions) ? Math.max(0, Math.floor(obj.pomodoroSessions!)) : 0,
    streakDays: Number.isFinite(obj.streakDays) ? Math.max(0, Math.floor(obj.streakDays!)) : 0,
    lastActiveDate: typeof obj.lastActiveDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.lastActiveDate)
      ? obj.lastActiveDate
      : null,
    days: pruneDays(days),
    recordStudyTime: typeof obj.recordStudyTime === 'boolean' ? obj.recordStudyTime : true,
  };
}

let currentStats: StudyStats = (() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeStats(JSON.parse(raw)) : { ...DEFAULT_STATS, days: {} };
  } catch {
    return { ...DEFAULT_STATS, days: {} };
  }
})();

let hydrated = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function persist(next: StudyStats) {
  currentStats = {
    ...next,
    days: pruneDays(next.days),
  };
  emit();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentStats));
  } catch {
    // Ignore localStorage quota/availability errors.
  }
  void writePreference(STORAGE_KEY, currentStats).catch(() => undefined);
}

function hydrateFromPreferences() {
  if (hydrated) return;
  hydrated = true;
  void readPreference<StudyStats>(STORAGE_KEY)
    .then(stored => {
      if (!stored) return;
      const sanitized = sanitizeStats(stored);
      // Keep whichever snapshot has more accumulated activity if both exist.
      const storedWeight = sanitized.totalStudyMin + sanitized.totalFocusAudioMin + sanitized.pomodoroSessions;
      const currentWeight = currentStats.totalStudyMin + currentStats.totalFocusAudioMin + currentStats.pomodoroSessions;
      if (storedWeight >= currentWeight) {
        currentStats = sanitized;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(currentStats));
        } catch {
          // Ignore storage error.
        }
        emit();
      }
    })
    .catch(() => undefined);
}

function computeNextStreak(prev: StudyStats, today: string): number {
  if (prev.lastActiveDate === today) return Math.max(1, prev.streakDays);
  if (prev.lastActiveDate === yesterdayKey()) return prev.streakDays + 1;
  return 1;
}

function subscribe(listener: () => void): () => void {
  hydrateFromPreferences();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): StudyStats {
  return currentStats;
}

export function useStudyStats(): StudyStats {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function setRecordStudyTime(enabled: boolean): void {
  hydrateFromPreferences();
  if (currentStats.recordStudyTime === enabled) return;
  persist({ ...currentStats, recordStudyTime: enabled });
}

export function recordStudyMinutes(mins: number, source: 'pomodoro' | 'stopwatch'): void {
  hydrateFromPreferences();
  const whole = Math.floor(mins);
  if (!currentStats.recordStudyTime) return;
  if (whole <= 0 && source !== 'pomodoro') return;

  const today = todayKey();
  const prevBucket = currentStats.days[today] || { studyMin: 0, focusAudioMin: 0 };
  const addedMin = Math.max(0, whole);
  const nextDays: Record<string, DailyBucket> = {
    ...currentStats.days,
    [today]: {
      ...prevBucket,
      studyMin: prevBucket.studyMin + addedMin,
    },
  };

  persist({
    ...currentStats,
    totalStudyMin: currentStats.totalStudyMin + addedMin,
    pomodoroSessions: currentStats.pomodoroSessions + (source === 'pomodoro' ? 1 : 0),
    streakDays: computeNextStreak(currentStats, today),
    lastActiveDate: today,
    days: nextDays,
  });
}

export function recordFocusAudioMinutes(mins: number): void {
  hydrateFromPreferences();
  const whole = Math.floor(mins);
  if (whole <= 0) return;

  const today = todayKey();
  const prevBucket = currentStats.days[today] || { studyMin: 0, focusAudioMin: 0 };
  const nextDays: Record<string, DailyBucket> = {
    ...currentStats.days,
    [today]: {
      ...prevBucket,
      focusAudioMin: prevBucket.focusAudioMin + whole,
    },
  };

  persist({
    ...currentStats,
    totalFocusAudioMin: currentStats.totalFocusAudioMin + whole,
    streakDays: computeNextStreak(currentStats, today),
    lastActiveDate: today,
    days: nextDays,
  });
}

export function getLast7DaysActivity(stats: StudyStats): {
  dateKey: string;
  label: string;
  studyMin: number;
  focusAudioMin: number;
  totalMin: number;
  isToday: boolean;
}[] {
  const formatter = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' });
  const now = new Date();
  const result = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = todayKey(d);
    const bucket = stats.days[key];
    const studyMin = bucket?.studyMin || 0;
    const focusAudioMin = bucket?.focusAudioMin || 0;
    result.push({
      dateKey: key,
      label: formatter.format(d).replace('.', ''),
      studyMin,
      focusAudioMin,
      totalMin: studyMin + focusAudioMin,
      isToday: i === 0,
    });
  }
  return result;
}

export function computeLiveContentStats(notes: Note[]): LiveContentStats {
  let noteCount = 0;
  let canvasCount = 0;
  let notebookCount = 0;
  let pdfCount = 0;
  let totalWords = 0;

  for (const n of notes) {
    if (n.isTrashed || n.kind === 'notebook-page') {
      if (!n.isTrashed && n.kind === 'notebook-page' && !n.isLocked && n.content) {
        const words = n.content.trim().split(/\s+/).filter(Boolean).length;
        totalWords += words;
      }
      continue;
    }

    if (n.kind === 'notebook') {
      notebookCount++;
    } else if (n.kind === 'pdf') {
      pdfCount++;
    } else if (n.mode === 'canvas') {
      canvasCount++;
    } else {
      noteCount++;
    }

    if (!n.isLocked && n.content) {
      const cleaned = n.content
        .replace(/[#*`>~_[\]()]/g, ' ')
        .trim();
      if (cleaned) {
        totalWords += cleaned.split(/\s+/).filter(Boolean).length;
      }
    }
  }

  return {
    notes: noteCount,
    canvases: canvasCount,
    notebooks: notebookCount,
    pdfs: pdfCount,
    totalWords,
  };
}
