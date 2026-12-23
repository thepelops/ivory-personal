import React, { useEffect, useState } from 'react';
import {
  Wifi,
  Copy,
  Check,
  ShieldCheck,
  Download,
  Smartphone,
  Laptop,
  RefreshCw,
  Radio,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import type { Note } from '../../types/note';
import type { PaymentEntry, PaymentPlan } from '../../types/payment';
import {
  createLanSyncBundle,
  parseAndMergeLanSyncBundle,
  parseManualLanAddress,
  type LanLogoAssetData,
  type LanPeer,
  type LocalLanInfo,
} from '../../personal/workspace/lanSync';
import { isNative } from '../../personal/workspace/directory';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { soundEngine } from '../../utils/soundEngine';

export interface LanSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  paymentPlans?: PaymentPlan[];
  paymentEntries?: PaymentEntry[];
  readLogoAssetBase64?: (assetPath: string) => Promise<string | null>;
  peers?: LanPeer[];
  autoSync?: boolean;
  onToggleAutoSync?: (value: boolean) => void;
  lastSyncNotice?: string;
  onSyncPeerNow?: (peer: LanPeer) => Promise<{ added: number; updated: number }>;
  onApplyMergedNotes: (notes: Note[]) => void;
  onApplyMergedWorkspace?: (payload: {
    notes: Note[];
    paymentPlans: PaymentPlan[];
    paymentEntries: PaymentEntry[];
    logoAssets: Record<string, LanLogoAssetData>;
  }) => Promise<void> | void;
  localLanInfo?: LocalLanInfo;
  onRescanPeers?: () => Promise<void> | void;
  onConnectManualIp?: (address: string) => Promise<{ added: number; updated: number }>;
}

const formatTimestamp = () =>
  new Date().toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

