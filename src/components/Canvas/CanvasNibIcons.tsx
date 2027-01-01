import React, { useId } from 'react';
import type { PenKind } from './CanvasPopovers';

export interface NibIconProps {
  inkColor?: string;
  active?: boolean;
  className?: string;
}

function isLightThemeMode(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.colorMode === 'light';
}

/**
 * Dual-theme luminance guard so dark inks remain crisp on Mora dark rails
 * and bright/white inks remain crisp on Fildişi light rails.
 */
function visibleNibInk(hex?: string): { fill: string; rim: string; isDark: boolean } {
  const light = isLightThemeMode();
  const fallback = light ? '2c2934' : 'd2d4d8';
  const clean = hex && /^#[\da-f]{6}$/i.test(hex) ? hex.slice(1) : fallback;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const isDark = lum < 0.22;
  const isVeryLight = lum > 0.84;
  return {
    fill: `#${clean}`,
    rim: light
      ? (isVeryLight ? '#5f5a69' : 'rgba(28, 26, 34, 0.52)')
      : (isDark ? '#c4c9d4' : 'rgba(18, 18, 22, 0.55)'),
    isDark,
  };
}

/**
 * Minimalist dual-theme architectural drafting pen/tool SVG artwork.
 * Crisp rim outlines and distinct silhouettes ensure instant recognition in both
 * Mora (dark) and Fildişi (light) modes with zero drop-shadow filters.
 */

export const FinelinerNib: React.FC<NibIconProps> = ({ inkColor, className }) => {
  const uid = useId();
  const ink = visibleNibInk(inkColor);
  const bodyId = `${uid}-body`;
  const collarId = `${uid}-collar`;
  return (
    <svg viewBox="0 0 24 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={collarId} x1="8.6" y1="0" x2="15.4" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--text-muted)" stopOpacity="0.82" />
          <stop offset="34%" stopColor="var(--text-strong)" stopOpacity="0.92" />
          <stop offset="72%" stopColor="var(--text-secondary)" stopOpacity="0.85" />
          <stop offset="100%" stopColor="var(--text-muted)" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id={bodyId} x1="8.4" y1="0" x2="15.6" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--bg-elevated)" />
          <stop offset="32%" stopColor="var(--text-muted)" stopOpacity="0.46" />
          <stop offset="72%" stopColor="var(--bg-card)" />
          <stop offset="100%" stopColor="var(--bg-main)" />
        </linearGradient>
      </defs>
      {/* Extended precision drafting needle tip */}
      <path d="M11.6 1.6H12.4L12.65 9.2H11.35L11.6 1.6Z" fill={ink.fill} stroke={ink.rim} strokeWidth="0.65" />
      <rect x="10.7" y="9.2" width="2.6" height="2.4" rx="0.3" fill={`url(#${collarId})`} stroke="var(--border-strong)" strokeWidth="0.65" />
      {/* Multi-step thin technical metal collar */}
      <path d="M9.8 11.6H14.2L14.5 14.2H9.5L9.8 11.6Z" fill={`url(#${collarId})`} stroke="var(--border-strong)" strokeWidth="0.7" />
      <path d="M8.9 14.2H15.1L15.4 17H8.6L8.9 14.2Z" fill={`url(#${collarId})`} stroke="var(--border-strong)" strokeWidth="0.7" />
      {/* Technical drafting ink ring */}
      <rect x="8.4" y="17" width="7.2" height="2.5" fill={ink.fill} stroke={ink.rim} strokeWidth="0.65" />
      {/* Straight slim technical barrel */}
      <path d="M8.4 19.5H15.6V40H8.4V19.5Z" fill={`url(#${bodyId})`} stroke="var(--border-strong)" strokeWidth="0.8" />
      {/* Drafting calibration hash marks */}
      <path d="M10 22.8H14M10.4 25.1H13.6" stroke="currentColor" strokeWidth="0.6" opacity="0.36" />
      <path d="M10.1 20.2V39.4" stroke="var(--text-strong)" strokeWidth="0.7" opacity="0.22" />
    </svg>
  );
};

