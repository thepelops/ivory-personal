export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'ivory:theme-mode';

let mediaListenerAttached = false;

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
    if (meta) meta.setAttribute('content', resolved === 'light' ? '#eceae4' : '#111113');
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