export const LanSyncModal: React.FC<LanSyncModalProps> = ({
  isOpen,
  onClose,
  notes,
  paymentPlans = [],
  paymentEntries = [],
  readLogoAssetBase64,
  peers = [],
  autoSync = false,
  onToggleAutoSync,
  lastSyncNotice,
  onSyncPeerNow,
  onApplyMergedNotes,
  onApplyMergedWorkspace,
  localLanInfo,
  onRescanPeers,
  onConnectManualIp,
}) => {
  const nativeAvailable = isNative();
  const [advancedOpen, setAdvancedOpen] = useState(() => !nativeAvailable);
  const [codeTab, setCodeTab] = useState<'send' | 'receive'>('send');
  const [pin, setPin] = useState(() => String(Math.floor(100000 + Math.random() * 900000)));
  const [deviceName, setDeviceName] = useState(() =>
    typeof navigator !== 'undefined' && /Mobi|Android/i.test(navigator.userAgent)
      ? 'Ivory Android'
      : 'Ivory Masaüstü'
  );
  const [syncToken, setSyncToken] = useState('');
  const [syncAddress, setSyncAddress] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedLocalAddr, setCopiedLocalAddr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [manualAddress, setManualAddress] = useState('');
  const [syncingPeerId, setSyncingPeerId] = useState<string | null>(null);

  const [inputToken, setInputToken] = useState('');
  const [receivePin, setReceivePin] = useState('');
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen && isNative()) {
      void import('@tauri-apps/api/core').then(({ invoke }) => invoke('stop_lan_sync_server')).catch(() => undefined);
    }
    return () => {
      if (isNative()) {
        void import('@tauri-apps/api/core').then(({ invoke }) => invoke('stop_lan_sync_server')).catch(() => undefined);
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const formatErr = (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : typeof err === 'string' && err.trim() ? err : fallback;

  const handleGenerate = async () => {
    try {
      setErrorMessage(null);
      setBusy(true);
      const logoAssets: Record<string, LanLogoAssetData> = {};
      if (readLogoAssetBase64) {
        for (const plan of paymentPlans) {
          if (!plan.logoAssetPath || !plan.logoMime || logoAssets[plan.logoAssetPath]) continue;
          try {
            const b64 = await readLogoAssetBase64(plan.logoAssetPath);
            if (b64 && b64.length <= 360_000) {
              logoAssets[plan.logoAssetPath] = { mime: plan.logoMime, data: b64 };
            }
          } catch {
            // Skip unreadable logo asset
          }
        }
      }
      const bundle = await createLanSyncBundle(notes, deviceName, pin, {
        paymentPlans,
        paymentEntries,
        logoAssets: Object.keys(logoAssets).length > 0 ? logoAssets : undefined,
      });
      if (isNative()) {
        const { invoke } = await import('@tauri-apps/api/core');
        const [code, address] = await invoke<[string, string]>('start_lan_sync_server', { bundle });
        setSyncToken(code);
        setSyncAddress(address);
      } else {
        setSyncToken(bundle);
        setSyncAddress('');
      }
      soundEngine.playActionChime('high');
    } catch (err) {
      setErrorMessage(formatErr(err, 'Paket oluşturulamadı.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!syncToken) return;
    try {
      await navigator.clipboard.writeText(syncToken);
      setCopied(true);
      soundEngine.playActionChime('low');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMessage('Panoya kopyalanamadı. Lütfen kodu manuel seçip kopyalayın.');
    }
  };

  const handleCopyLocalAddress = async () => {
    if (!localLanInfo?.ip || !localLanInfo?.port) return;
    const addr = `${localLanInfo.ip}:${localLanInfo.port}`;
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedLocalAddr(true);
      soundEngine.playActionChime('low');
      setTimeout(() => setCopiedLocalAddr(false), 2000);
    } catch {
      setErrorMessage('Yerel adres panoya kopyalanamadı.');
    }
  };

  const handleRescan = async () => {
    if (!onRescanPeers || rescanning) return;
    try {
      setErrorMessage(null);
      setRescanning(true);
      await onRescanPeers();
      soundEngine.playActionChime('low');
    } catch (err) {
      setErrorMessage(formatErr(err, 'Ağ taraması başlatılamadı.'));
    } finally {
      setTimeout(() => setRescanning(false), 600);
    }
  };

  const handlePeerSync = async (peer: LanPeer) => {
    if (!onSyncPeerNow || busy) return;
    try {
      setErrorMessage(null);
      setResultMessage(null);
      setBusy(true);
      setSyncingPeerId(peer.deviceId);
      const r = await onSyncPeerNow(peer);
      soundEngine.playTaskComplete();
      setResultMessage(
        `[${formatTimestamp()}] ${peer.deviceName} ile eşitlendi: ${r.added} yeni not, ${r.updated} güncelleme.`
      );
    } catch (err) {
      setErrorMessage(formatErr(err, 'Eşitleme başarısız.'));
    } finally {
      setBusy(false);
      setSyncingPeerId(null);
    }
  };

  const handleManualConnect = async () => {
    if (!onConnectManualIp || busy) return;
    const parsed = parseManualLanAddress(manualAddress);
    if (!parsed) {
      setErrorMessage('Geçerli bir IP:Port adresi girin (örn: 192.168.1.42:54321).');
      return;
    }
    try {
      setErrorMessage(null);
      setResultMessage(null);
      setBusy(true);
      const r = await onConnectManualIp(parsed.normalized);
      soundEngine.playTaskComplete();
      setResultMessage(
        `[${formatTimestamp()}] ${parsed.normalized} ile eşitlendi: ${r.added} yeni not, ${r.updated} güncelleme.`
      );
    } catch (err) {
      setErrorMessage(formatErr(err, 'Manuel IP eşitlemesi başarısız.'));
    } finally {
      setBusy(false);
    }
  };

  const handleReceive = async () => {
    try {
      setErrorMessage(null);
      setResultMessage(null);
      const rawInput = inputToken.trim();
      if (!rawInput) {
        setErrorMessage('Lütfen aktarım kodunu girin.');
        return;
      }
      if (!receivePin.trim()) {
        setErrorMessage('Lütfen PIN kodunu girin.');
        return;
      }

      setBusy(true);
      let bundle = rawInput;
      if (isNative() && rawInput.length <= 24) {
        const { invoke } = await import('@tauri-apps/api/core');
        bundle = await invoke<string>('fetch_lan_sync_bundle', { codeOrAddr: rawInput });
      }

      const res = await parseAndMergeLanSyncBundle(bundle, receivePin, notes, undefined, {
        paymentPlans,
        paymentEntries,
      });
      if (onApplyMergedWorkspace) {
        await onApplyMergedWorkspace({
          notes: res.mergedNotes,
          paymentPlans: res.mergedPaymentPlans,
          paymentEntries: res.mergedPaymentEntries,
          logoAssets: res.logoAssets,
        });
      } else {
        onApplyMergedNotes(res.mergedNotes);
      }
      soundEngine.playTaskComplete();
      const paymentParts: string[] = [];
      if (res.addedPlansCount > 0 || res.updatedPlansCount > 0) {
        paymentParts.push(`${res.addedPlansCount} yeni / ${res.updatedPlansCount} güncellenen plan`);
      }
      if (res.addedEntriesCount > 0 || res.updatedEntriesCount > 0) {
        paymentParts.push(`${res.addedEntriesCount} yeni / ${res.updatedEntriesCount} güncellenen ödeme`);
      }
      const paymentSuffix = paymentParts.length > 0 ? `, ${paymentParts.join(', ')}` : '';
      setResultMessage(
        `Başarılı! "${res.deviceName}" cihazından ${res.addedCount} yeni not eklendi, ${res.updatedCount} not güncellendi${paymentSuffix}.`
      );
    } catch (err) {
      setErrorMessage(formatErr(err, 'Eşitleme başarısız.'));
    } finally {
      setBusy(false);
    }
  };

  const isMobileSelf = typeof navigator !== 'undefined' && /Mobi|Android/i.test(navigator.userAgent);
  const localEndpoint =
    localLanInfo?.ip && localLanInfo?.port
      ? `${localLanInfo.ip}:${localLanInfo.port}`
      : localLanInfo?.ip || '';

  return (
    <PersonalDialog
      title="Cihazları Eşitle"
      subtitle="Aynı Wi-Fi’daki cihazlarınla tek dokunuşla eşitle."
      ariaLabel="Cihazları Eşitle"
      icon={<Wifi size={17} />}
      size="sm"
      bodyClassName="is-flush"
      onClose={onClose}
    >
      <div className="p-4 sm:p-5 space-y-4 overflow-y-auto text-xs">
        {errorMessage && (
          <div className="personal-alert is-error rounded-xl" role="alert">
            <span>{errorMessage}</span>
          </div>
        )}

        {resultMessage && (
          <div className="personal-alert is-success rounded-xl" role="status">
            <span>{resultMessage}</span>
          </div>
        )}

        {lastSyncNotice && !resultMessage && (
          <div className="personal-alert is-success rounded-xl" role="status">
            <span>{lastSyncNotice}</span>
          </div>
        )}

        {/* Consumer-ready Local Discovery View */}
        {nativeAvailable && (
          <div className="space-y-4">
            {/* Top "Bu Cihaz" card */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="relative w-11 h-11 shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex items-center justify-center text-[var(--text-primary)]">
                    {localLanInfo?.active && (
                      <span
                        className="absolute -inset-1 rounded-[14px] border border-[var(--accent-primary)]/25 animate-pulse pointer-events-none"
                        aria-hidden="true"
                      />
                    )}
                    {isMobileSelf ? <Smartphone size={19} strokeWidth={1.75} /> : <Laptop size={19} strokeWidth={1.75} />}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--bg-card)] ${
                        localLanInfo?.active ? 'bg-[var(--accent-button)]' : 'bg-[var(--text-muted)]'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)]">
                      Bu Cihaz
                    </div>
                    <div className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                      {deviceName}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                      <span
                        className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                          localLanInfo?.active ? 'bg-[var(--accent-button)]' : 'bg-[var(--text-muted)]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {localLanInfo?.active
                          ? "Aynı Wi-Fi'de görünür"
                          : 'Wi-Fi bağlantısı bekleniyor'}
                      </span>
                    </div>
                  </div>
                </div>

                {onRescanPeers && (
                  <button
                    type="button"
                    disabled={rescanning || busy}
                    onClick={handleRescan}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-2 rounded-full bg-[var(--accent-button)] text-[var(--on-accent)] hover:opacity-90 active:scale-[0.98] transition-all text-[12px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={13} className={rescanning ? 'animate-spin' : ''} />
                    <span>{rescanning ? 'Taranıyor…' : 'Cihazları Tara'}</span>
                  </button>
                )}
              </div>

              {/* Accessible monochrome auto-sync pill toggle */}
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--border-subtle)]">
                <div className="min-w-0 space-y-0.5 pr-1">
                  <div className="text-[13px] font-medium text-[var(--text-primary)]">
                    Otomatik eşitle
                  </div>
                  <p className="!m-0 text-[11.5px] leading-snug text-[var(--text-muted)]">
                    Aynı ağdaki cihazlarınla kendiliğinden eşitler
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSync}
                  aria-label="Otomatik eşitle"
                  onClick={() => onToggleAutoSync?.(!autoSync)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/40 ${
                    autoSync
                      ? 'bg-[var(--accent-button)] border-[var(--accent-button)]'
                      : 'bg-[var(--bg-main)] border-[var(--border-subtle)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full transition-transform ${
                      autoSync
                        ? 'translate-x-[22px] bg-[var(--bg-main)]'
                        : 'translate-x-[3px] bg-[var(--text-muted)]'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Nearby Devices Section */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--text-muted)]">
                  <Radio
                    size={12}
                    className={localLanInfo?.active ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}
                  />
                  <span>Yakındaki Cihazlar</span>
                </span>
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] text-[10.5px] font-medium tabular-nums text-[var(--text-secondary)]">
                  {peers.length}
                </span>
              </div>

              {peers.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-8 text-center flex flex-col items-center gap-4">
                  <div className="relative w-20 h-20 flex items-center justify-center" aria-hidden="true">
                    <span
                      className={`absolute inset-0 rounded-full border border-[var(--accent-primary)]/12 ${
                        localLanInfo?.active || rescanning ? 'animate-ping' : ''
                      }`}
                      style={{ animationDuration: '2.8s' }}
                    />
                    <span className="absolute inset-2.5 rounded-full border border-[var(--accent-primary)]/18" />
                    <span className="absolute inset-5 rounded-full border border-[var(--accent-primary)]/25 bg-[var(--bg-sidebar)]" />
                    <Radio
                      size={18}
                      strokeWidth={1.75}
                      className={`relative z-10 ${
                        localLanInfo?.active || rescanning
                          ? 'text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    />
                  </div>
                  <div className="space-y-1 max-w-[260px]">
                    <p className="!m-0 text-[13px] font-medium text-[var(--text-primary)]">
                      {rescanning ? 'Yakındaki cihazlar taranıyor…' : 'Cihaz aranıyor'}
                    </p>
                    <p className="!m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                      Aynı Wi-Fi ağındaki diğer cihazda Ivory&apos;yi açman yeterli.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {peers.map(peer => {
                    const isMobilePeer = /android|mobile|telefon/i.test(peer.deviceName);
                    const isSyncing = syncingPeerId === peer.deviceId;
                    return (
                      <button
                        key={peer.deviceId}
                        type="button"
                        disabled={busy || !onSyncPeerNow}
                        onClick={() => void handlePeerSync(peer)}
                        className="group w-full rounded-2xl p-3.5 border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent-primary)]/45 hover:bg-[var(--bg-hover)] transition-all flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-60"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-10 h-10 shrink-0 rounded-xl grid place-items-center border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-primary)]">
                            {isMobilePeer ? <Smartphone size={18} strokeWidth={1.75} /> : <Laptop size={18} strokeWidth={1.75} />}
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                              {peer.deviceName}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              Aynı ağda · <span className="font-mono text-[10.5px]">{peer.ip}:{peer.port}</span>
                            </div>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-main)] group-hover:bg-[var(--accent-button)] group-hover:border-[var(--accent-button)] group-hover:text-[var(--on-accent)] text-[11.5px] font-semibold text-[var(--text-primary)] transition-colors shrink-0">
                          <RefreshCw size={12} className={isSyncing ? 'animate-spin' : ''} />
                          <span>{isSyncing ? 'Eşitleniyor…' : 'Eşitle'}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Collapsible Advanced / Manual Connection Section */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] overflow-hidden">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen(prev => !prev)}
            className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between gap-2 text-left text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 font-medium text-[12px]">
              <SlidersHorizontal size={14} className="opacity-80" />
              <span>Gelişmiş / Manuel Bağlantı</span>
            </span>
            {advancedOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>

          {advancedOpen && (
            <div className="px-4 pb-4 pt-3.5 border-t border-[var(--border-subtle)] space-y-4">
              {localEndpoint && (
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                  <span className="text-[11.5px] text-[var(--text-muted)]">Bu cihazın adresi</span>
                  <button
                    type="button"
                    onClick={handleCopyLocalAddress}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-main)] hover:border-[var(--accent-primary)]/40 text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    title="Bağlantı adresini kopyala"
                    aria-label="Bağlantı adresini kopyala"
                  >
                    <span className="select-all">{localEndpoint}</span>
                    {copiedLocalAddr ? (
                      <Check size={11} className="text-[var(--text-primary)] shrink-0" />
                    ) : (
                      <Copy size={11} className="shrink-0 opacity-75" />
                    )}
                  </button>
                </div>
              )}
              {nativeAvailable && onConnectManualIp && (
                <div className="space-y-2">
                  <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Manuel IP ile Bağlan
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      aria-label="Manuel IP ve Port"
                      placeholder="192.168.1.42:54321"
                      value={manualAddress}
                      onChange={e => setManualAddress(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleManualConnect();
                        }
                      }}
                      className="flex-1 min-h-[40px] rounded-xl font-mono text-xs px-3.5 py-2 border border-[var(--border-subtle)] bg-[var(--bg-main)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)]/60 transition-colors"
                    />
                    <button
                      type="button"
                      disabled={busy || !manualAddress.trim()}
                      onClick={() => void handleManualConnect()}
                      className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent-primary)]/50 hover:text-[var(--text-primary)] text-[var(--text-primary)] text-xs font-semibold transition-colors shrink-0 cursor-pointer disabled:opacity-45"
                    >
                      <span>Bağlan</span>
                    </button>
                  </div>
                </div>
              )}

              <div className={nativeAvailable ? 'pt-3.5 border-t border-[var(--border-subtle)] space-y-3.5' : 'space-y-3.5'}>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] p-1 bg-[var(--bg-main)]">
                  <button
                    type="button"
                    aria-pressed={codeTab === 'send'}
                    onClick={() => {
                      setCodeTab('send');
                      setErrorMessage(null);
                      setResultMessage(null);
                    }}
                    className={`justify-center min-h-[34px] rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
                      codeTab === 'send'
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Kodla Gönder
                  </button>
                  <button
                    type="button"
                    aria-pressed={codeTab === 'receive'}
                    onClick={() => {
                      setCodeTab('receive');
                      setErrorMessage(null);
                      setResultMessage(null);
                    }}
                    className={`justify-center min-h-[34px] rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
                      codeTab === 'receive'
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Kodla Al
                  </button>
                </div>

                {codeTab === 'send' ? (
                  <div className="space-y-3">
                    <label className="block space-y-1.5 text-[var(--text-secondary)]">
                      <span className="text-[11px] font-medium">Cihaz Adı</span>
                      <input
                        type="text"
                        value={deviceName}
                        onChange={e => setDeviceName(e.target.value)}
                        className="w-full min-h-[38px] rounded-xl px-3.5 py-2 border border-[var(--border-subtle)] bg-[var(--bg-main)] text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]/60 transition-colors"
                      />
                    </label>
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                        Güvenlik PIN Kodu (6 Hane)
                      </span>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          aria-label="Güvenlik PIN Kodu"
                          value={pin}
                          maxLength={6}
                          onChange={e => setPin(e.target.value)}
                          className="flex-1 min-h-[40px] rounded-xl font-mono tracking-[0.25em] text-center text-sm font-bold px-3 py-2 border border-[var(--border-subtle)] bg-[var(--bg-main)] text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]/60 transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setPin(String(Math.floor(100000 + Math.random() * 900000)))}
                          className="inline-flex items-center justify-center min-h-[40px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent-primary)]/50 text-[var(--text-primary)] transition-colors cursor-pointer"
                          title="Yeni PIN üret"
                          aria-label="Yeni PIN üret"
                        >
                          <RefreshCw size={14} />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGenerate}
                      className="justify-center w-full min-h-[40px] rounded-xl bg-[var(--accent-button)] hover:opacity-90 text-[var(--on-accent)] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {busy
                        ? 'Hazırlanıyor…'
                        : paymentPlans.length > 0
                          ? `Aktarım Kodu Oluştur (${notes.length} Not, ${paymentPlans.length} Ödeme)`
                          : `Aktarım Kodu Oluştur (${notes.length} Not)`}
                    </button>

                    {syncToken && (
                      <div className="rounded-xl p-3.5 border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                            <ShieldCheck size={14} />
                            <span>Aktarım Hazır</span>
                          </span>
                          <button
                            type="button"
                            onClick={handleCopy}
                            className="inline-flex items-center gap-1.5 min-h-[30px] px-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-main)] hover:border-[var(--accent-primary)]/50 text-[11px] font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
                          >
                            {copied ? <Check size={12} /> : <Copy size={12} />}
                            <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
                          </button>
                        </div>
                        <div className="rounded-lg py-2.5 px-3 border border-[var(--border-subtle)] bg-[var(--bg-main)] text-center font-mono text-base font-bold tracking-[0.2em] text-[var(--text-primary)] select-all break-all">
                          {syncToken}
                        </div>
                        {syncAddress && (
                          <p className="text-[10.5px] text-[var(--text-muted)] font-mono text-center !m-0">
                            {syncAddress}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <label className="block space-y-1.5 text-[var(--text-secondary)]">
                      <span className="text-[11px] font-medium">Gönderen Cihazın PIN Kodu</span>
                      <input
                        type="text"
                        maxLength={6}
                        placeholder="Örn: 749201"
                        value={receivePin}
                        onChange={e => setReceivePin(e.target.value)}
                        className="w-full min-h-[40px] rounded-xl font-mono tracking-[0.25em] text-center text-sm font-bold px-3 py-2 border border-[var(--border-subtle)] bg-[var(--bg-main)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)]/60 transition-colors"
                      />
                    </label>
                    <label className="block space-y-1.5 text-[var(--text-secondary)]">
                      <span className="text-[11px] font-medium">Aktarım Kodu</span>
                      <input
                        type="text"
                        placeholder="Örn: 3kP9mQ2x"
                        value={inputToken}
                        onChange={e => setInputToken(e.target.value)}
                        className="w-full min-h-[40px] rounded-xl font-mono tracking-[0.18em] text-center text-sm font-bold px-3 py-2 border border-[var(--border-subtle)] bg-[var(--bg-main)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-primary)]/60 transition-colors"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleReceive}
                      className="inline-flex items-center justify-center gap-2 w-full min-h-[40px] rounded-xl bg-[var(--accent-button)] hover:opacity-90 text-[var(--on-accent)] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Download size={14} />
                      <span>{busy ? 'Alınıyor…' : 'Verileri Al ve Birleştir'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </PersonalDialog>
  );
};
