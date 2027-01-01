import type { CSSProperties } from 'react';

export type IvoryEmptyIconKind =
  | 'trash'
  | 'home'
  | 'notes'
  | 'notebooks'
  | 'canvas'
  | 'folder'
  | 'links'
  | 'search';

export interface IvoryEmptyIconProps {
  size?: number;
  className?: string;
}

const DEFAULT_SIZE = 56;

function baseSvgStyle(size: number): CSSProperties {
  return {
    width: size,
    height: size,
    display: 'block',
    flexShrink: 0,
    color: 'inherit',
  };
}

/**
 * Çöp kutusu boş durumu — "Kesik Sütun" dilinden türeyen pahlanmış hazne ve
 * aktif vurgu rengini (--accent-primary) alan yüzen üst kapak şeridi.
 */
export function EmptyTrashIcon({ size = DEFAULT_SIZE, className = '' }: IvoryEmptyIconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-empty-icon ivory-empty-icon--trash ${className}`.trim()}
      style={baseSvgStyle(size)}
    >
      {/* Signature accent bar: floating chamfered lid handle */}
      <rect x="14" y="11" width="28" height="4.5" rx="1.25" fill="var(--accent-primary)" />
      <rect x="23" y="7.5" width="10" height="2" rx="1" fill="currentColor" opacity="0.45" />
      {/* Chamfered bin body */}
      <path
        d="M16.5 19.5 H34.5 L39.5 24.5 V45 A3 3 0 0 1 36.5 48 H19.5 A3 3 0 0 1 16.5 45 V19.5 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Quiet interior flutes */}
      <path
        d="M24 27.5 V40.5 M32 27.5 V40.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.45"
      />
    </svg>
  );
}

/**
 * Başlangıç / Son çalışmalar boş durumu — pahlanmış çalışma sayfası çatısı
 * ve üst vurgu şeridi.
 */
export function EmptyHomeIcon({ size = DEFAULT_SIZE, className = '' }: IvoryEmptyIconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-empty-icon ivory-empty-icon--home ${className}`.trim()}
      style={baseSvgStyle(size)}
    >
      {/* Signature accent bar: floating lintel above the frame */}
      <rect x="16" y="10" width="24" height="4.5" rx="1.25" fill="var(--accent-primary)" />
      {/* Chamfered workspace frame */}
      <path
        d="M11 19 H38.5 L45 25.5 V44 A3 3 0 0 1 42 47 H14 A3 3 0 0 1 11 44 V19 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Editorial inner grid */}
      <path
        d="M18 28 H31 M18 34 H38 M18 40 H27"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.45"
      />
    </svg>
  );
}

/**
 * Notlar boş durumu — doğrudan IvoryLogo monogramının genişletilmiş pahlı yaprağı.
 */
export function EmptyNotesIcon({ size = DEFAULT_SIZE, className = '' }: IvoryEmptyIconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-empty-icon ivory-empty-icon--notes ${className}`.trim()}
      style={baseSvgStyle(size)}
    >
      {/* Signature accent bar */}
      <rect x="15" y="9" width="21" height="4.5" rx="1.25" fill="var(--accent-primary)" />
      {/* Chamfered sheet */}
      <path
        d="M15 17.5 H33.5 L41 25 V44 A3 3 0 0 1 38 47 H18 A3 3 0 0 1 15 44 V17.5 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Quiet ruled lines */}
      <path
        d="M21 29.5 H35 M21 35 H35 M21 40.5 H30"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.45"
      />
    </svg>
  );
}

/**
 * Defterler boş durumu — sırt çizgili pahlanmış defter kapağı ve üst vurgu ayracı.
 */
export function EmptyNotebooksIcon({ size = DEFAULT_SIZE, className = '' }: IvoryEmptyIconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-empty-icon ivory-empty-icon--notebooks ${className}`.trim()}
      style={baseSvgStyle(size)}
    >
      {/* Signature accent bar: top bookmark ribbon */}
      <rect x="28" y="8" width="9" height="5" rx="1.25" fill="var(--accent-primary)" />
      {/* Chamfered notebook cover */}
      <path
        d="M13 15 H37 L43 21 V45 A3 3 0 0 1 40 48 H16 A3 3 0 0 1 13 45 V15 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Spine divider */}
      <path
        d="M21 15 V48"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.55"
      />
      {/* Belly band rule */}
      <path
        d="M26 30 H37 M26 35 H34"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.4"
      />
    </svg>
  );
}

/**
 * Tuval boş durumu — geniş pahlanmış çizim yüzeyi, sakin eğri ve vurgu şeridi.
 */
