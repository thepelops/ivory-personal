import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  CreditCard,
  Database,
  Download,
  FilePenLine,
  FolderOpen,
  HardDrive,
  Info,
  Lock,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import type { AppSettings } from '../types/note';
import type { CurrencyCode, FxRatesCache, PaymentPreferences } from '../types/payment';
import { getFontOption } from '../utils/fonts';
import { setRecordStudyTime, useStudyStats } from '../utils/studyStats';
import {
  ACCENT_PRESETS,
  getAccentPreset,
  getThemePreference,
  resolveColorMode,
  setAccentPreset,
  setThemePreference,
  type AccentPresetId,
  type ThemePreference,
} from '../utils/themeMode';
import {
  checkAppUpdate,
  downloadAndInstallUpdate,
  formatUpdateBytesMb,
  getAutoCheckUpdates,
  isAndroidRuntime,
  isTauriRuntime,
  openReleaseUrl,
  parseUpdateNoteItems,
  setAutoCheckUpdates,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from '../utils/appUpdater';
import { PersonalSelect } from '../components/PersonalSelect';
import { PersonalDialog } from './PersonalDialogs';
import { FormSection } from './ui/Primitives';
import './settings-modal.css';

const FontPicker = lazy(() => import('../components/FontPicker').then(m => ({ default: m.FontPicker })));

/* ------------------------------------------------------------------ */
/* Kategoriler (5 dengeli sekme)                                       */
/* ------------------------------------------------------------------ */

/**
 * `'storage'` ve `'sync'` kimlikleri geriye dönük uyumluluk için tutulur ve
 * birleşik `'data'` ("Veri ve Eşitleme") sekmesine yönlendirilir.
 */
export type SettingsTab = 'window' | 'editor' | 'payments' | 'data' | 'storage' | 'sync' | 'about';

type ActiveSettingsTab = 'window' | 'editor' | 'payments' | 'data' | 'about';

interface SettingsTabDef {
  id: ActiveSettingsTab;
  label: string;
  desc: string;
  icon: LucideIcon;
}

const SETTINGS_TABS: readonly SettingsTabDef[] = [
  { id: 'window', label: 'Görünüm ve Genel', desc: 'Tema, vurgu rengi, pencere ve davranış tercihleri', icon: Palette },
  { id: 'editor', label: 'Editör ve Defter', desc: 'Yazı alanı, otomatik kayıt ve yazı tipi ayarları', icon: FilePenLine },
  { id: 'payments', label: 'Ödemeler', desc: 'Para birimi, hatırlatmalar ve döviz kurları', icon: CreditCard },
  { id: 'data', label: 'Veri ve Eşitleme', desc: 'Depolama, yedekleme, klasör ve Wi-Fi eşitleme', icon: Database },
  { id: 'about', label: 'Hakkında', desc: 'Sürüm bilgisi, güncellemeler ve veri gizliliği', icon: Info },
];

function normalizeTab(tab: SettingsTab): ActiveSettingsTab {
  if (tab === 'storage' || tab === 'sync') return 'data';
  return SETTINGS_TABS.some(item => item.id === tab) ? (tab as ActiveSettingsTab) : 'window';
}

export interface StorageSummary {
  workspaceName: string;
  isInternalVault: boolean;
  folderName?: string | null;
  counts: {
    notes: number;
    canvases: number;
    notebooks: number;
    pdfs: number;
    folders: number;
    tasks: number;
    paymentPlans: number;
    paymentEntries: number;
    trashed: number;
  };
  assetCount: number;
  assetBytes: number;
  pendingSyncCount: number;
  lastBackupAt: number | null;
}

/* ------------------------------------------------------------------ */
/* Biçimlendirme yardımcıları                                           */
/* ------------------------------------------------------------------ */

const FX_SOURCE_LABELS: Record<FxRatesCache['source'], string> = {
  auto: 'otomatik',
  manual: 'manuel',
  fallback: 'varsayılan',
};

const numberTr = new Intl.NumberFormat('tr-TR');

function formatCountTr(value: number): string {
  return numberTr.format(Number.isFinite(value) ? value : 0);
}

function formatRateTr(value: number): string {
  return value.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

function formatBytesTr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} GB`;
}

function formatDateTimeTr(ts: number | null): string {
  if (!ts || !Number.isFinite(ts)) return 'Henüz yok';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return 'Henüz yok';
  }
}

/* ------------------------------------------------------------------ */
/* WCAG kontrast denetimi (vurgu düğmesi zemini ↔ --on-accent yazısı)  */
/* ------------------------------------------------------------------ */

function parseHexColor(value: string): [number, number, number] | null {
  const raw = value.trim().replace(/^#/, '');
  const full = raw.length === 3 ? raw.split('').map(ch => ch + ch).join('') : raw;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: string, b: string): number | null {
  const ca = parseHexColor(a);
  const cb = parseHexColor(b);
  if (!ca || !cb) return null;
  const la = relativeLuminance(ca);
  const lb = relativeLuminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Tema tokenından (`theme-tokens.css`) okunur; renk kodu bileşende sabitlenmez. */
function readOnAccentToken(): string | null {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return null;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--on-accent').trim();
  return parseHexColor(raw) ? raw : null;
}

function describeContrast(ratio: number): { text: string; pass: boolean } {
  const formatted = ratio.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (ratio >= 7) return { text: `${formatted}:1 · AAA`, pass: true };
  if (ratio >= 4.5) return { text: `${formatted}:1 · AA`, pass: true };
  return { text: `${formatted}:1 · AA altında`, pass: false };
}

/* ------------------------------------------------------------------ */
/* Keskin Mini SVG Tema Önizlemeleri (Notlar arayüzünü temsil eder)    */
/* ------------------------------------------------------------------ */

interface ThemePalette {
  bgMain: string;
  bgSidebar: string;
  bgBar: string;
  border: string;
  heading: string;
  line: string;
  lineSoft: string;
  chipBg: string;
  accent: string;
  accentSoft: string;
}

function NoteEditorMiniScene({ palette }: { palette: ThemePalette }) {
  return (
    <g>
      {/* Ana yüzey */}
      <rect x="0" y="0" width="120" height="76" fill={palette.bgMain} />

      {/* Sol kenar menüsü (Notlar listesi) */}
      <rect x="0" y="0" width="32" height="76" fill={palette.bgSidebar} />
      <line x1="32" y1="0" x2="32" y2="76" stroke={palette.border} strokeWidth="1" />

      {/* Kenar menü başlık satırı */}
      <rect x="6" y="7" width="14" height="3" rx="1.5" fill={palette.line} />
      <circle cx="25.5" cy="8.5" r="2" fill={palette.accent} />

      {/* Kenar menü öğeleri (aktif öğe vurgu rengiyle) */}
      <rect x="4" y="16" width="24" height="9" rx="2" fill={palette.accentSoft} />
      <rect x="4" y="16" width="2" height="9" rx="1" fill={palette.accent} />
      <rect x="9" y="19.5" width="15" height="2" rx="1" fill={palette.heading} />

      <rect x="9" y="30" width="16" height="2" rx="1" fill={palette.line} />
      <rect x="9" y="38" width="12" height="2" rx="1" fill={palette.lineSoft} />
      <rect x="9" y="46" width="17" height="2" rx="1" fill={palette.lineSoft} />
      <rect x="9" y="54" width="11" height="2" rx="1" fill={palette.lineSoft} />

      {/* Üst araç şeridi */}
      <rect x="32.5" y="0" width="87.5" height="13" fill={palette.bgBar} />
      <line x1="32" y1="13" x2="120" y2="13" stroke={palette.border} strokeWidth="1" />
      <rect x="39" y="5" width="10" height="3" rx="1" fill={palette.lineSoft} />
      <rect x="52" y="5" width="7" height="3" rx="1" fill={palette.lineSoft} />
      <rect x="62" y="5" width="7" height="3" rx="1" fill={palette.lineSoft} />
      <rect x="98" y="4.5" width="15" height="4" rx="2" fill={palette.accentSoft} />
      <circle cx="110" cy="6.5" r="1.5" fill={palette.accent} />

      {/* Editör tipografik başlık ve metin satırları */}
      <rect x="42" y="22" width="44" height="4.5" rx="1.5" fill={palette.heading} />
      <rect x="42" y="31" width="64" height="2.2" rx="1" fill={palette.line} />
      <rect x="42" y="37" width="56" height="2.2" rx="1" fill={palette.lineSoft} />
      <rect x="42" y="43" width="61" height="2.2" rx="1" fill={palette.lineSoft} />

      {/* Küçük onay satırı / vurgu noktası */}
      <rect x="42" y="52" width="5" height="5" rx="1.5" fill={palette.accent} />
      <rect x="51" y="53.5" width="38" height="2.2" rx="1" fill={palette.line} />

      {/* Alt meta etiketi */}
      <rect x="42" y="62" width="22" height="5" rx="2.5" fill={palette.chipBg} stroke={palette.border} strokeWidth="0.75" />
      <rect x="68" y="63.5" width="18" height="2" rx="1" fill={palette.lineSoft} />
    </g>
  );
}

function ThemePreviewSvg({
  mode,
  accentLight,
  accentDark,
}: {
  mode: ThemePreference;
  accentLight: string;
  accentDark: string;
}) {
  const uid = useId().replace(/:/g, '');
  const lightClipId = `${uid}-light`;
  const darkClipId = `${uid}-dark`;

  const lightPalette: ThemePalette = {
    bgMain: '#f5f2ec',
    bgSidebar: '#eeebe3',
    bgBar: '#faf8f4',
    border: 'rgba(28, 26, 34, 0.14)',
    heading: '#1c1a22',
    line: '#8e8896',
    lineSoft: '#c5bfb5',
    chipBg: '#faf8f4',
    accent: accentLight,
    accentSoft: `${accentLight}24`,
  };

  const darkPalette: ThemePalette = {
    bgMain: '#09090b',
    bgSidebar: '#101014',
    bgBar: '#111115',
    border: 'rgba(255, 255, 255, 0.12)',
    heading: '#f2eee7',
    line: '#857e92',
    lineSoft: '#3a3642',
    chipBg: '#15151a',
    accent: accentDark,
    accentSoft: `${accentDark}2e`,
  };

  return (
    <span className="personal-theme-svg-frame" aria-hidden="true">
      <svg
        className="personal-theme-svg"
        viewBox="0 0 120 76"
        preserveAspectRatio="xMidYMid slice"
        shapeRendering="geometricPrecision"
      >
        {mode === 'system' ? (
          <>
            <defs>
              <clipPath id={lightClipId}>
                <rect x="0" y="0" width="60" height="76" />
              </clipPath>
              <clipPath id={darkClipId}>
                <rect x="60" y="0" width="60" height="76" />
              </clipPath>
            </defs>
            <g clipPath={`url(#${lightClipId})`}>
              <NoteEditorMiniScene palette={lightPalette} />
            </g>
            <g clipPath={`url(#${darkClipId})`}>
              <NoteEditorMiniScene palette={darkPalette} />
            </g>
            <line x1="60" y1="0" x2="60" y2="76" stroke="rgba(128,124,136,0.55)" strokeWidth="1" />
          </>
        ) : (
          <NoteEditorMiniScene palette={mode === 'light' ? lightPalette : darkPalette} />
        )}
      </svg>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Görünüm alanı (mobil ↔ masaüstü)                                    */
