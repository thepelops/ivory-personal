import React, { useEffect, useState } from 'react';
import {
  Copy,
  Check,
  ShieldCheck,
  Download,
  Smartphone,
  Monitor,
  RefreshCw,
  Radio,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  Link2,
  Unlink,
  X,
  AlertCircle,
} from 'lucide-react';
import type { Note } from '../../types/note';
import type { PaymentEntry, PaymentPlan } from '../../types/payment';
import {
  computeShortCodeLocal,
  createLanSyncBundle,
  getDefaultLanDeviceName,
  parseAndMergeLanSyncBundle,
  parseManualLanAddress,
  type IncomingPairRequest,
  type LanLogoAssetData,
  type LanPeer,
  type LocalLanInfo,
  type TrustedLanPeer,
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
  trustedPeers?: TrustedLanPeer[];
  incomingPairRequest?: IncomingPairRequest | null;
  pendingPairDeviceIds?: string[];
  deviceName?: string;
  onRenameDevice?: (name: string) => void;
  autoSync?: boolean;
  onToggleAutoSync?: (value: boolean) => void;
  lastSyncNotice?: string;
  lastSyncError?: string;
  onSyncPeerNow?: (peer: LanPeer) => Promise<{ added: number; updated: number }>;
  onRequestPair?: (peer: LanPeer) => Promise<void>;
  onRespondPair?: (accept: boolean) => Promise<void>;
  onUnpairPeer?: (deviceId: string) => void;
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
  trustedPeers = [],
  incomingPairRequest = null,
  pendingPairDeviceIds = [],
  deviceName: propDeviceName,
  onRenameDevice,
  autoSync = false,
  onToggleAutoSync,
  lastSyncNotice,
  lastSyncError,
  onSyncPeerNow,
  onRequestPair,
  onRespondPair,
  onUnpairPeer,
  onApplyMergedNotes,
  onApplyMergedWorkspace,
  localLanInfo,
  onRescanPeers,
  onConnectManualIp,
}) => {
  const nativeAvailable = isNative();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [manualIpOpen, setManualIpOpen] = useState(false);
  const [codeTab, setCodeTab] = useState<'send' | 'receive'>('send');
  const [pin, setPin] = useState(() => String(Math.floor(100000 + Math.random() * 900000)));
  const [localDeviceName, setLocalDeviceName] = useState(() => propDeviceName || getDefaultLanDeviceName());
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(() => propDeviceName || localDeviceName);
  const [syncToken, setSyncToken] = useState('');
  const [syncAddress, setSyncAddress] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedLocalAddr, setCopiedLocalAddr] = useState(false);
  const [copiedFirewall, setCopiedFirewall] = useState(false);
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

  const activeDeviceName = propDeviceName || localDeviceName;
  const trustedById = new Set(trustedPeers.map(t => t.deviceId));
  const selfShortCode =
    localLanInfo?.shortCode ||
    (localLanInfo?.deviceId ? computeShortCodeLocal(localLanInfo.deviceId) : '------');
  const firewallCmd = `sudo firewall-cmd --permanent --add-port=${localLanInfo?.port || 53318}/tcp --add-port=53318/udp && sudo firewall-cmd --reload`;

  const formatErr = (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : typeof err === 'string' && err.trim() ? err : fallback;

  const handleSaveName = () => {
    const clean = nameDraft.trim() || getDefaultLanDeviceName();
    setLocalDeviceName(clean);
    setNameDraft(clean);
    setEditingName(false);
    onRenameDevice?.(clean);
  };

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
      const bundle = await createLanSyncBundle(notes, activeDeviceName, pin, {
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

  const handleCopyFirewallCmd = async () => {
    try {
      await navigator.clipboard.writeText(firewallCmd);
      setCopiedFirewall(true);
      soundEngine.playActionChime('low');
      setTimeout(() => setCopiedFirewall(false), 2000);
    } catch {
      setErrorMessage('Komut panoya kopyalanamadı.');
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
      setTimeout(() => setRescanning(false), 700);
    }
  };

  const handlePeerAction = async (peer: LanPeer) => {
    if (busy) return;
    const isPaired = Boolean(peer.paired || trustedById.has(peer.deviceId));
    if (!isPaired && onRequestPair) {
      try {
        setErrorMessage(null);
        setResultMessage(null);
        setBusy(true);
        await onRequestPair(peer);
        soundEngine.playActionChime('high');
      } catch (err) {
        setErrorMessage(formatErr(err, 'Eşleme isteği gönderilemedi.'));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!onSyncPeerNow) return;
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
      setErrorMessage('Geçerli bir IP:Port adresi girin (örn: 192.168.1.42:53318).');
      return;
    }
    try {
      setErrorMessage(null);
      setResultMessage(null);
      setBusy(true);
      const r = await onConnectManualIp(parsed.normalized);
      soundEngine.playTaskComplete();
      if (r.added > 0 || r.updated > 0) {
        setResultMessage(
          `[${formatTimestamp()}] ${parsed.normalized} ile eşitlendi: ${r.added} yeni not, ${r.updated} güncelleme.`
        );
      }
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

  const localEndpoint =
    localLanInfo?.ip && localLanInfo?.port
      ? `${localLanInfo.ip}:${localLanInfo.port}`
      : localLanInfo?.ip || '';

  const shownError = errorMessage || lastSyncError || localLanInfo?.discoveryError || null;

  return (
    <PersonalDialog
      title="Cihazları Eşitle"
      subtitle="Aynı Wi-Fi’daki cihazlarını eşle ve şifreli olarak eşitle."
      ariaLabel="Cihazları Eşitle"
      size="sm"
      fullscreenMobile
      bodyClassName="is-flush"
      onClose={onClose}
    >
      <div className="lan-sync-body">
        {incomingPairRequest && onRespondPair && (
          <div className="lan-sync-pair-prompt" role="alertdialog" aria-label="Eşleme isteği">
            <div className="lan-sync-pair-prompt-head">
              <ShieldCheck size={16} />
              <strong>Eşleme İsteği</strong>
            </div>
            <p className="lan-sync-pair-prompt-desc">
              <strong>{incomingPairRequest.deviceName}</strong> ({incomingPairRequest.ip}) bu cihazla eşleşmek istiyor.
              Doğrulama kodu: <span className="lan-sync-code-pill tabular-nums">{incomingPairRequest.shortCode}</span>
            </p>
            <div className="lan-sync-pair-prompt-actions">
              <button
                type="button"
                className="lan-sync-btn-primary"
                onClick={() => void onRespondPair(true)}
              >
                <Check size={14} />
                <span>Onayla ve Eşle</span>
              </button>
              <button
                type="button"
                className="lan-sync-btn-secondary"
                onClick={() => void onRespondPair(false)}
              >
                <X size={14} />
                <span>Reddet</span>
              </button>
            </div>
          </div>
        )}

        {shownError && (
          <div className="personal-alert is-error lan-sync-alert" role="alert">
            <AlertCircle size={14} style={{ flexShrink: 0 }} />
            <span>{shownError}</span>
          </div>
        )}

        {resultMessage && (
          <div className="personal-alert is-success lan-sync-alert" role="status">
            <span>{resultMessage}</span>
          </div>
        )}

        {lastSyncNotice && !resultMessage && (
          <div className="personal-alert is-success lan-sync-alert" role="status">
            <span>{lastSyncNotice}</span>
          </div>
        )}

        {nativeAvailable && (
          <>
            <section className="lan-sync-self-card" aria-label="Bu cihaz">
              <div className="lan-sync-self-top">
                <div className="lan-sync-self-meta">
                  <span className="lan-sync-eyebrow">BU CİHAZ · KOD: {selfShortCode}</span>
                  {editingName ? (
                    <div className="lan-sync-name-edit">
                      <input
                        type="text"
                        value={nameDraft}
                        maxLength={48}
                        autoFocus
                        aria-label="Cihaz adı"
                        onChange={e => setNameDraft(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleSaveName();
                          if (e.key === 'Escape') setEditingName(false);
                        }}
                        className="lan-sync-input"
                      />
                      <button type="button" className="lan-sync-btn-secondary" onClick={handleSaveName}>
                        Kaydet
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="lan-sync-device-name-btn"
                      title="Cihaz adını değiştir"
                      onClick={() => {
                        setNameDraft(activeDeviceName);
                        setEditingName(true);
                      }}
                    >
                      <strong className="lan-sync-device-name">{activeDeviceName}</strong>
                    </button>
                  )}
                  <span
                    className={`lan-sync-status-badge${localLanInfo?.active ? ' is-online' : ''}`}
                  >
                    <span className="lan-sync-status-dot" aria-hidden="true" />
                    <span>
                      {localLanInfo?.active
                        ? localLanInfo.scanning
                          ? 'Çevrimiçi · Alt ağ taranıyor…'
                          : `Çevrimiçi · Port ${localLanInfo.port ?? 53318}`
                        : 'Bağlantı bekleniyor'}
                    </span>
                  </span>
                </div>

                {onRescanPeers && (
                  <button
                    type="button"
                    disabled={rescanning || busy}
                    onClick={handleRescan}
                    className="lan-sync-scan-btn"
                  >
                    <RefreshCw size={13} className={rescanning || localLanInfo?.scanning ? 'lan-sync-spin' : ''} />
                    <span>{rescanning || localLanInfo?.scanning ? 'Taranıyor…' : 'Tara'}</span>
                  </button>
                )}
              </div>

              <div className="lan-sync-autosync-row">
                <div className="lan-sync-autosync-copy">
                  <span className="lan-sync-autosync-title">Otomatik eşitle</span>
                  <p className="lan-sync-autosync-desc">
                    Eşlenmiş cihazlarınla değişiklik oldukça şifreli eşitler
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSync}
                  aria-label="Otomatik eşitle"
                  className={`personal-sharp-switch${autoSync ? ' is-on' : ''}`}
                  onClick={() => onToggleAutoSync?.(!autoSync)}
                >
                  <span className="personal-sharp-switch-thumb" aria-hidden="true" />
                  <span className="personal-sharp-switch-text">
                    {autoSync ? 'Açık' : 'Kapalı'}
                  </span>
                </button>
              </div>
            </section>

            <section className="lan-sync-section" aria-label="Yakındaki cihazlar">
              <div className="lan-sync-section-head">
                <span className="lan-sync-section-title">
                  <Radio size={13} />
                  <span>YAKINDAKİ CİHAZLAR</span>
                </span>
                <span className="lan-sync-count-badge tabular-nums">{peers.length}</span>
              </div>

              {peers.length === 0 ? (
                <div className="lan-sync-empty">
                  <p className="lan-sync-empty-title">
                    {rescanning || localLanInfo?.scanning ? 'Yakındaki cihazlar taranıyor…' : 'Yakında cihaz bulunamadı'}
                  </p>
                  <p className="lan-sync-empty-desc">
                    Diğer cihazda <strong>Cihazları Eşitle</strong> penceresini (veya <strong>Otomatik eşitle</strong>&apos;yi) açın. Linux&apos;ta güvenlik duvarı 53318 portunu kapatıyor olabilir.
                  </p>
                </div>
              ) : (
                <div className="lan-sync-peer-list">
                  {peers.map(peer => {
                    const isMobilePeer = peer.platform === 'android' || peer.platform === 'ios' || /android|mobile|telefon/i.test(peer.deviceName);
                    const isPaired = Boolean(peer.paired || trustedById.has(peer.deviceId));
                    const isPending = pendingPairDeviceIds.includes(peer.deviceId);
                    const isSyncing = syncingPeerId === peer.deviceId;
                    return (
                      <div key={peer.deviceId} className={`lan-sync-peer-row${isPaired ? ' is-paired' : ''}`}>
                        <div className="lan-sync-peer-main">
                          <span className="lan-sync-peer-icon" aria-hidden="true">
                            {isMobilePeer ? (
                              <Smartphone size={15} strokeWidth={1.8} />
                            ) : (
                              <Monitor size={15} strokeWidth={1.8} />
                            )}
                          </span>
                          <div className="lan-sync-peer-copy">
                            <span className="lan-sync-peer-name">{peer.deviceName}</span>
                            <span className="lan-sync-peer-addr tabular-nums">
                              {peer.ip}:{peer.port}
                              {peer.shortCode ? ` · ${peer.shortCode}` : ''}
                              {isPaired ? ' · Eşlendi' : ''}
                            </span>
                          </div>
                        </div>
                        <div className="lan-sync-peer-actions">
                          {isPaired && onUnpairPeer && (
                            <button
                              type="button"
                              className="lan-sync-btn-icon"
                              title="Eşlemeyi kaldır"
                              aria-label="Eşlemeyi kaldır"
                              onClick={() => onUnpairPeer(peer.deviceId)}
                            >
                              <Unlink size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || isPending}
                            onClick={() => void handlePeerAction(peer)}
                            className={`lan-sync-peer-btn${isPaired ? ' is-paired' : ''}`}
                          >
                            {isPaired ? (
                              <RefreshCw size={12} className={isSyncing ? 'lan-sync-spin' : ''} />
                            ) : (
                              <Link2 size={12} />
                            )}
                            <span>
                              {isPending
                                ? 'Onay Bekleniyor…'
                                : isPaired
                                  ? isSyncing
                                    ? 'Eşitleniyor…'
                                    : 'Eşitle'
                                  : 'Eşle'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        <section className="lan-sync-accordion" aria-label="Gelişmiş bağlantı seçenekleri">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen(prev => !prev)}
            className="lan-sync-accordion-trigger"
          >
            <span className="lan-sync-accordion-title">
              <SlidersHorizontal size={14} />
              <span>Gelişmiş / Manuel Bağlantı</span>
            </span>
            {advancedOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>

          {advancedOpen && (
            <div className="lan-sync-accordion-body">
              {localEndpoint && (
                <div className="lan-sync-endpoint-row">
                  <span className="lan-sync-endpoint-label">Bu cihazın adresi</span>
                  <button
                    type="button"
                    onClick={handleCopyLocalAddress}
                    className="lan-sync-copy-chip"
                    title="Bağlantı adresini kopyala"
                    aria-label="Bağlantı adresini kopyala"
                  >
                    <span className="lan-sync-copy-chip-text">{localEndpoint}</span>
                    {copiedLocalAddr ? (
                      <Check size={12} aria-hidden="true" />
                    ) : (
                      <Copy size={12} aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}

              {nativeAvailable && (
                <div className="lan-sync-block">
                  <span className="lan-sync-field-label">Linux / Fedora Güvenlik Duvarı İzni (Tek Sefer)</span>
                  <div className="lan-sync-inline-row">
                    <code className="lan-sync-input is-mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' }}>
                      {firewallCmd}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyFirewallCmd()}
                      className="lan-sync-btn-secondary"
                      title="Komutu kopyala"
                    >
                      {copiedFirewall ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                  </div>
                </div>
              )}

              {nativeAvailable && onConnectManualIp && (
                <div className="lan-sync-block">
                  <button
                    type="button"
                    aria-expanded={manualIpOpen}
                    onClick={() => setManualIpOpen(prev => !prev)}
                    className="lan-sync-accordion-trigger"
                    style={{
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-elevated)',
                    }}
                  >
                    <span className="lan-sync-field-label" style={{ margin: 0 }}>
                      Manuel IP ile Eşle / Eşitle
                    </span>
                    {manualIpOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  {manualIpOpen && (
                    <div className="lan-sync-inline-row" style={{ marginTop: 8 }}>
                      <input
                        type="text"
                        aria-label="Manuel IP ve Port"
                        placeholder="192.168.1.42:53318"
                        value={manualAddress}
                        onChange={e => setManualAddress(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleManualConnect();
                          }
                        }}
                        className="lan-sync-input is-mono tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={busy || !manualAddress.trim()}
                        onClick={() => void handleManualConnect()}
                        className="lan-sync-btn-secondary"
                      >
                        <span>Bağlan</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className={`lan-sync-code-section${nativeAvailable ? ' has-divider' : ''}`}>
                <div className="lan-sync-tabs" role="group" aria-label="Kod aktarım yönü">
                  <button
                    type="button"
                    aria-pressed={codeTab === 'send'}
                    onClick={() => {
                      setCodeTab('send');
                      setErrorMessage(null);
                      setResultMessage(null);
                    }}
                    className={`lan-sync-tab${codeTab === 'send' ? ' is-active' : ''}`}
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
                    className={`lan-sync-tab${codeTab === 'receive' ? ' is-active' : ''}`}
                  >
                    Kodla Al
                  </button>
                </div>

                {codeTab === 'send' ? (
                  <div className="lan-sync-form">
                    <div className="lan-sync-field">
                      <span className="lan-sync-field-label">Güvenlik PIN Kodu (6 Hane)</span>
                      <div className="lan-sync-inline-row is-fixed">
                        <input
                          type="text"
                          aria-label="Güvenlik PIN Kodu"
                          value={pin}
                          maxLength={6}
                          onChange={e => setPin(e.target.value)}
                          className="lan-sync-input is-pin"
                        />
                        <button
                          type="button"
                          onClick={() => setPin(String(Math.floor(100000 + Math.random() * 900000)))}
                          className="lan-sync-btn-icon"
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
                      className="lan-sync-btn-primary"
                    >
                      {busy
                        ? 'Hazırlanıyor…'
                        : paymentPlans.length > 0
                          ? `Aktarım Kodu Oluştur (${notes.length} Not, ${paymentPlans.length} Ödeme)`
                          : `Aktarım Kodu Oluştur (${notes.length} Not)`}
                    </button>

                    {syncToken && (
                      <div className="lan-sync-token-card">
                        <div className="lan-sync-token-head">
                          <span className="lan-sync-token-title">
                            <ShieldCheck size={14} />
                            <span>Aktarım Hazır</span>
                          </span>
                          <button
                            type="button"
                            onClick={handleCopy}
                            className="lan-sync-copy-chip"
                          >
                            {copied ? <Check size={12} /> : <Copy size={12} />}
                            <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
                          </button>
                        </div>
                        <div className="lan-sync-token-value">{syncToken}</div>
                        {syncAddress && <p className="lan-sync-token-addr">{syncAddress}</p>}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="lan-sync-form">
                    <label className="lan-sync-field">
                      <span className="lan-sync-field-label">Gönderen Cihazın PIN Kodu</span>
                      <input
                        type="text"
                        maxLength={6}
                        placeholder="Örn: 749201"
                        value={receivePin}
                        onChange={e => setReceivePin(e.target.value)}
                        className="lan-sync-input is-pin"
                      />
                    </label>
                    <label className="lan-sync-field">
                      <span className="lan-sync-field-label">Aktarım Kodu</span>
                      <input
                        type="text"
                        placeholder="Örn: 3kP9mQ2x"
                        value={inputToken}
                        onChange={e => setInputToken(e.target.value)}
                        className="lan-sync-input is-code"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleReceive}
                      className="lan-sync-btn-primary"
                    >
                      <Download size={14} />
                      <span>{busy ? 'Alınıyor…' : 'Verileri Al ve Birleştir'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </PersonalDialog>
  );
};
