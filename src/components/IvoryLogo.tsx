import type { CSSProperties } from 'react';
import type { ThemeType } from '../types/note';

export function IvoryLogo({ className = '', size = 20 }: { className?: string; size?: number; theme?: ThemeType }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="none"
      aria-hidden="true"
      className={`studio-logo ${className}`.trim()}
      style={{ width: size, height: size, display: 'block', background: 'transparent', flexShrink: 0 } as CSSProperties}
    >
      {/* Kesik Sütun (i monogram): accent top bar + chamfered ivory stem */}
      <rect x="8" y="3" width="8" height="3" rx="0.75" fill="var(--accent-primary, #d8b98e)" />
      <path
        d="M8.75 8.5 H12.5 L16 12 V20.25 A0.75 0.75 0 0 1 15.25 21 H8.75 A0.75 0.75 0 0 1 8 20.25 V9.25 A0.75 0.75 0 0 1 8.75 8.5 Z"
        fill="currentColor"
      />
    </svg>
  );
}