export function EmptyCanvasIcon({ size = DEFAULT_SIZE, className = '' }: IvoryEmptyIconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-empty-icon ivory-empty-icon--canvas ${className}`.trim()}
      style={baseSvgStyle(size)}
    >
      {/* Signature accent bar */}
      <rect x="11" y="10" width="18" height="4.5" rx="1.25" fill="var(--accent-primary)" />
      {/* Chamfered canvas board */}
      <path
        d="M8.5 18 H41.5 L47.5 24 V43 A3 3 0 0 1 44.5 46 H11.5 A3 3 0 0 1 8.5 43 V18 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Calm expressive stroke */}
      <path
        d="M15.5 36.5 C20.5 27.5, 25.5 27.5, 28.5 32.5 C31.5 37.5, 35.5 36.5, 40.5 29"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.5"
      />
    </svg>
  );
}

/**
 * Klasör boş durumu — pahlanmış gövde ve vurgu rengini alan üst sekme çubuğu.
 */
export function EmptyFolderIcon({ size = DEFAULT_SIZE, className = '' }: IvoryEmptyIconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-empty-icon ivory-empty-icon--folder ${className}`.trim()}
      style={baseSvgStyle(size)}
    >
      {/* Signature accent bar: folder index tab */}
      <rect x="9" y="11" width="19" height="4.5" rx="1.25" fill="var(--accent-primary)" />
      {/* Chamfered folder body */}
      <path
        d="M9 19 H40.5 L47 25.5 V43 A3 3 0 0 1 44 46 H12 A3 3 0 0 1 9 43 V19 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Inner divider notch */}
      <path
        d="M16 32.5 H32"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.4"
      />
    </svg>
  );
}

/**
 * Bağlantılar / Zihin ağı boş durumu — pahlanmış iki düğüm ve onları bağlayan
 * vurgu köprü çizgisi.
 */
export function EmptyLinksIcon({ size = DEFAULT_SIZE, className = '' }: IvoryEmptyIconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-empty-icon ivory-empty-icon--links ${className}`.trim()}
      style={baseSvgStyle(size)}
    >
      {/* Signature accent bar: keystone connector above bridge */}
      <rect x="22" y="11" width="12" height="4.5" rx="1.25" fill="var(--accent-primary)" />
      {/* Left chamfered node */}
      <path
        d="M9 24 H19 L23 28 V40 A2.5 2.5 0 0 1 20.5 42.5 H11.5 A2.5 2.5 0 0 1 9 40 V24 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Right chamfered node */}
      <path
        d="M33 20 H43 L47 24 V36 A2.5 2.5 0 0 1 44.5 38.5 H35.5 A2.5 2.5 0 0 1 33 36 V20 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Connecting link line */}
      <path
        d="M23 32 L33 29"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.55"
      />
    </svg>
  );
}

/**
 * Arama boş durumu — pahlanmış büyüteç çerçevesi, sakin sap ve iç vurgu şeridi.
 */
export function EmptySearchIcon({ size = DEFAULT_SIZE, className = '' }: IvoryEmptyIconProps) {
  return (
    <svg
      viewBox="0 0 56 56"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-empty-icon ivory-empty-icon--search ${className}`.trim()}
      style={baseSvgStyle(size)}
    >
      {/* Signature accent bar: quiet index mark inside lens */}
      <rect x="17" y="21" width="13" height="4" rx="1.25" fill="var(--accent-primary)" />
      {/* Chamfered lens frame */}
      <path
        d="M11 11 H29.5 L37 18.5 V34 A3 3 0 0 1 34 37 H14 A3 3 0 0 1 11 34 V11 Z"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Secondary text hint line */}
      <path
        d="M17 29.5 H26"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.45"
      />
      {/* Crisp handle */}
      <path
        d="M36.5 36.5 L45.5 45.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

const EMPTY_ICON_MAP = {
  trash: EmptyTrashIcon,
  home: EmptyHomeIcon,
  notes: EmptyNotesIcon,
  notebooks: EmptyNotebooksIcon,
  canvas: EmptyCanvasIcon,
  folder: EmptyFolderIcon,
  links: EmptyLinksIcon,
  search: EmptySearchIcon,
} as const;

export function IvoryEmptyIcon({
  kind,
  size = DEFAULT_SIZE,
  className = '',
}: { kind: IvoryEmptyIconKind } & IvoryEmptyIconProps) {
  const Icon = EMPTY_ICON_MAP[kind];
  return <Icon size={size} className={className} />;
}
