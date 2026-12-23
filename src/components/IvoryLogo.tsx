import type { CSSProperties } from 'react';
import type { ThemeType } from '../types/note';

export function IvoryLogo({ className = '', size = 20 }: { className?: string; size?: number; theme?: ThemeType }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`studio-logo ${className}`.trim()}
      style={{ width: size, height: size, display: 'block', background: 'transparent', flexShrink: 0 } as CSSProperties}
    >
      {/* Document outline with open bottom-right corner matching Ivory Personal launcher icon */}
      <path d="M12.5 20.5H6.5A2.5 2.5 0 0 1 4 18V6a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 18 6v4.5" />
      <line x1="8" y1="8.75" x2="14" y2="8.75" />
      <line x1="8" y1="12.75" x2="11.5" y2="12.75" />
      {/* Diagonal pencil */}
      <path d="m14.2 19.6 4.7-4.7a1.15 1.15 0 0 1 1.63 1.63l-4.7 4.7-2.25.62.62-2.25Z" fill="currentColor" stroke="none" />
    </svg>
  );
}