export const PencilNib: React.FC<NibIconProps> = ({ inkColor, className }) => {
  const uid = useId();
  const ink = visibleNibInk(inkColor);
  const coneId = `${uid}-cone`;
  return (
    <svg viewBox="0 0 24 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={coneId} x1="7.5" y1="0" x2="16.5" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#b99c72" />
          <stop offset="36%" stopColor="#edd9b8" />
          <stop offset="72%" stopColor="#c9ac81" />
          <stop offset="100%" stopColor="#947852" />
        </linearGradient>
      </defs>
      {/* Crisp graphite tip */}
      <path d="M12 2.2L13.7 8H10.3L12 2.2Z" fill={ink.isDark ? '#2c2e36' : ink.fill} stroke={ink.rim} strokeWidth="0.75" />
      {/* Warm natural wood sharpened cone for instant pencil recognition */}
      <path d="M10.3 8H13.7L16.3 16.4L14.2 15.6L12 16.6L9.8 15.6L7.7 16.4L10.3 8Z" fill={`url(#${coneId})`} stroke="#6e5a3e" strokeWidth="0.75" />
      {/* 3-facet hexagonal barrel */}
      <path d="M7.7 16.4L9.8 15.6V40H7.7V16.4Z" fill="#4f5460" />
      <path d="M9.8 15.6L12 16.6L14.2 15.6V40H9.8V15.6Z" fill="#373b44" />
      <path d="M14.2 15.6L16.3 16.4V40H14.2V15.6Z" fill="#272a31" />
      <path d="M7.7 16.4V40M16.3 16.4V40" stroke="#858c9b" strokeWidth="0.8" />
      <path d="M9.8 15.6V40M14.2 15.6V40" stroke="#6f7582" strokeWidth="0.6" opacity="0.65" />
      {/* Subtle ink collar ring */}
      <rect x="7.8" y="21.4" width="8.4" height="2.2" fill={ink.fill} stroke={ink.rim} strokeWidth="0.6" />
    </svg>
  );
};

export const FountainNib: React.FC<NibIconProps> = ({ inkColor, className }) => {
  const uid = useId();
  const ink = visibleNibInk(inkColor);
  const nibId = `${uid}-nib`;
  const bodyId = `${uid}-body`;
  return (
    <svg viewBox="0 0 24 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={nibId} x1="7.4" y1="0" x2="16.6" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#848b99" />
          <stop offset="36%" stopColor="#f2f4f8" />
          <stop offset="70%" stopColor="#b5bcc9" />
          <stop offset="100%" stopColor="#6a707d" />
        </linearGradient>
        <linearGradient id={bodyId} x1="7.2" y1="0" x2="16.8" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2b2e36" />
          <stop offset="32%" stopColor="#484d59" />
          <stop offset="70%" stopColor="#32363e" />
          <stop offset="100%" stopColor="#22242a" />
        </linearGradient>
      </defs>
      {/* Brushed titanium split-tine fountain nib */}
      <path d="M12 2.2L16.4 11.8L14.8 17.4H9.2L7.6 11.8L12 2.2Z" fill={`url(#${nibId})`} stroke="#6f7582" strokeWidth="0.8" />
      {/* Center slit & breather hole */}
      <path d="M12 2.8V11.6" stroke="#1e2026" strokeWidth="0.9" />
      <circle cx="12" cy="12" r="1.25" fill={ink.fill} stroke="#1e2026" strokeWidth="0.6" />
      {/* Tip ink glint */}
      <circle cx="12" cy="2.9" r="0.95" fill={ink.fill} stroke={ink.rim} strokeWidth="0.45" />
      {/* Ink collar ring */}
      <rect x="8.5" y="17.4" width="7" height="2.4" fill={ink.fill} stroke={ink.rim} strokeWidth="0.65" />
      {/* Barrel */}
      <path d="M7.5 19.8H16.5V40H7.5V19.8Z" fill={`url(#${bodyId})`} stroke="#7d8492" strokeWidth="0.8" />
      <path d="M7.5 23.2H16.5" stroke="#a6adba" strokeWidth="0.8" />
      <path d="M9.8 20.4V39.5" stroke="#eceff4" strokeWidth="0.7" opacity="0.28" />
    </svg>
  );
};

