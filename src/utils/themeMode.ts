export type ThemePreference = 'system' | 'light' | 'dark';

export type AccentPresetId =
  | 'lavender'
  | 'crimson'
  | 'terracotta'
  | 'ochre'
  | 'forest'
  | 'teal'
  | 'cobalt'
  | 'plum'
  | 'slate';

export interface AccentPresetOption {
  id: AccentPresetId;
  label: string;
  swatchDark: string;
  swatchLight: string;
}

export const ACCENT_PRESETS: readonly AccentPresetOption[] = [
  { id: 'lavender', label: 'Lavanta', swatchDark: '#6d59b8', swatchLight: '#5e4b9c' },
  { id: 'crimson', label: 'Bordo', swatchDark: '#942c3b', swatchLight: '#8b2232' },
  { id: 'terracotta', label: 'Kiremit', swatchDark: '#9c4b22', swatchLight: '#8f411b' },
  { id: 'ochre', label: 'Eskitme Altın', swatchDark: '#8a651c', swatchLight: '#7a5814' },
  { id: 'forest', label: 'Orman', swatchDark: '#296b47', swatchLight: '#1f5939' },
  { id: 'teal', label: 'Petrol', swatchDark: '#21686d', swatchLight: '#19565b' },
  { id: 'cobalt', label: 'Gece Mavisi', swatchDark: '#295394', swatchLight: '#21457d' },
  { id: 'plum', label: 'Mürdüm', swatchDark: '#873660', swatchLight: '#782b53' },
  { id: 'slate', label: 'Arduvaz', swatchDark: '#474e5e', swatchLight: '#3b414f' },
];

const STORAGE_KEY = 'ivory:theme-mode';
export const ACCENT_STORAGE_KEY = 'ivory:accent-preset';

let mediaListenerAttached = false;

function isAccentPresetId(value: string | null | undefined): value is AccentPresetId {
  return ACCENT_PRESETS.some(preset => preset.id === value);
}

export function getAccentPreset(): AccentPresetId {
  try {
    const raw = localStorage.getItem(ACCENT_STORAGE_KEY);
    if (isAccentPresetId(raw)) return raw;
  } catch {
    /* ignore storage errors */
  }
  return 'lavender';
}

export function applyAccentPreset(preset?: AccentPresetId): AccentPresetId {
  const candidate = preset ?? getAccentPreset();
  const resolved: AccentPresetId = isAccentPresetId(candidate) ? candidate : 'lavender';
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.accent = resolved;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('ivory:accent-preset-changed', { detail: { preset: resolved } })
    );
  }
  return resolved;
}

export function setAccentPreset(preset: AccentPresetId): AccentPresetId {
  try {
    localStorage.setItem(ACCENT_STORAGE_KEY, preset);
  } catch {
    /* ignore storage errors */
  }
  return applyAccentPreset(preset);
}

export function getThemePreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    /* ignore storage errors */
  }
  return 'system';
}

export function resolveColorMode(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

export function applyThemePreference(pref: ThemePreference = getThemePreference()): 'light' | 'dark' {
  const resolved = resolveColorMode(pref);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.colorMode = resolved;
    document.documentElement.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'light' ? '#f5f2ec' : '#09090b');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ivory:theme-mode-changed', { detail: { resolved } }));
  }
  try {
    const bridge = (window as unknown as {
      __IVORY_ANDROID__?: { setSystemBarTheme?: (isLight: boolean) => void };
    }).__IVORY_ANDROID__;
    bridge?.setSystemBarTheme?.(resolved === 'light');
  } catch {
    /* ignore bridge errors on web/desktop */
  }
  return resolved;
}

export function setThemePreference(pref: ThemePreference): 'light' | 'dark' {
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* ignore storage errors */
  }
  return applyThemePreference(pref);
}

export function initThemeModeListener(): void {
  applyThemePreference(getThemePreference());
  applyAccentPreset(getAccentPreset());
  if (mediaListenerAttached || typeof window === 'undefined' || !window.matchMedia) return;
  mediaListenerAttached = true;
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const onChange = () => {
    if (getThemePreference() === 'system') {
      applyThemePreference('system');
    }
  };
  mq.addEventListener('change', onChange);
}
