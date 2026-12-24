import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './theme-tokens.css';
import '../index.css';
import '../studio.css';
import '../components/Notebook/notebook.css';
import '../components/Pdf/pdf-study.css';
import './personal.css';
import { PersonalApp } from './PersonalApp';
import { initThemeModeListener } from '../utils/themeMode';

initThemeModeListener();

try {
  const bridge = (window as unknown as { __IVORY_ANDROID__?: { getSafeInsets?: () => string } }).__IVORY_ANDROID__;
  const raw = bridge?.getSafeInsets?.();
  if (raw) {
    const parsed = JSON.parse(raw) as { top?: number; bottom?: number; left?: number; right?: number };
    const root = document.documentElement.style;
    if (typeof parsed.top === 'number') root.setProperty('--android-safe-top', `${parsed.top.toFixed(1)}px`);
    if (typeof parsed.bottom === 'number') root.setProperty('--android-safe-bottom', `${parsed.bottom.toFixed(1)}px`);
    if (typeof parsed.left === 'number') root.setProperty('--android-safe-left', `${parsed.left.toFixed(1)}px`);
    if (typeof parsed.right === 'number') root.setProperty('--android-safe-right', `${parsed.right.toFixed(1)}px`);
  }
} catch {
  // Ignore bridge parsing issues on web/desktop.
}

createRoot(document.getElementById('root')!).render(<StrictMode><PersonalApp /></StrictMode>);