export const BrushNib: React.FC<NibIconProps> = ({ inkColor, className }) => {
  const uid = useId();
  const ink = visibleNibInk(inkColor);
  const ferruleId = `${uid}-ferrule`;
  const handleId = `${uid}-handle`;
  return (
    <svg viewBox="0 0 24 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={ferruleId} x1="8.3" y1="0" x2="15.7" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#757b88" />
          <stop offset="34%" stopColor="#eceff4" />
          <stop offset="70%" stopColor="#9fa6b4" />
          <stop offset="100%" stopColor="#606673" />
        </linearGradient>
        <linearGradient id={handleId} x1="8" y1="0" x2="16" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2c2f37" />
          <stop offset="32%" stopColor="#4a4f5b" />
          <stop offset="70%" stopColor="#32363e" />
          <stop offset="100%" stopColor="#22242a" />
        </linearGradient>
      </defs>
      {/* Tapered artist brush tip */}
      <path d="M12.3 1.9C14.7 6.3 15.6 10.6 14.6 15.2H9.4C8.4 10.8 9.2 6.5 12.3 1.9Z" fill={ink.fill} stroke={ink.rim} strokeWidth="0.8" />
      <path d="M11.6 4.4C10.4 7.6 10.2 10.8 10.7 13.8" stroke="#ffffff" strokeWidth="0.8" strokeLinecap="round" opacity="0.38" />
      {/* Brushed metal ferrule */}
      <rect x="8.6" y="15.2" width="6.8" height="4.8" fill={`url(#${ferruleId})`} stroke="#7a808d" strokeWidth="0.75" />
      <path d="M8.8 17.6H15.2" stroke="#454a56" strokeWidth="0.6" opacity="0.7" />
      {/* Artist handle */}
      <path d="M8 20H16V40H8V20Z" fill={`url(#${handleId})`} stroke="#7d8492" strokeWidth="0.8" />
      <path d="M10.1 20.6V39.5" stroke="#eceff4" strokeWidth="0.75" opacity="0.3" />
    </svg>
  );
};

export const BallpointNib: React.FC<NibIconProps> = ({ inkColor, className }) => {
  const uid = useId();
  const ink = visibleNibInk(inkColor);
  const metalId = `${uid}-metal`;
  const barrelId = `${uid}-barrel`;
  return (
    <svg viewBox="0 0 24 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={metalId} x1="7.8" y1="0" x2="15.4" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--text-muted)" stopOpacity="0.85" />
          <stop offset="36%" stopColor="var(--text-strong)" stopOpacity="0.94" />
          <stop offset="72%" stopColor="var(--text-secondary)" stopOpacity="0.86" />
          <stop offset="100%" stopColor="var(--text-muted)" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient id={barrelId} x1="6.8" y1="0" x2="16.2" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--bg-elevated)" />
          <stop offset="30%" stopColor="var(--text-muted)" stopOpacity="0.5" />
          <stop offset="74%" stopColor="var(--bg-card)" />
          <stop offset="100%" stopColor="var(--bg-main)" />
        </linearGradient>
      </defs>
      {/* Rounded ballpoint sphere tip */}
      <circle cx="11.5" cy="3.1" r="1.45" fill={ink.fill} stroke={ink.rim} strokeWidth="0.7" />
      <circle cx="11.05" cy="2.65" r="0.45" fill="var(--text-strong)" opacity="0.55" />
      {/* Smooth conical metallic nose */}
      <path d="M10.45 4.35H12.55L15.1 13.4H7.9L10.45 4.35Z" fill={`url(#${metalId})`} stroke="var(--border-strong)" strokeWidth="0.75" />
      {/* Tapered barrel shoulder */}
      <path d="M7.9 13.4H15.1L16.1 18.2H6.9L7.9 13.4Z" fill={`url(#${barrelId})`} stroke="var(--border-strong)" strokeWidth="0.75" />
      {/* Lower ink grip ring */}
      <rect x="6.9" y="18.2" width="9.2" height="2.7" rx="0.5" fill={ink.fill} stroke={ink.rim} strokeWidth="0.65" />
      {/* Main ballpoint barrel */}
      <path d="M6.9 20.9H16.1V40H6.9V20.9Z" fill={`url(#${barrelId})`} stroke="var(--border-strong)" strokeWidth="0.8" />
      {/* Tactile lower grip bands */}
      <path d="M7.9 23.8H15.1M7.9 26.2H15.1M7.9 28.6H15.1" stroke="currentColor" strokeWidth="0.75" opacity="0.38" />
      {/* Signature side pocket clip */}
      <path d="M16.1 21.8H18.2C18.9 21.8 19.3 22.25 19.3 23V33.6C19.3 34.4 18.75 35 18 35H17.25" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" opacity="0.82" />
      <circle cx="17.35" cy="34.95" r="0.9" fill="currentColor" opacity="0.75" />
      <path d="M9.1 21.6V39.4" stroke="var(--text-strong)" strokeWidth="0.7" opacity="0.2" />
    </svg>
  );
};