/* ------------------------------------------------------------------ */

const MOBILE_QUERY = '(max-width: 767px)';
const COARSE_POINTER_QUERY = '(pointer: coarse)';

function subscribeMobileQuery(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function getMobileQuerySnapshot(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(MOBILE_QUERY).matches);
}

function subscribeCoarsePointer(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const mq = window.matchMedia(COARSE_POINTER_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function getCoarsePointerSnapshot(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(COARSE_POINTER_QUERY).matches);
}

/* ------------------------------------------------------------------ */
/* Küçük yapı taşları                                                   */
/* ------------------------------------------------------------------ */

function CompactSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`personal-switch${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="personal-switch-thumb" aria-hidden="true" />
    </button>
  );
}

function SettingRow({
  title,
  hint,
  stacked = false,
  children,
}: {
  title: ReactNode;
  hint?: ReactNode;
  stacked?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`personal-settings-row${stacked ? ' is-stacked' : ''}`}>
      <span className="personal-settings-row-copy">
        <strong>{title}</strong>
        {hint && <small>{hint}</small>}
      </span>
      {children && <div className="personal-settings-row-control">{children}</div>}
    </div>
  );
}

function SwitchRow({
  title,
  hint,
  checked,
  onChange,
  disabled,
}: {
  title: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <SettingRow title={title} hint={hint}>
      <CompactSwitch checked={checked} onChange={onChange} ariaLabel={title} disabled={disabled} />
    </SettingRow>
  );
}

function Metric({ label, detail, value }: { label: string; detail?: ReactNode; value: ReactNode }) {
  return (
    <div className="personal-settings-metric">
      <dt>
        {label}
        {detail && <small className="tabular-nums">{detail}</small>}
      </dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bileşen                                                              */
/* ------------------------------------------------------------------ */

export interface SettingsModalProps {
  initialTab: SettingsTab;
  onClose: () => void;
  isDesktopWindow: boolean;
  workspaceName: string;
  isInternalVault: boolean;
  folderName: string | null;
  hasExternalFolder: boolean;
  busy: boolean;
  windowPrefs: { startMaximized: boolean; alwaysOnTop: boolean };
  onUpdateWindowPrefs: (patch: Partial<{ startMaximized: boolean; alwaysOnTop: boolean }>) => void;
  autoSaveMinutes: number;
  onUpdateAutoSaveMinutes: (minutes: number) => void;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  lanAutoSync: boolean;
  onToggleLanAutoSync: (value: boolean) => void;
  onOpenLanSync: () => void;
  onAttachFolder: () => void;
  onOpenFolder: () => void;
  onDetachFolder: () => void;
  onBackupDownload: () => void;
  onRestoreBackup: () => void;
  onImportLegacy: () => void;
  onOptimizeNotes: () => void;
  optimizeSummary: string;
  paymentPrefs: PaymentPreferences;
  onUpdatePaymentPrefs: (next: PaymentPreferences) => void;
  onRequestEnablePaymentNotifications: () => void;
  onSendTestNotification: () => void;
  fxRates: FxRatesCache;
  fxRefreshing: boolean;
  onRefreshFxRates: () => void;
  manualFxDraft: { USD: string; EUR: string; GBP: string };
  onChangeManualFxDraft: (next: { USD: string; EUR: string; GBP: string }) => void;
  onSaveManualFxRates: () => void;
  storageSummary?: StorageSummary;
  onExportPaymentsText?: (format: 'md' | 'txt') => void;
}

export function SettingsModal({
  initialTab,
  onClose,
  isDesktopWindow,
  workspaceName,
  isInternalVault,
  folderName,
  hasExternalFolder,
  busy,
  windowPrefs,
  onUpdateWindowPrefs,
  autoSaveMinutes,
  onUpdateAutoSaveMinutes,
  settings,
  onUpdateSettings,
  lanAutoSync,
  onToggleLanAutoSync,
  onOpenLanSync,
  onAttachFolder,
  onOpenFolder,
  onDetachFolder,
  onBackupDownload,
  onRestoreBackup,
  onImportLegacy,
  onOptimizeNotes,
  optimizeSummary,
  paymentPrefs,
  onUpdatePaymentPrefs,
  onRequestEnablePaymentNotifications,
  onSendTestNotification,
  fxRates,
  fxRefreshing,
  onRefreshFxRates,
  manualFxDraft,
  onChangeManualFxDraft,
  onSaveManualFxRates,
  storageSummary,
  onExportPaymentsText,
}: SettingsModalProps) {
  const [tab, setTab] = useState<ActiveSettingsTab>(() => normalizeTab(initialTab));
  const isMobile = useSyncExternalStore(subscribeMobileQuery, getMobileQuerySnapshot, () => false);
  // Mobilde liste → detay akışı. Varsayılan dışı bir sekmeyle açılırsa doğrudan detaya iner.
  const [mobileDetail, setMobileDetail] = useState<boolean>(() => normalizeTab(initialTab) !== 'window');
  const showNav = !isMobile || !mobileDetail;
  const showPane = !isMobile || mobileDetail;

  const baseId = useId();
  const tabId = (id: ActiveSettingsTab) => `${baseId}-tab-${id}`;
  const paneId = `${baseId}-pane`;
  const navItemRefs = useRef<Partial<Record<ActiveSettingsTab, HTMLButtonElement | null>>>({});
  const backRef = useRef<HTMLButtonElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const focusIntent = useRef<'back' | 'nav' | null>(null);

  useEffect(() => {
    const intent = focusIntent.current;
    focusIntent.current = null;
    if (intent === 'back') backRef.current?.focus();
    else if (intent === 'nav') navItemRefs.current[tab]?.focus();
  }, [mobileDetail, isMobile, tab]);

  useEffect(() => {
    paneRef.current?.scrollTo?.({ top: 0 });
  }, [tab, mobileDetail]);

  const openTab = (id: ActiveSettingsTab) => {
    setTab(id);
    if (isMobile) {
      focusIntent.current = 'back';
      setMobileDetail(true);
    }
  };

  const backToList = () => {
    focusIntent.current = 'nav';
    setMobileDetail(false);
  };

  const onNavKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (isMobile) return;
    const idx = SETTINGS_TABS.findIndex(item => item.id === tab);
    let next = -1;
    if (e.key === 'ArrowDown') next = (idx + 1) % SETTINGS_TABS.length;
    else if (e.key === 'ArrowUp') next = (idx - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = SETTINGS_TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const nextId = SETTINGS_TABS[next].id;
    focusIntent.current = 'nav';
    setTab(nextId);
  };

  /* --- Tema ve vurgu --- */
  const studyStats = useStudyStats();
  const [themePref, setThemePrefState] = useState<ThemePreference>(() => getThemePreference());
  const [resolvedMode, setResolvedMode] = useState<'light' | 'dark'>(() => resolveColorMode(getThemePreference()));
  const [accentPreset, setAccentPresetState] = useState<AccentPresetId>(() => getAccentPreset());

  useEffect(() => {
    const onThemeChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ resolved?: 'light' | 'dark' }>).detail;
      if (detail?.resolved === 'light' || detail?.resolved === 'dark') {
        setResolvedMode(detail.resolved);
      } else {
        setResolvedMode(resolveColorMode(getThemePreference()));
      }
    };
    const onAccentChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ preset?: AccentPresetId }>).detail;
      if (detail?.preset) setAccentPresetState(detail.preset);
    };
    window.addEventListener('ivory:theme-mode-changed', onThemeChanged);
    window.addEventListener('ivory:accent-preset-changed', onAccentChanged);
    return () => {
      window.removeEventListener('ivory:theme-mode-changed', onThemeChanged);
      window.removeEventListener('ivory:accent-preset-changed', onAccentChanged);
    };
  }, []);

  const isCoarsePointer = useSyncExternalStore(
    subscribeCoarsePointer,
    getCoarsePointerSnapshot,
    () => false
  );

  /* --- Güncellemeler --- */
  const [autoCheckUpdates, setAutoCheckUpdatesState] = useState<boolean>(() => getAutoCheckUpdates());
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string>('');
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [updateNeedsInstallOnly, setUpdateNeedsInstallOnly] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [appVersion, setAppVersion] = useState<string>('');

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void import('@tauri-apps/api/app')
      .then(({ getVersion }) => getVersion())
      .then(v => setAppVersion(v))
      .catch(() => undefined);
  }, []);

  const handleCheckUpdates = async () => {
    setUpdateChecking(true);
    setUpdateStatus('');
    setUpdateProgress(null);
    setUpdateNeedsInstallOnly(false);
    try {
      const result = await checkAppUpdate();
      setUpdateInfo(result);
      setAppVersion(result.currentVersion);
      if (result.updateAvailable) {
        setUpdateStatus(`Yeni sürüm hazır: v${result.latestVersion}`);
      } else {
        setUpdateStatus(`Güncel sürümü kullanıyorsun (v${result.currentVersion}).`);
      }
    } catch (e) {
      setUpdateStatus(e instanceof Error ? e.message : 'Güncelleme kontrol edilemedi.');
    } finally {
      setUpdateChecking(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    setUpdateInstalling(true);
    setUpdateProgress(null);
    setUpdateStatus(updateNeedsInstallOnly ? 'Güncelleme uygulanıyor…' : 'Bağlantı kuruluyor…');
    try {
      const res = await downloadAndInstallUpdate(
        updateInfo,
        evt => {
          setUpdateProgress(evt);
          setUpdateStatus(evt.message);
        },
        { installOnly: updateNeedsInstallOnly },
      );
      if (res.ok) {
        setUpdateNeedsInstallOnly(false);
        setUpdateStatus(
          res.openedBrowser
            ? 'Tarayıcı açıldı. İndirilen APK dosyasını açıp güncelleyebilirsin.'
            : res.message ||
              (res.restarted
                ? 'Güncelleme uygulanıyor, uygulama yeniden başlatılıyor…'
                : res.downloadedPath
                  ? `Doğrulandı ve indirildi: ${res.downloadedPath}`
                  : 'Güncelleme uygulandı.')
        );
      } else {
        setUpdateNeedsInstallOnly(Boolean(res.needsPermission));
        setUpdateStatus(res.error || 'Güncelleme başlatılamadı.');
      }
    } catch (e) {
      setUpdateNeedsInstallOnly(false);
      setUpdateStatus(e instanceof Error ? e.message : 'Güncelleme indirilemedi.');
    } finally {
      setUpdateInstalling(false);
    }
  };

  /* --- Türetilmiş değerler --- */
  const activeMeta = SETTINGS_TABS.find(item => item.id === tab) || SETTINGS_TABS[0];
  const activeAccent = ACCENT_PRESETS.find(preset => preset.id === accentPreset) ?? ACCENT_PRESETS[0];
  const onAccentInk = useMemo(() => {
    void resolvedMode;
    void accentPreset;
    return readOnAccentToken();
  }, [resolvedMode, accentPreset]);
  const swatchFor = (preset: (typeof ACCENT_PRESETS)[number]) =>
    resolvedMode === 'light' ? preset.swatchLight : preset.swatchDark;
  const contrastFor = (preset: (typeof ACCENT_PRESETS)[number]) => {
    if (!onAccentInk) return null;
    const ratio = contrastRatio(swatchFor(preset), onAccentInk);
    return ratio === null ? null : describeContrast(ratio);
  };
  const activeContrast = contrastFor(activeAccent);

  const summaryWorkspaceName = storageSummary?.workspaceName ?? workspaceName;
  const summaryIsInternal = storageSummary?.isInternalVault ?? isInternalVault;
  const summaryLocation = summaryIsInternal
    ? 'Cihaz içi kasa'
    : storageSummary?.folderName || folderName || 'Bağlı klasör';
  const isTauri = isTauriRuntime();
  const platformLabel = isAndroidRuntime() ? 'Android' : isTauri ? 'Masaüstü' : 'Tarayıcı';

  /* ---------------------------------------------------------------- */
  /* 5 Sekme içeriği                                                    */
  /* ---------------------------------------------------------------- */

  const renderGeneral = () => (
    <>
      <FormSection title="Tema" description="Mora koyu, Fildişi açık temadır. Sistem seçeneği cihaz ayarını izler.">
        <div className="personal-appearance-grid" role="group" aria-label="Tema seçimi">
          {([
            { id: 'system', label: 'Sistem', sub: 'Otomatik' },
            { id: 'light', label: 'Açık', sub: 'Fildişi' },
            { id: 'dark', label: 'Koyu', sub: 'Mora' },
          ] as const).map(opt => {
            const active = themePref === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-label={opt.label}
                aria-pressed={active}
                className={`personal-appearance-card${active ? ' is-active' : ''}`}
                onClick={() => {
                  setThemePrefState(opt.id);
                  setResolvedMode(setThemePreference(opt.id));
                }}
              >
                <ThemePreviewSvg
                  mode={opt.id}
                  accentLight={activeAccent.swatchLight}
                  accentDark={activeAccent.swatchDark}
                />
                <span className="personal-appearance-card-label">
                  <span>
                    {opt.label}
                    <span className="personal-appearance-card-sub"> · {opt.sub}</span>
                  </span>
                  {active && (
                    <span className="personal-theme-check" aria-hidden="true">
                      <Check size={11} strokeWidth={2.5} />
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </FormSection>

      <FormSection
        title="Vurgu rengi"
        description={
          <>
            Seçili: <span className="personal-accent-current">{activeAccent.label}</span>
            {activeContrast && (
              <>
                {' '}
                <span
                  className={`personal-settings-contrast tabular-nums ${activeContrast.pass ? 'is-pass' : 'is-fail'}`}
                  title="Düğme zemini ile üzerindeki yazı arasındaki WCAG kontrast oranı"
                >
                  Kontrast {activeContrast.text}
                </span>
              </>
            )}
          </>
        }
      >
        <div className="personal-accent-strip" role="group" aria-label="Vurgu rengi seçimi">
          {ACCENT_PRESETS.map(preset => {
            const active = accentPreset === preset.id;
            const contrast = contrastFor(preset);
            const label = contrast ? `${preset.label} · kontrast ${contrast.text}` : preset.label;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                aria-label={label}
                title={label}
                className={`personal-accent-swatch${active ? ' is-active' : ''}`}
                style={{ backgroundColor: swatchFor(preset) }}
                onClick={() => {
                  setAccentPresetState(preset.id);
                  setAccentPreset(preset.id);
                }}
              >
                {active && <Check size={14} className="personal-accent-check" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </FormSection>

      {isDesktopWindow && (
        <FormSection title="Pencere">
          <div className="personal-settings-rows">
            <SwitchRow
              title="Başlangıçta ekranı kapla"
              hint="Uygulama her açıldığında pencereyi tam ekran boyutunda başlatır."
              checked={windowPrefs.startMaximized}
              onChange={val => onUpdateWindowPrefs({ startMaximized: val })}
            />
            <SwitchRow
              title="Pencere her zaman üstte"
              hint="Diğer uygulamaların üzerinde kalarak hızlı not almayı kolaylaştırır."
              checked={windowPrefs.alwaysOnTop}
              onChange={val => onUpdateWindowPrefs({ alwaysOnTop: val })}
            />
          </div>
        </FormSection>
      )}

      <FormSection title="Davranış">
        <div className="personal-settings-rows">
          <SwitchRow
            title="Arayüz sesleri"
            hint="Sayfa çevirme ve dokunma sesleri."
            checked={Boolean(settings.uiSoundsEnabled)}
            onChange={val => onUpdateSettings({ ...settings, uiSoundsEnabled: val })}
          />
          <SwitchRow
            title="Çalışma süremi takip et"
            hint="Haftalık odak süresini Profil’de gösterir."
            checked={studyStats.recordStudyTime}
            onChange={val => setRecordStudyTime(val)}
          />
        </div>
      </FormSection>
    </>
  );

  const renderEditor = () => (
    <>
      <FormSection title="Yazı alanı ve kayıt">
        <div className="personal-settings-rows">
          <SwitchRow
            title="Geniş yazı alanı"
            hint="Notları ekranda daha geniş gösterir."
            checked={settings.fullWidthEditor}
            onChange={val => onUpdateSettings({ ...settings, fullWidthEditor: val })}
          />
          <SettingRow
            title="Otomatik kayıt"
            hint={isCoarsePointer ? 'Değişiklikler kendiliğinden kaydedilir.' : 'İstediğin an Ctrl+S ile de kaydedebilirsin.'}
          >
            <PersonalSelect
              ariaLabel="Otomatik kayıt sıklığı"
              className="personal-setting-select"
              value={String(autoSaveMinutes)}
              onChange={val => onUpdateAutoSaveMinutes(Number(val))}
              options={[
                { value: '2', label: '2 dakika' },
                { value: '5', label: '5 dakika' },
                { value: '10', label: '10 dakika' },
                { value: '15', label: '15 dakika' },
              ]}
            />
          </SettingRow>
        </div>
      </FormSection>

      <FormSection
        title="Varsayılan yazı tipi"
        description={<>Yeni notlar bu yazı tipiyle açılır. Şu an: <strong>{getFontOption(settings.defaultFont).label}</strong></>}
      >
        <div className="personal-settings-font-box">
          <Suspense fallback={<div className="personal-settings-loading">Yazı tipleri yükleniyor…</div>}>
            <FontPicker
              value={settings.defaultFont}
              onChange={defaultFont => onUpdateSettings({ ...settings, defaultFont })}
            />
          </Suspense>
        </div>
      </FormSection>

      <FormSection title="Defter ve kâğıt varsayılanları">
        <p className="personal-settings-info-note">
          Her defter kendi kapak rengini, kâğıt dokusunu (düz, çizgili, kareli, noktalı) ve sayfa düzenini bağımsız saklar.
          Yeni defter oluştururken veya açık defterin araç çubuğundan dilediğin an değiştirebilirsin.
        </p>
      </FormSection>
    </>
  );

  const renderPayments = () => (
    <>
      <FormSection title="Tercihler">
        <div className="personal-settings-rows">
          <SettingRow title="Para birimi" hint="Toplam tutarlar bu birimde görünür.">
            <PersonalSelect
              ariaLabel="Para birimi"
              className="personal-setting-select"
              value={paymentPrefs.defaultCurrency}
              onChange={val => onUpdatePaymentPrefs({ ...paymentPrefs, defaultCurrency: val as CurrencyCode })}
              options={[
                { value: 'TRY', label: 'TRY (₺)' },
                { value: 'USD', label: 'USD ($)' },
                { value: 'EUR', label: 'EUR (€)' },
                { value: 'GBP', label: 'GBP (£)' },
              ]}
            />
          </SettingRow>
          <SettingRow title="Hatırlatma zamanı" hint="Ödeme gününden kaç gün önce hatırlatılsın?">
            <PersonalSelect
              ariaLabel="Hatırlatma zamanı"
              className="personal-setting-select"
              value={String(paymentPrefs.defaultReminderDays)}
              onChange={val => onUpdatePaymentPrefs({ ...paymentPrefs, defaultReminderDays: Number(val) })}
              options={[
                { value: '1', label: '1 gün önce' },
                { value: '3', label: '3 gün önce' },
                { value: '7', label: '7 gün önce' },
                { value: '14', label: '14 gün önce' },
              ]}
            />
          </SettingRow>
        </div>
      </FormSection>

      <FormSection title="Bildirimler ve otomasyon">
        <div className="personal-settings-rows">
          <SwitchRow
            title="Ödeme bildirimleri"
            hint="Yaklaşan ödemeleri bildirimle hatırlatır."
            checked={paymentPrefs.notificationsEnabled}
            onChange={val => {
              if (!val) onUpdatePaymentPrefs({ ...paymentPrefs, notificationsEnabled: false });
              else onRequestEnablePaymentNotifications();
            }}
          />
          <SettingRow title="Test bildirimi" hint="Bildirimlerin bu cihazda göründüğünü doğrular.">
            <div className="personal-settings-actions">
              <button type="button" onClick={onSendTestNotification}>
                <Bell size={14} aria-hidden="true" />
                Test bildirimi
              </button>
            </div>
          </SettingRow>
          <SwitchRow
            title="Marka simgeleri"
            hint="Abonelik eklerken simgeyi otomatik bulur."
            checked={paymentPrefs.autoFetchLogos}
            onChange={val => onUpdatePaymentPrefs({ ...paymentPrefs, autoFetchLogos: val })}
          />
          <SwitchRow
            title="Otomatik döviz kuru"
            hint="Güncel USD, EUR ve GBP kurlarını çeker."
            checked={paymentPrefs.autoFetchFxRates}
            onChange={val => onUpdatePaymentPrefs({ ...paymentPrefs, autoFetchFxRates: val })}
          />
        </div>
      </FormSection>

      <FormSection
        title="Döviz kurları (TRY karşılığı)"
        description={
          <span className="tabular-nums">
            Kaynak: {FX_SOURCE_LABELS[fxRates.source]}
            {fxRates.updatedAt > 0 ? ` · ${formatDateTimeTr(fxRates.updatedAt)}` : ''}
          </span>
        }
      >
        <dl className="personal-settings-metrics">
          <Metric label="1 USD" value={`${formatRateTr(fxRates.ratesToTry.USD)} ₺`} />
          <Metric label="1 EUR" value={`${formatRateTr(fxRates.ratesToTry.EUR)} ₺`} />
          <Metric label="1 GBP" value={`${formatRateTr(fxRates.ratesToTry.GBP)} ₺`} />
        </dl>
        <div className="personal-settings-actions">
          <button type="button" disabled={fxRefreshing} onClick={onRefreshFxRates}>
            <RefreshCw size={14} className={fxRefreshing ? 'animate-spin' : undefined} aria-hidden="true" />
            {fxRefreshing ? 'Güncelleniyor…' : 'Kurları güncelle'}
          </button>
        </div>
        <SettingRow title="Manuel kur" hint="Otomatik kur kapalıyken ya da çevrimdışıyken kendi değerlerini gir." stacked>
          <div className="personal-fx-grid">
            {(['USD', 'EUR', 'GBP'] as const).map(code => (
              <label key={code}>
                <span>{code}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  aria-label={`Manuel ${code} kuru`}
                  value={manualFxDraft[code]}
                  onChange={e => onChangeManualFxDraft({ ...manualFxDraft, [code]: e.target.value })}
                />
              </label>
            ))}
            <button type="button" className="personal-btn-secondary" onClick={onSaveManualFxRates}>
              Manuel kaydet
            </button>
          </div>
        </SettingRow>
      </FormSection>

      {onExportPaymentsText && (
        <FormSection title="Dışa aktar" description="Ödeme planlarının okunabilir bir özetini indirir.">
          <div className="personal-settings-actions">
            <button type="button" disabled={busy} onClick={() => onExportPaymentsText('md')}>
              <Download size={14} aria-hidden="true" />
              Ödeme özeti (.md)
            </button>
            <button type="button" disabled={busy} onClick={() => onExportPaymentsText('txt')}>
              <Download size={14} aria-hidden="true" />
              Düz metin (.txt)
            </button>
          </div>
        </FormSection>
      )}
    </>
  );

  const renderDataAndSync = () => {
    const counts = storageSummary?.counts;
    const contentTotal = counts ? counts.notes + counts.notebooks + counts.canvases + counts.pdfs : 0;
    return (
      <>
        <FormSection title="Depolama ve çalışma alanı">
          <div className="personal-settings-rows">
            <SettingRow
              title={summaryWorkspaceName}
              hint={<span className="personal-settings-path">{summaryLocation}</span>}
            >
              <span className="personal-settings-value is-muted">{summaryIsInternal ? 'Cihaz içi' : 'Bağlı klasör'}</span>
            </SettingRow>
          </div>
          {storageSummary && counts && (
            <dl className="personal-settings-metrics">
              <Metric
                label="İçerikler"
                detail={`${formatCountTr(counts.notes)} not · ${formatCountTr(counts.notebooks)} defter · ${formatCountTr(counts.canvases)} tuval · ${formatCountTr(counts.pdfs)} PDF`}
                value={formatCountTr(contentTotal)}
              />
              <Metric label="Klasörler" value={formatCountTr(counts.folders)} />
              <Metric label="Görevler" value={formatCountTr(counts.tasks)} />
              <Metric
                label="Ödeme planları"
                detail={`${formatCountTr(counts.paymentEntries)} ödeme kaydı`}
                value={formatCountTr(counts.paymentPlans)}
              />
              <Metric
                label="Ek dosyalar"
                detail={`${formatCountTr(storageSummary.assetCount)} dosya`}
                value={formatBytesTr(storageSummary.assetBytes)}
              />
              <Metric
                label="Çöp kutusu"
                value={counts.trashed > 0 ? formatCountTr(counts.trashed) : 'Boş'}
              />
            </dl>
          )}
        </FormSection>

        <FormSection
          title="Yedekleme ve aktarım"
          description="Tam yedek; notları, ödemeleri ve ek dosyaları doğrulanmış tek bir dosyada toplar."
        >
          <div className="personal-settings-rows">
            {storageSummary && (
              <SettingRow
                title="Son yedek"
                hint={storageSummary.lastBackupAt ? 'Son tam yedek tarihi' : 'Henüz yedek alınmadı'}
              >
                <span className="personal-settings-value tabular-nums">{formatDateTimeTr(storageSummary.lastBackupAt)}</span>
              </SettingRow>
            )}
            <SettingRow title="Eski veriyi aktar" hint="Önceki Ivory sürümlerinden kalan notları bu çalışma alanına taşır.">
              <div className="personal-settings-actions">
                <button type="button" disabled={busy} onClick={onImportLegacy}>
                  <Upload size={14} aria-hidden="true" />
                  Eski veriyi aktar
                </button>
              </div>
            </SettingRow>
          </div>
          <div className="personal-settings-actions">
            <button type="button" className="personal-btn-primary" disabled={busy} onClick={onBackupDownload}>
              <Download size={14} aria-hidden="true" />
              Yedek Al
            </button>
            <button type="button" disabled={busy} onClick={onRestoreBackup}>
              <Upload size={14} aria-hidden="true" />
              Yedek Yükle
            </button>
          </div>
        </FormSection>

        <FormSection
          title="Yerel Wi-Fi eşitleme"
          description="Veriler yalnızca yerel ağ üzerinden, doğrudan cihazların arasında aktarılır."
        >
          <div className="personal-settings-rows">
            <SwitchRow
              title="Otomatik eşitle"
              hint="Aynı Wi-Fi’daki cihazlarınla kendiliğinden eşitler."
              checked={lanAutoSync}
              onChange={onToggleLanAutoSync}
            />
            {storageSummary && (
              <SettingRow
                title="Bekleyen değişiklik"
                hint={storageSummary.pendingSyncCount > 0 ? 'Bir sonraki eşitlemede gönderilecek.' : 'Tüm değişiklikler eşitlendi.'}
              >
                <span className="personal-settings-value tabular-nums">{formatCountTr(storageSummary.pendingSyncCount)}</span>
              </SettingRow>
            )}
          </div>
          <div className="personal-settings-actions">
            <button type="button" className="personal-btn-primary" onClick={onOpenLanSync}>
              <Wifi size={14} aria-hidden="true" />
              Cihazları Eşitle
            </button>
          </div>
        </FormSection>

        <FormSection
          title="Klasör bağlantısı"
          description="Çalışma alanını cihazındaki bir klasörde tutabilir ya da başka bir klasörü açabilirsin."
        >
          <div className="personal-settings-actions">
            <button type="button" disabled={busy} onClick={onAttachFolder}>
              <FolderOpen size={14} aria-hidden="true" />
              Klasör bağla
            </button>
            <button type="button" disabled={busy} onClick={onOpenFolder}>
              Başka klasör aç
            </button>
            {hasExternalFolder && (
              <button type="button" className="personal-btn-danger" disabled={busy} onClick={onDetachFolder}>
                Bağlantıyı kes
              </button>
            )}
          </div>
        </FormSection>

        <FormSection title="Bakım">
          <div className="personal-settings-rows">
            <SettingRow title="Önbelleği temizle" hint="PDF önizlemelerini, boş çizimleri ve eski sürümleri temizler.">
              <div className="personal-settings-actions">
                <button type="button" disabled={busy} onClick={onOptimizeNotes}>
                  <Sparkles size={14} aria-hidden="true" />
                  Önbelleği Temizle
                </button>
              </div>
            </SettingRow>
          </div>
          {optimizeSummary && (
            <div className="personal-alert is-success" role="status">
              <span className="tabular-nums">{optimizeSummary}</span>
            </div>
          )}
        </FormSection>
      </>
    );
  };

  const renderAbout = () => {
    const items = updateInfo?.updateAvailable ? parseUpdateNoteItems(updateInfo.notes, 4) : [];
    const pct = updateProgress?.percent ?? null;
    const detail = updateProgress?.totalBytes
      ? `${formatUpdateBytesMb(updateProgress.downloadedBytes)} / ${formatUpdateBytesMb(updateProgress.totalBytes)}`
      : updateProgress?.downloadedBytes
        ? `${formatUpdateBytesMb(updateProgress.downloadedBytes)} indirildi`
        : '';
    return (
      <>
        <FormSection title="Ivory Personal" description="Çevrimdışı öncelikli, yerel çalışan kişisel çalışma alanı.">
          <dl className="personal-settings-metrics">
            <Metric label="Sürüm" value={appVersion ? `v${appVersion}` : isTauri ? 'Yüklü sürüm' : 'Web önizleme'} />
            <Metric label="Platform" value={platformLabel} />
            <Metric label="Lisans" value="Kişisel Kullanım" />
          </dl>
        </FormSection>

        <FormSection title="Güncellemeler">
          <div className="personal-settings-rows">
            <SwitchRow
              title="Otomatik güncelleme kontrolü"
              hint="Yeni sürüm varsa açılışta haber verir."
              checked={autoCheckUpdates}
              onChange={val => {
                setAutoCheckUpdatesState(val);
                setAutoCheckUpdates(val);
              }}
            />
            <SettingRow
              title="Sürüm durumu"
              hint={
                <span className="tabular-nums" role="status" aria-live="polite">
                  {updateStatus ||
                    (isTauri
                      ? `Mevcut sürüm: ${appVersion ? `v${appVersion}` : 'yüklü sürüm'}`
                      : 'Güncelleme kontrolü yalnızca kurulu uygulamada aktiftir.')}
                </span>
              }
            >
              <div className="personal-settings-actions">
                <button
                  type="button"
                  disabled={updateChecking || updateInstalling || !isTauri}
                  onClick={handleCheckUpdates}
                >
                  <RefreshCw size={14} className={updateChecking ? 'animate-spin' : undefined} aria-hidden="true" />
                  <span>{updateChecking ? 'Kontrol ediliyor…' : 'Kontrol et'}</span>
                </button>
              </div>
            </SettingRow>

            {updateInfo?.updateAvailable && (
              <SettingRow
                stacked
                title={
                  <span className="tabular-nums">
                    v{updateInfo.currentVersion} → v{updateInfo.latestVersion} hazır
                  </span>
                }
              >
                {items.length > 0 && (
                  <ul className="personal-update-notes">
                    {items.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}
                {(updateInstalling || updateProgress) && (
                  <div className="personal-update-progress" role="status" aria-live="polite">
                    <div className="personal-update-progress-meta">
                      <span>{updateProgress?.message || updateStatus || 'Hazırlanıyor…'}</span>
                      <span className="tabular-nums">{pct !== null ? `%${pct}` : detail}</span>
                    </div>
                    <div className="personal-update-progress-track">
                      <div
                        className={`personal-update-progress-fill${pct === null ? ' is-indeterminate' : ''}`}
                        style={pct !== null ? { width: `${pct}%` } : undefined}
                      />
                    </div>
                    {pct !== null && detail && (
                      <small className="personal-update-progress-size tabular-nums">{detail}</small>
                    )}
                  </div>
                )}
                <div className="personal-settings-actions">
                  <button
                    type="button"
                    className="personal-btn-primary"
                    disabled={updateInstalling || (!updateInfo.downloadUrl && !updateInfo.releaseUrl)}
                    onClick={handleInstallUpdate}
                  >
                    <Download size={14} aria-hidden="true" />
                    <span className="tabular-nums">
                      {updateInstalling
                        ? updateProgress?.phase === 'restarting'
                          ? 'Yeniden başlatılıyor…'
                          : updateProgress?.phase === 'installing'
                            ? 'Kuruluyor…'
                            : pct !== null
                              ? `İndiriliyor (%${pct})`
                              : 'Açılıyor…'
                        : isAndroidRuntime()
                          ? 'Tarayıcıda İndir'
                          : updateNeedsInstallOnly
                            ? 'Kurulumu Başlat'
                            : 'İndir ve Güncelle'}
                    </span>
                  </button>
                  {updateInfo.releaseUrl && (
                    <button type="button" onClick={() => void openReleaseUrl(updateInfo.releaseUrl)}>
                      GitHub&apos;da Aç
                    </button>
                  )}
                </div>
              </SettingRow>
            )}
          </div>
        </FormSection>

        <FormSection title="Veri gizliliği">
          <ul className="personal-settings-privacy-list">
            <li className="personal-settings-privacy-item">
              <HardDrive size={15} aria-hidden="true" />
              <span>
                <strong>Yalnızca cihazında</strong>
                Notlar, defterler, PDF&apos;ler ve ödemeler sunucuya gönderilmeden yerel olarak saklanır.
              </span>
            </li>
            <li className="personal-settings-privacy-item">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>
                <strong>Yerel Wi-Fi eşitleme</strong>
                Cihazlar arası aktarım yalnızca aynı ağdaki eşleştirilmiş cihazlar arasında yapılır.
              </span>
            </li>
            <li className="personal-settings-privacy-item">
              <Lock size={15} aria-hidden="true" />
              <span>
                <strong>İsteğe bağlı not kilidi</strong>
                Hassas notları parola ile şifreleyebilir, yedeklerini tek dosya olarak saklayabilirsin.
              </span>
            </li>
          </ul>
        </FormSection>
      </>
    );
  };

  const renderActive = () => {
    switch (tab) {
      case 'editor':
        return renderEditor();
      case 'payments':
        return renderPayments();
      case 'data':
        return renderDataAndSync();
      case 'about':
        return renderAbout();
      case 'window':
      default:
        return renderGeneral();
    }
  };

  /* ---------------------------------------------------------------- */
  /* Kabuk                                                              */
  /* ---------------------------------------------------------------- */

  const shellClass = [
    'personal-settings-shell',
    isMobile ? 'is-mobile' : '',
    isMobile ? (mobileDetail ? 'is-mobile-detail' : 'is-mobile-list') : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <PersonalDialog
      title="Ayarlar"
      subtitle={isMobile && mobileDetail ? undefined : 'Uygulama tercihleri ve veriler'}
      size="xl"
      fullscreenMobile
      bodyClassName="is-flush"
      className="personal-settings-dialog"
      onClose={onClose}
      footer={
        <div className="personal-settings-footer">
          <p className="personal-settings-footer-note">Değişiklikler otomatik olarak kaydedilir.</p>
          <button type="button" className="ip-btn ip-btn-primary" onClick={onClose}>
            Tamam
          </button>
        </div>
      }
    >
      <div className={shellClass}>
        {showNav && (
          <nav
            className="personal-settings-nav"
            aria-label="Ayar kategorileri"
            role={isMobile ? undefined : 'tablist'}
            aria-orientation={isMobile ? undefined : 'vertical'}
            onKeyDown={onNavKeyDown}
          >
            {SETTINGS_TABS.map(({ id, label, desc, icon: Icon }) => {
              const active = !isMobile && tab === id;
              return (
                <button
                  key={id}
                  ref={el => {
                    navItemRefs.current[id] = el;
                  }}
                  id={tabId(id)}
                  type="button"
                  role={isMobile ? undefined : 'tab'}
                  aria-selected={isMobile ? undefined : active}
                  aria-controls={isMobile ? undefined : paneId}
                  tabIndex={isMobile || active ? 0 : -1}
                  className={`personal-settings-nav-item${active ? ' is-active' : ''}`}
                  onClick={() => openTab(id)}
                >
                  <span className="personal-settings-nav-icon" aria-hidden="true">
                    <Icon size={16} strokeWidth={1.8} />
                  </span>
                  <span className="personal-settings-nav-copy">
                    <strong>{label}</strong>
                    {isMobile && <small>{desc}</small>}
                  </span>
                  {isMobile && <ChevronRight size={16} className="personal-settings-nav-chevron" aria-hidden="true" />}
                </button>
              );
            })}
          </nav>
        )}

        {showPane && (
          <div
            id={paneId}
            ref={paneRef}
            className="personal-settings-pane"
            role={isMobile ? 'region' : 'tabpanel'}
            aria-labelledby={isMobile ? undefined : tabId(tab)}
            aria-label={isMobile ? activeMeta.label : undefined}
          >
            <div className="personal-settings-pane-inner">
              {isMobile && (
                <button
                  ref={backRef}
                  type="button"
                  className="personal-settings-back"
                  aria-label="Ayarlar listesine dön"
                  onClick={backToList}
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span>Ayarlar</span>
                </button>
              )}
              <header className="personal-settings-pane-head">
                <h3>{activeMeta.label}</h3>
                <p>{activeMeta.desc}</p>
              </header>
              {renderActive()}
            </div>
          </div>
        )}
      </div>
    </PersonalDialog>
  );
}
