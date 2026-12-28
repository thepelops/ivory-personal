import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CreditCard,
  Download,
  FolderOpen,
  HardDrive,
  Monitor,
  RefreshCw,
  Settings,
  Sparkles,
  Type,
  Upload,
  Wifi,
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

const FontPicker = lazy(() => import('../components/FontPicker').then(m => ({ default: m.FontPicker })));

export type SettingsTab = 'window' | 'editor' | 'storage' | 'payments';

const SETTINGS_TABS: readonly { id: SettingsTab; label: string; Icon: typeof Monitor; desc: string }[] = [
  { id: 'window', label: 'Genel', Icon: Monitor, desc: 'Temel tercihler ve güncellemeler' },
  { id: 'editor', label: 'Editör', Icon: Type, desc: 'Yazı alanı ve yazı tipi' },
  { id: 'storage', label: 'Depolama', Icon: HardDrive, desc: 'Yedekleme ve cihaz eşitleme' },
  { id: 'payments', label: 'Ödemeler', Icon: CreditCard, desc: 'Para birimi ve hatırlatmalar' },
];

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

const FX_SOURCE_LABELS: Record<FxRatesCache['source'], string> = {
  auto: 'otomatik',
  manual: 'manuel',
  fallback: 'varsayılan',
};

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

function formatBackupDateTr(ts: number | null): string {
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

function SharpSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className={`personal-sharp-switch${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="personal-sharp-switch-thumb" aria-hidden="true" />
      <span className="personal-sharp-switch-text">{checked ? 'Açık' : 'Kapalı'}</span>
    </button>
  );
}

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
  const [tab, setTab] = useState<SettingsTab>(initialTab);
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
  const isCoarsePointer =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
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
    setUpdateStatus(updateNeedsInstallOnly ? 'Kurulum ekranı açılıyor…' : 'Bağlantı kuruluyor…');
    try {
      const res = await downloadAndInstallUpdate(updateInfo, evt => {
        setUpdateProgress(evt);
        setUpdateStatus(evt.message);
      });
      if (res.ok) {
        setUpdateNeedsInstallOnly(false);
        setUpdateStatus(
          res.openedBrowser
            ? 'Tarayıcı açıldı. İndirilen APK dosyasını açıp güncelleyebilirsin.'
            : res.downloadedPath
              ? `Doğrulandı ve indirildi: ${res.downloadedPath}`
              : 'Kurulum ekranı açıldı. Güncellemeyi onayla.'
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

  const activeMeta = SETTINGS_TABS.find(item => item.id === tab) || SETTINGS_TABS[0];
  const activeAccent = ACCENT_PRESETS.find(preset => preset.id === accentPreset) ?? ACCENT_PRESETS[0];
  const summaryWorkspaceName = storageSummary?.workspaceName ?? workspaceName;
  const summaryIsInternal = storageSummary?.isInternalVault ?? isInternalVault;
  const summaryLocation = summaryIsInternal
    ? 'Cihaz içi kasa'
    : storageSummary?.folderName || folderName || 'Bağlı klasör';

  return (
    <PersonalDialog
      title="Ayarlar"
      subtitle="Uygulama tercihleri"
      icon={<Settings size={17} />}
      size="xl"
      bodyClassName="is-flush"
      className="personal-settings-dialog"
      onClose={onClose}
    >
      <div className="personal-settings-shell">
        <nav className="personal-settings-rail" role="tablist" aria-label="Ayar kategorileri">
          {SETTINGS_TABS.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`personal-settings-rail-btn${active ? ' is-active' : ''}`}
                onClick={e => {
                  setTab(id);
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                }}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="personal-settings-pane" role="tabpanel" aria-label={activeMeta.label}>
          <div className="personal-settings-pane-inner">
            <header className="personal-settings-pane-head">
              <h3>{activeMeta.label}</h3>
              <p>{activeMeta.desc}</p>
            </header>

            {tab === 'window' && (
              <>
                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Görünüm</span>
                  <div className="personal-appearance-grid" role="group" aria-label="Tema seçimi">
                    {([
                      { id: 'system', label: 'Sistem', sub: 'Otomatik', previewClass: 'is-system' },
                      { id: 'light', label: 'Açık', sub: 'Fildişi', previewClass: 'is-light' },
                      { id: 'dark', label: 'Koyu', sub: 'Mora', previewClass: 'is-dark' },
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
                          <span className={`personal-appearance-preview ${opt.previewClass}`} aria-hidden="true">
                            <span className="personal-appearance-preview-rail" />
                            <span className="personal-appearance-preview-body">
                              <span className="personal-appearance-preview-dot" />
                              <span className="personal-appearance-preview-line" />
                              <span className="personal-appearance-preview-line is-short" />
                            </span>
                          </span>
                          <span className="personal-appearance-card-label">
                            <span>
                              {opt.label}
                              <span className="personal-appearance-card-sub"> · {opt.sub}</span>
                            </span>
                            {active && <Check size={13} aria-hidden="true" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="personal-settings-section">
                  <div className="personal-accent-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <span className="personal-settings-group-label">Vurgu rengi</span>
                    <span className="personal-accent-current">{activeAccent.label}</span>
                  </div>
                  <div className="personal-accent-strip" role="group" aria-label="Vurgu rengi seçimi">
                    {ACCENT_PRESETS.map(preset => {
                      const active = accentPreset === preset.id;
                      const swatch = resolvedMode === 'light' ? preset.swatchLight : preset.swatchDark;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          aria-label={preset.label}
                          title={preset.label}
                          className={`personal-accent-swatch${active ? ' is-active' : ''}`}
                          style={{ backgroundColor: swatch }}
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
                </div>

                {isDesktopWindow && (
                  <div className="personal-settings-section">
                    <span className="personal-settings-group-label">Pencere</span>
                    <div className="personal-setting-rows">
                      <div className="personal-setting-row">
                        <span className="personal-setting-copy">
                          <strong>Başlangıçta ekranı kapla</strong>
                          <small>Uygulama her açıldığında pencereyi tam ekran boyutunda başlatır.</small>
                        </span>
                        <SharpSwitch
                          checked={windowPrefs.startMaximized}
                          onChange={val => onUpdateWindowPrefs({ startMaximized: val })}
                          ariaLabel="Başlangıçta ekranı kapla"
                        />
                      </div>
                      <div className="personal-setting-row">
                        <span className="personal-setting-copy">
                          <strong>Pencere her zaman üstte</strong>
                          <small>Diğer uygulamaların üzerinde sabit kalarak hızlı not almayı kolaylaştırır.</small>
                        </span>
                        <SharpSwitch
                          checked={windowPrefs.alwaysOnTop}
                          onChange={val => onUpdateWindowPrefs({ alwaysOnTop: val })}
                          ariaLabel="Pencere her zaman üstte"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Kayıt ve Ses</span>
                  <div className="personal-setting-rows">
                    <div className="personal-setting-row is-select-row">
                      <span className="personal-setting-copy">
                        <strong>Otomatik kayıt</strong>
                        <small>{isCoarsePointer ? 'Değişiklikler kendiliğinden kaydedilir.' : 'İstediğin an Ctrl+S ile de kaydedebilirsin.'}</small>
                      </span>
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
                    </div>
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Çalışma süremi takip et</strong>
                        <small>Haftalık odak süresini Profil’de gösterir.</small>
                      </span>
                      <SharpSwitch
                        checked={studyStats.recordStudyTime}
                        onChange={val => setRecordStudyTime(val)}
                        ariaLabel="Çalışma süremi takip et"
                      />
                    </div>
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Arayüz sesleri</strong>
                        <small>Sayfa çevirme ve dokunma sesleri.</small>
                      </span>
                      <SharpSwitch
                        checked={Boolean(settings.uiSoundsEnabled)}
                        onChange={val => onUpdateSettings({ ...settings, uiSoundsEnabled: val })}
                        ariaLabel="Arayüz sesleri"
                      />
                    </div>
                  </div>
                </div>

                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Güncellemeler</span>
                  <div className="personal-setting-rows">
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Otomatik güncelleme kontrolü</strong>
                        <small>Yeni sürüm varsa açılışta haber verir.</small>
                      </span>
                      <SharpSwitch
                        checked={autoCheckUpdates}
                        onChange={val => {
                          setAutoCheckUpdatesState(val);
                          setAutoCheckUpdates(val);
                        }}
                        ariaLabel="Otomatik güncelleme kontrolü"
                      />
                    </div>
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Sürüm durumu</strong>
                        <small style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {updateStatus ||
                            (isTauriRuntime()
                              ? `Mevcut sürüm: ${appVersion ? `v${appVersion}` : 'yüklü sürüm'}`
                              : 'Güncelleme kontrolü yalnızca kurulu uygulamada aktiftir.')}
                        </small>
                      </span>
                      <div className="personal-settings-actions" style={{ marginTop: 0 }}>
                        <button
                          type="button"
                          disabled={updateChecking || updateInstalling || !isTauriRuntime()}
                          onClick={handleCheckUpdates}
                        >
                          <RefreshCw size={14} />
                          <span>{updateChecking ? 'Kontrol ediliyor…' : 'Kontrol et'}</span>
                        </button>
                      </div>
                    </div>
                    {updateInfo?.updateAvailable && (() => {
                      const items = parseUpdateNoteItems(updateInfo.notes, 4);
                      const pct = updateProgress?.percent ?? null;
                      const detail = updateProgress?.totalBytes
                        ? `${formatUpdateBytesMb(updateProgress.downloadedBytes)} / ${formatUpdateBytesMb(updateProgress.totalBytes)}`
                        : updateProgress?.downloadedBytes
                          ? `${formatUpdateBytesMb(updateProgress.downloadedBytes)} indirildi`
                          : '';
                      return (
                        <div className="personal-setting-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                          <span className="personal-setting-copy">
                            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                              v{updateInfo.currentVersion} → v{updateInfo.latestVersion} hazır
                            </strong>
                          </span>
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
                              <Download size={14} />
                              <span>
                                {updateInstalling
                                  ? pct !== null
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
                              <button
                                type="button"
                                onClick={() => void openReleaseUrl(updateInfo.releaseUrl)}
                              >
                                GitHub&apos;da Aç
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </>
            )}

            {tab === 'editor' && (
              <>
                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Düzen</span>
                  <div className="personal-setting-rows">
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Geniş yazı alanı</strong>
                        <small>Notları ekranda daha geniş gösterir.</small>
                      </span>
                      <SharpSwitch
                        checked={settings.fullWidthEditor}
                        onChange={val => onUpdateSettings({ ...settings, fullWidthEditor: val })}
                        ariaLabel="Geniş yazı alanı"
                      />
                    </div>
                  </div>
                </div>

                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">
                    Varsayılan Yazı Tipi · {getFontOption(settings.defaultFont).label}
                  </span>
                  <div className="personal-settings-font-box">
                    <Suspense fallback={<div className="personal-settings-loading">Yazı tipleri yükleniyor…</div>}>
                      <FontPicker
                        value={settings.defaultFont}
                        onChange={defaultFont => onUpdateSettings({ ...settings, defaultFont })}
                      />
                    </Suspense>
                  </div>
                </div>
              </>
            )}

            {tab === 'storage' && (
              <>
                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Çalışma Alanı</span>
                  <div className="personal-settings-info-box">
                    <strong>{summaryWorkspaceName}</strong>
                    <p>{summaryLocation}</p>
                  </div>
                  {storageSummary && (
                    <div className="personal-storage-stats">
                      <div className="personal-storage-stat">
                        <span className="personal-storage-stat-label">İçerikler</span>
                        <strong className="tabular-nums">
                          {storageSummary.counts.notes + storageSummary.counts.notebooks + storageSummary.counts.canvases + storageSummary.counts.pdfs}
                        </strong>
                        <small className="tabular-nums">
                          {storageSummary.counts.notes} not · {storageSummary.counts.notebooks} defter · {storageSummary.counts.canvases} tuval · {storageSummary.counts.pdfs} PDF
                        </small>
                      </div>
                      <div className="personal-storage-stat">
                        <span className="personal-storage-stat-label">Görev ve ödemeler</span>
                        <strong className="tabular-nums">
                          {storageSummary.counts.tasks} / {storageSummary.counts.paymentPlans}
                        </strong>
                        <small className="tabular-nums">
                          {storageSummary.counts.paymentEntries} ödeme kaydı · {storageSummary.counts.folders} klasör
                        </small>
                      </div>
                      <div className="personal-storage-stat">
                        <span className="personal-storage-stat-label">Ek dosyalar</span>
                        <strong className="tabular-nums">{storageSummary.assetCount}</strong>
                        <small className="tabular-nums">{formatBytesTr(storageSummary.assetBytes)}</small>
                      </div>
                      <div className="personal-storage-stat">
                        <span className="personal-storage-stat-label">Bekleyen eşitleme</span>
                        <strong className="tabular-nums">{storageSummary.pendingSyncCount}</strong>
                        <small className="tabular-nums">
                          {storageSummary.counts.trashed > 0
                            ? `Çöp kutusu: ${storageSummary.counts.trashed}`
                            : 'Çöp kutusu boş'}
                        </small>
                      </div>
                      <div className="personal-storage-stat">
                        <span className="personal-storage-stat-label">Son yedek</span>
                        <strong className="tabular-nums">{formatBackupDateTr(storageSummary.lastBackupAt)}</strong>
                        <small>{storageSummary.lastBackupAt ? 'Son tam yedek tarihi' : 'Henüz yedek alınmadı'}</small>
                      </div>
                    </div>
                  )}
                </div>

                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Yedekleme</span>
                  <div className="personal-settings-actions">
                    <button type="button" className="personal-btn-primary" disabled={busy} onClick={onBackupDownload}>
                      <Download size={14} />
                      Yedek Al
                    </button>
                    <button type="button" disabled={busy} onClick={onRestoreBackup}>
                      Yedek Yükle
                    </button>
                  </div>
                </div>

                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Cihazları Eşitle</span>
                  <div className="personal-setting-rows">
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Otomatik eşitle</strong>
                        <small>Aynı Wi-Fi’daki cihazlarınla eşitler.</small>
                      </span>
                      <SharpSwitch
                        checked={lanAutoSync}
                        onChange={onToggleLanAutoSync}
                        ariaLabel="Otomatik eşitle"
                      />
                    </div>
                  </div>
                  <div className="personal-settings-actions">
                    <button type="button" onClick={onOpenLanSync}>
                      <Wifi size={14} />
                      Cihazları Eşitle
                    </button>
                  </div>
                </div>

                <details className="personal-advanced-details">
                  <summary>Gelişmiş seçenekler</summary>
                  <div className="personal-advanced-details-body">
                    <div className="personal-settings-actions">
                      <button type="button" disabled={busy} onClick={onAttachFolder}><FolderOpen size={14} />Klasör bağla</button>
                      <button type="button" disabled={busy} onClick={onOpenFolder}>Başka klasör aç</button>
                      {hasExternalFolder && (
                        <button type="button" className="personal-btn-danger" disabled={busy} onClick={onDetachFolder}>
                          Bağlantıyı kes
                        </button>
                      )}
                      <button type="button" disabled={busy} onClick={onImportLegacy}>
                        <Upload size={14} />
                        Eski veriyi aktar
                      </button>
                      <button type="button" disabled={busy} onClick={onOptimizeNotes}>
                        <Sparkles size={14} />
                        Önbelleği Temizle
                      </button>
                    </div>
                    {optimizeSummary && (
                      <div className="personal-alert is-success" role="status">
                        <span>{optimizeSummary}</span>
                      </div>
                    )}
                  </div>
                </details>
              </>
            )}

            {tab === 'payments' && (
              <>
                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Tercihler ve Bildirim</span>
                  <div className="personal-setting-rows">
                    <div className="personal-setting-row is-select-row">
                      <span className="personal-setting-copy">
                        <strong>Para birimi</strong>
                        <small>Toplam tutarlar bu birimde görünür.</small>
                      </span>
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
                    </div>
                    <div className="personal-setting-row is-select-row">
                      <span className="personal-setting-copy">
                        <strong>Hatırlatma zamanı</strong>
                        <small>Ödeme gününden kaç gün önce hatırlatılsın?</small>
                      </span>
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
                    </div>
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Ödeme bildirimleri</strong>
                        <small>Yaklaşan ödemeleri bildirimle hatırlatır.</small>
                      </span>
                      <SharpSwitch
                        checked={paymentPrefs.notificationsEnabled}
                        onChange={val => {
                          if (!val) onUpdatePaymentPrefs({ ...paymentPrefs, notificationsEnabled: false });
                          else onRequestEnablePaymentNotifications();
                        }}
                        ariaLabel="Ödeme bildirimleri"
                      />
                    </div>
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Marka simgeleri</strong>
                        <small>Abonelik eklerken simgeyi otomatik bulur.</small>
                      </span>
                      <SharpSwitch
                        checked={paymentPrefs.autoFetchLogos}
                        onChange={val => onUpdatePaymentPrefs({ ...paymentPrefs, autoFetchLogos: val })}
                        ariaLabel="Marka simgeleri"
                      />
                    </div>
                    <div className="personal-setting-row">
                      <span className="personal-setting-copy">
                        <strong>Otomatik döviz kuru</strong>
                        <small>Güncel USD, EUR ve GBP kurlarını çeker.</small>
                      </span>
                      <SharpSwitch
                        checked={paymentPrefs.autoFetchFxRates}
                        onChange={val => onUpdatePaymentPrefs({ ...paymentPrefs, autoFetchFxRates: val })}
                        ariaLabel="Otomatik döviz kuru"
                      />
                    </div>
                  </div>
                  <div className="personal-settings-actions">
                    <button type="button" onClick={onSendTestNotification}>
                      <Bell size={14} />
                      Test bildirimi
                    </button>
                    <button type="button" disabled={fxRefreshing} onClick={onRefreshFxRates}>
                      <RefreshCw size={14} className={fxRefreshing ? 'animate-spin' : undefined} />
                      {fxRefreshing ? 'Güncelleniyor…' : 'Kurları güncelle'}
                    </button>
                    {onExportPaymentsText && (
                      <>
                        <button type="button" disabled={busy} onClick={() => onExportPaymentsText('md')}>
                          <Download size={14} />
                          Ödeme özeti (.md)
                        </button>
                        <button type="button" disabled={busy} onClick={() => onExportPaymentsText('txt')}>
                          <Download size={14} />
                          Düz metin (.txt)
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="personal-settings-section">
                  <span className="personal-settings-group-label">Döviz Kurları (TRY karşılığı)</span>
                  <div className="personal-settings-info-box">
                    <p className="tabular-nums">
                      1 USD = {formatRateTr(fxRates.ratesToTry.USD)} ₺ · 1 EUR = {formatRateTr(fxRates.ratesToTry.EUR)} ₺ · 1 GBP = {formatRateTr(fxRates.ratesToTry.GBP)} ₺
                    </p>
                    <small>
                      Kaynak: {FX_SOURCE_LABELS[fxRates.source]}
                      {fxRates.updatedAt > 0 ? ` · ${new Date(fxRates.updatedAt).toLocaleString('tr-TR')}` : ''}
                    </small>
                  </div>
                  <div className="personal-fx-grid">
                    <label>
                      <span>USD</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="Manuel USD kuru"
                        value={manualFxDraft.USD}
                        onChange={e => onChangeManualFxDraft({ ...manualFxDraft, USD: e.target.value })}
                      />
                    </label>
                    <label>
                      <span>EUR</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="Manuel EUR kuru"
                        value={manualFxDraft.EUR}
                        onChange={e => onChangeManualFxDraft({ ...manualFxDraft, EUR: e.target.value })}
                      />
                    </label>
                    <label>
                      <span>GBP</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="Manuel GBP kuru"
                        value={manualFxDraft.GBP}
                        onChange={e => onChangeManualFxDraft({ ...manualFxDraft, GBP: e.target.value })}
                      />
                    </label>
                    <button type="button" className="personal-btn-secondary" onClick={onSaveManualFxRates}>Manuel kaydet</button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </PersonalDialog>
  );
}