export const HighlighterNib: React.FC<NibIconProps> = ({ inkColor = '#F59E0B', className }) => {
  const uid = useId();
  const ink = visibleNibInk(inkColor);
  const collarId = `${uid}-collar`;
  const bodyId = `${uid}-body`;
  return (
    <svg viewBox="0 0 24 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={collarId} x1="6" y1="0" x2="18" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4f545e" />
          <stop offset="32%" stopColor="#a6acb8" />
          <stop offset="70%" stopColor="#6c727e" />
          <stop offset="100%" stopColor="#3c4049" />
        </linearGradient>
        <linearGradient id={bodyId} x1="5.8" y1="0" x2="18.2" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22242a" />
          <stop offset="30%" stopColor="#383c45" />
          <stop offset="70%" stopColor="#2a2c32" />
          <stop offset="100%" stopColor="#1c1e22" />
        </linearGradient>
      </defs>
      {/* Sharp angled chisel felt tip */}
      <path d="M8.4 7.8L15.6 4.2V12.8H8.4V7.8Z" fill={ink.fill} stroke={ink.rim} strokeWidth="0.75" />
      <path d="M9 8.2L14.9 5.3" stroke="#ffffff" strokeWidth="0.9" strokeLinecap="round" opacity="0.42" />
      {/* Monochrome brushed collar */}
      <path d="M7 12.8H17L18 18.2H6L7 12.8Z" fill={`url(#${collarId})`} stroke="#848a96" strokeWidth="0.7" />
      {/* Subtle ink band */}
      <rect x="6" y="18.2" width="12" height="2.8" fill={ink.fill} stroke={ink.isDark ? '#b8bec8' : '#2a2c32'} strokeWidth="0.65" />
      {/* Broad matte dark body */}
      <path d="M5.8 21H18.2V40H5.8V21Z" fill={`url(#${bodyId})`} stroke="#707682" strokeWidth="0.75" />
      <path d="M8.4 21.6V39.5" stroke="#e2e4e9" strokeWidth="0.75" opacity="0.24" />
    </svg>
  );
};

export const EraserBlock: React.FC<NibIconProps> = ({ className }) => {
  const uid = useId();
  const sleeveId = `${uid}-sleeve`;
  const rubId = `${uid}-rub`;
  return (
    <svg viewBox="0 0 24 40" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={rubId} x1="6.4" y1="6" x2="17.6" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--text-primary)" stopOpacity="0.92" />
          <stop offset="52%" stopColor="var(--bad)" stopOpacity="0.78" />
          <stop offset="100%" stopColor="var(--bad-strong)" stopOpacity="0.56" />
        </linearGradient>
        <linearGradient id={sleeveId} x1="5.6" y1="0" x2="18.4" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--bg-elevated)" />
          <stop offset="32%" stopColor="var(--text-muted)" stopOpacity="0.52" />
          <stop offset="72%" stopColor="var(--bg-card)" />
          <stop offset="100%" stopColor="var(--bg-main)" />
        </linearGradient>
      </defs>
      {/* Two-tone soft-corner realistic eraser tip */}
      <path
        d="M6.4 10.6C6.4 8.2 7.8 6.8 10.2 6.6L14.2 6.2C16.3 6 17.6 7.4 17.6 9.5V17.4H6.4V10.6Z"
        fill={`url(#${rubId})`}
        stroke="var(--border-strong)"
        strokeWidth="0.8"
      />
      {/* Soft cream top-bevel highlight */}
      <path
        d="M7.1 10.4C7.1 8.8 8.1 7.6 9.8 7.4L14.1 7C15.1 6.9 15.8 7.2 16.3 7.7L7.1 11.4V10.4Z"
        fill="var(--text-strong)"
        opacity="0.34"
      />
      {/* Secondary darker rubber edge facet */}
      <path
        d="M14.1 6.3L16.3 6.8C17.1 7.3 17.6 8.2 17.6 9.5V17.4H14.1V6.3Z"
        fill="currentColor"
        opacity="0.14"
      />
      {/* Chamfered dark sleeve cuff band */}
      <path
        d="M5.6 17.2L7.4 15.6H16.6L18.4 17.2V20.6H5.6V17.2Z"
        fill="var(--text-secondary)"
        fillOpacity="0.32"
        stroke="var(--border-strong)"
        strokeWidth="0.75"
        strokeLinejoin="round"
      />
      {/* Protective sleeve body */}
      <path d="M5.6 20.6H18.4V40H5.6V20.6Z" fill={`url(#${sleeveId})`} stroke="var(--border-strong)" strokeWidth="0.8" />
      {/* Accent paper-sleeve band */}
      <path d="M6.2 25.2H17.8V28.4H6.2V25.2Z" fill="var(--accent-primary)" opacity="0.28" />
      <path d="M6.2 25.2H17.8M6.2 28.4H17.8" stroke="currentColor" strokeWidth="0.6" opacity="0.4" />
      {/* Vertical sleeve ridge highlight */}
      <path d="M8.6 21.2V39.4" stroke="var(--text-strong)" strokeWidth="0.7" opacity="0.2" />
    </svg>
  );
};

/** Non-overlapping geometric shapes & L-ruler icon (zero colliding strokes). */
export const ShapesRulerIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {/* Top-left square */}
    <rect x="3" y="3" width="7.2" height="7.2" rx="1" />
    {/* Bottom-right circle (clean 2px+ gap from square) */}
    <circle cx="16.5" cy="16.5" r="4" />
    {/* Bottom-left diagonal line */}
    <path d="M3.5 20L9.5 14" />
    {/* Top-right precision L-ruler corner */}
    <path d="M14.5 3.5H20.5V9.5" strokeWidth="1.6" />
    <path d="M17.5 3.5V5.2M20.5 6.5H18.8" strokeWidth="1.3" />
  </svg>
);

/** Unmistakable portrait single-sheet PDF page icon with dog-ear fold & text lines. */
export const PdfSinglePageIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M6.25 2.75H14.5L18.25 6.5V21.25H6.25V2.75Z" />
    <path d="M14.5 2.75V6.5H18.25" />
    <path d="M9.25 11.25H15.25M9.25 14.75H15.25M9.25 18H12.75" opacity="0.7" />
  </svg>
);

/** Unmistakable side-by-side two-page PDF book spread icon with center gutter & text lines. */
export const PdfSpreadPagesIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="2.25" y="4" width="8.5" height="16" rx="1" />
    <rect x="13.25" y="4" width="8.5" height="16" rx="1" />
    <path d="M4.5 8.5H8.5M4.5 12H8.5M4.5 15.5H7.2" opacity="0.65" />
    <path d="M15.5 8.5H19.5M15.5 12H19.5M15.5 15.5H18.2" opacity="0.65" />
  </svg>
);

export const PenKindNib: React.FC<{ kind: PenKind; inkColor: string; className?: string }> = ({ kind, inkColor, className }) => {
  switch (kind) {
    case 'pencil':
      return <PencilNib inkColor={inkColor} className={className} />;
    case 'fountain':
      return <FountainNib inkColor={inkColor} className={className} />;
    case 'brush':
      return <BrushNib inkColor={inkColor} className={className} />;
    case 'ballpoint':
      return <BallpointNib inkColor={inkColor} className={className} />;
    case 'fineliner':
    default:
      return <FinelinerNib inkColor={inkColor} className={className} />;
  }
};
