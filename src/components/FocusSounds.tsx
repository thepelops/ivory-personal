import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines,
  ChevronDown,
  CloudRain,
  Flame,
  Headphones,
  Leaf,
  LoaderCircle,
  Pause,
  Play,
  Square,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AMBIENT_TRACKS,
  METRONOME_TONES,
  focusAudio,
  isRecordedAmbient,
  safeMetronomeTone,
  type RecordedAmbient,
} from '../utils/focusAudio';
import type { AppSettings } from '../types/note';
import { useDialog } from '../utils/useDialog';

type Tab = 'ambient' | 'rhythm';

const TRACK_META: Record<RecordedAmbient, { title: string; caption: string; Icon: typeof CloudRain }> = {
  rain: { title: 'Yağmur', caption: 'Pencerede yumuşak yağmur', Icon: CloudRain },
  fireplace: { title: 'Şömine', caption: 'Sıcak çıtırtı', Icon: Flame },
  forest: { title: 'Orman', caption: 'Kuş ve yaprak sesi', Icon: Leaf },
  exam: { title: 'Sınav Odası', caption: 'Hafif salon ambiyansı', Icon: AudioLines },
};

const BPM_PRESETS = [50, 60, 80, 100, 120] as const;

const SCOPED_STYLES = `
  @keyframes fs-eq {
    0%, 100% { transform: scaleY(0.28); opacity: 0.55; }
    50% { transform: scaleY(1); opacity: 1; }
  }
  @keyframes fs-wave {
    0%, 100% { transform: scaleY(0.35); opacity: 0.45; }
    50% { transform: scaleY(1); opacity: 0.95; }
  }
  @keyframes fs-beat-ring {
    0% { transform: scale(1); opacity: 0.55; }
    100% { transform: scale(1.62); opacity: 0; }
  }
  @keyframes fs-beat-core {
    0% { transform: scale(1.16); }
    35% { transform: scale(0.96); }
    100% { transform: scale(1); }
  }
  @keyframes fs-spin {
    to { transform: rotate(360deg); }
  }
  .fs-spin {
    animation: fs-spin 1s linear infinite;
  }
  .fs-eq-bar {
    width: 2.5px;
    border-radius: 9999px;
    background: #d2d4d8;
    transform-origin: bottom;
    animation: fs-eq 1.15s ease-in-out infinite;
  }
  .fs-wave-bar {
    width: 2.5px;
    border-radius: 9999px;
    background: #d2d4d8;
    transform-origin: center;
    animation: fs-wave 1.3s ease-in-out infinite;
  }
  .fs-beat-ring {
    animation: fs-beat-ring var(--beat-duration, 1s) ease-out infinite;
  }
  .fs-beat-core {
    animation: fs-beat-core var(--beat-duration, 1s) ease-out infinite;
  }
  .fs-slider {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 20px;
    background: transparent;
    cursor: pointer;
    margin: 0;
  }
  .fs-slider:focus-visible {
    outline: none;
  }
  .fs-slider::-webkit-slider-runnable-track {
    height: 2px;
    border-radius: 9999px;
    background: linear-gradient(
      to right,
      #d2d4d8 0%,
      #d2d4d8 var(--fs-fill, 50%),
      #343434 var(--fs-fill, 50%),
      #343434 100%
    );
  }
  .fs-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 12px;
    height: 12px;
    border-radius: 9999px;
    background: #d2d4d8;
    border: 2px solid #121212;
    margin-top: -5px;
    transition: transform 0.15s ease, background-color 0.15s ease;
    box-shadow: 0 0 0 1px rgba(210, 212, 216, 0.2);
  }
  .fs-slider:hover::-webkit-slider-thumb,
  .fs-slider:focus-visible::-webkit-slider-thumb {
    transform: scale(1.18);
    background: #ffffff;
  }
  .fs-slider::-moz-range-track {
    height: 2px;
    border-radius: 9999px;
    background: #343434;
  }
  .fs-slider::-moz-range-progress {
    height: 2px;
    border-radius: 9999px;
    background: #d2d4d8;
  }
  .fs-slider::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border-radius: 9999px;
    background: #d2d4d8;
    border: 2px solid #121212;
    transition: transform 0.15s ease, background-color 0.15s ease;
  }
  .fs-slider:hover::-moz-range-thumb,
  .fs-slider:focus-visible::-moz-range-thumb {
    transform: scale(1.18);
    background: #ffffff;
  }
  .fs-credits-summary {
    list-style: none;
  }
  .fs-credits-summary::-webkit-details-marker {
    display: none;
  }
  details[open] .fs-credits-chevron {
    transform: rotate(180deg);
  }
  @media (prefers-reduced-motion: reduce) {
    .fs-eq-bar,
    .fs-wave-bar,
    .fs-beat-ring,
    .fs-beat-core {
      animation: none;
    }
  }
`;

function VolumeIcon({ value }: { value: number }) {
  if (value <= 0) return <VolumeX size={15} />;
  if (value < 0.5) return <Volume1 size={15} />;
  return <Volume2 size={15} />;
}

interface Props {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
}

export function FocusSounds({ settings, onUpdateSettings }: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('ambient');
  const state = useSyncExternalStore(focusAudio.subscribe, focusAudio.getSnapshot);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const ambientPanelId = useId();
  const rhythmPanelId = useId();

  const selected = isRecordedAmbient(settings.ambientSound) ? settings.ambientSound : 'rain';
  const bpm = settings.metronomeBpm ?? 60;
  const metronomeVolume = settings.metronomeVolume ?? 0.2;
  const metronomeTone = safeMetronomeTone(settings.metronomeTone);
  const ambientPlaying = state.ambientPlaying && !state.interrupted;
  const metronomePlaying = state.metronomePlaying && !state.interrupted;
  const active = state.ambientPlaying || state.metronomePlaying;
  const anyActiveOrLoading = active || state.loading || state.metronomeLoading;

  const currentTrackId = state.ambientPlaying && state.ambient ? state.ambient : selected;
  const currentMeta = TRACK_META[currentTrackId];
  const currentVolumePct = Math.round(settings.ambientVolume * 100);
  const metronomeVolumePct = Math.round(metronomeVolume * 100);
  const bpmFillPct = ((bpm - 40) / (140 - 40)) * 100;

  const update = (changes: Partial<AppSettings>) => onUpdateSettings({ ...settings, ...changes });
  useDialog(open, panel, () => setOpen(false));

  useEffect(() => {
    focusAudio.configure(settings.ambientVolume, metronomeVolume, bpm, metronomeTone);
  }, [settings.ambientVolume, metronomeVolume, bpm, metronomeTone]);

  useEffect(() => {
    window.addEventListener('pagehide', focusAudio.stopAll);
    return () => {
      window.removeEventListener('pagehide', focusAudio.stopAll);
      focusAudio.dispose();
    };
  }, []);

  useEffect(() => {
    const handleOpen = () => setOpen(true);
    window.addEventListener('ivory:open-focus-sounds', handleOpen);
    return () => window.removeEventListener('ivory:open-focus-sounds', handleOpen);
  }, []);

  const handleCardClick = (type: RecordedAmbient) => {
    const isCurrentActive = (state.ambientPlaying && state.ambient === type) || (state.loading && selected === type);
    if (isCurrentActive) {
      focusAudio.stopAmbient();
      return;
    }
    update({ ambientSound: type });
    void focusAudio.playAmbient(type);
  };

  const toggleAmbientPlayback = () => {
    if (state.ambientPlaying || state.loading) {
      focusAudio.stopAmbient();
    } else {
      void focusAudio.playAmbient(selected);
    }
  };

  const toggleMetronome = () => {
    if (state.metronomePlaying || state.metronomeLoading) {
      focusAudio.stopMetronome();
    } else {
      void focusAudio.playMetronome();
    }
  };

  const heroSubtitle = state.loading
    ? 'Ses hazırlanıyor…'
    : state.interrupted && state.ambientPlaying
      ? 'Ses tarayıcı tarafından duraklatıldı'
      : state.ambientPlaying
        ? 'Sakin akış çalıyor'
        : 'Odaklanman için hazır';

  const activeToneObj = METRONOME_TONES.find(t => t.id === metronomeTone);

  return (
    <>
      <button
        type="button"
        className={`app-system-button studio-sound-trigger ${active && !state.interrupted ? 'is-playing' : ''}`}
        aria-label="Ortam seslerini aç"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={active ? 'Ortam sesleri · Ses açık' : 'Ortam sesleri'}
        onClick={() => setOpen(true)}
      >
        <Headphones />
        <span className="studio-sound-indicator" aria-hidden="true" />
      </button>

      {open &&
        createPortal(
          <div className="studio-sound-backdrop" onClick={() => setOpen(false)}>
            <style>{SCOPED_STYLES}</style>
            <div
              ref={panel}
              className="studio-sound-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              tabIndex={-1}
              onClick={event => event.stopPropagation()}
            >
              {/* Header */}
              <header className="flex items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="flex items-center justify-center shrink-0 rounded-full"
                    style={{ width: 30, height: 30, background: '#1c1c1c', border: '1px solid #2a2a2e', color: '#d2d4d8' }}
                    aria-hidden="true"
                  >
                    <Headphones size={14} />
                  </span>
                  <h2
                    id={titleId}
                    className="truncate"
                    style={{ margin: 0, fontSize: '15px', fontWeight: 600, letterSpacing: '-0.015em', color: '#d2d4d8' }}
                  >
                    Ortam Sesleri
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Ortam seslerini kapat"
                  onClick={() => setOpen(false)}
                  className="studio-sound-close-btn flex items-center justify-center shrink-0 rounded-full transition-colors cursor-pointer"
                  style={{
                    color: '#8f9298',
                    background: 'transparent',
                    border: '1px solid transparent',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = '#1c1c1c';
                    e.currentTarget.style.color = '#d2d4d8';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = 'transparent';
                    e.currentTarget.style.color = '#8f9298';
                  }}
                >
                  <X size={16} />
                </button>
              </header>

              {/* Segmented Tabs: Ortam | Ritim */}
              <div
                role="tablist"
                aria-label="Ses paneli sekmeleri"
                className="grid grid-cols-2 p-1 rounded-xl mb-4"
                style={{ background: '#181818', border: '1px solid #2a2a2e' }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'ambient'}
                  aria-controls={ambientPanelId}
                  onClick={() => setTab('ambient')}
                  className="relative flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-all cursor-pointer"
                  style={{
                    background: tab === 'ambient' ? '#2a2a2e' : 'transparent',
                    color: tab === 'ambient' ? '#d2d4d8' : '#85888e',
                    border: 'none',
                  }}
                >
                  <span>Ortam</span>
                  {ambientPlaying && tab !== 'ambient' && (
                    <span
                      aria-hidden="true"
                      className="rounded-full"
                      style={{ width: 5, height: 5, background: '#d2d4d8' }}
                    />
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'rhythm'}
                  aria-controls={rhythmPanelId}
                  onClick={() => setTab('rhythm')}
                  className="relative flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-all cursor-pointer"
                  style={{
                    background: tab === 'rhythm' ? '#2a2a2e' : 'transparent',
                    color: tab === 'rhythm' ? '#d2d4d8' : '#85888e',
                    border: 'none',
                  }}
                >
                  <span>Ritim</span>
                  {metronomePlaying && tab !== 'rhythm' && (
                    <span
                      aria-hidden="true"
                      className="rounded-full"
                      style={{ width: 5, height: 5, background: '#d2d4d8' }}
                    />
                  )}
                </button>
              </div>

              {/* ORTAM TAB */}
              {tab === 'ambient' && (
                <div id={ambientPanelId} role="tabpanel" className="flex flex-col gap-3.5">
                  {/* Now Playing Hero Bar */}
                  <div
                    className="flex items-center gap-3 p-3.5 rounded-2xl"
                    style={{
                      background: '#181818',
                      border: ambientPlaying ? '1px solid #343434' : '1px solid #232326',
                    }}
                  >
                    <div
                      className="flex items-center justify-center gap-[3px] shrink-0 rounded-xl"
                      style={{ width: 42, height: 42, background: '#121212', border: '1px solid #2a2a2e' }}
                      aria-hidden="true"
                    >
                      {ambientPlaying ? (
                        <>
                          <span className="fs-wave-bar" style={{ height: 12, animationDelay: '0s' }} />
                          <span className="fs-wave-bar" style={{ height: 20, animationDelay: '0.18s' }} />
                          <span className="fs-wave-bar" style={{ height: 15, animationDelay: '0.36s' }} />
                          <span className="fs-wave-bar" style={{ height: 10, animationDelay: '0.54s' }} />
                        </>
                      ) : state.loading ? (
                        <LoaderCircle size={17} className="fs-spin" style={{ color: '#d2d4d8' }} />
                      ) : (
                        <currentMeta.Icon size={17} style={{ color: '#9c9fa6' }} />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div
                        className="truncate"
                        style={{ fontSize: '13.5px', fontWeight: 600, color: '#d2d4d8', lineHeight: 1.3 }}
                      >
                        {currentMeta.title}
                      </div>
                      <div
                        role="status"
                        className="truncate mt-0.5"
                        style={{ fontSize: '11.5px', color: ambientPlaying ? '#a7aab1' : '#787b82', lineHeight: 1.3 }}
                      >
                        {heroSubtitle}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={toggleAmbientPlayback}
                      aria-label={state.loading ? 'Yüklemeyi iptal et' : state.ambientPlaying ? 'Ortamı duraklat' : 'Ortamı başlat'}
                      className="flex items-center justify-center shrink-0 rounded-full transition-transform active:scale-95 cursor-pointer"
                      style={{
                        width: 40,
                        height: 40,
                        background: state.ambientPlaying ? '#d2d4d8' : '#2a2a2e',
                        color: state.ambientPlaying ? '#121212' : '#d2d4d8',
                        border: state.ambientPlaying ? '1px solid #d2d4d8' : '1px solid #343434',
                      }}
                    >
                      {state.loading ? (
                        <LoaderCircle size={16} className="fs-spin" />
                      ) : state.ambientPlaying ? (
                        <Pause size={16} fill="currentColor" />
                      ) : (
                        <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                      )}
                    </button>
                  </div>

                  {/* 2x2 Scene Card Grid */}
                  <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Atmosfer sahneleri">
                    {AMBIENT_TRACKS.map(track => {
                      const meta = TRACK_META[track.id];
                      const Icon = meta.Icon;
                      const isSelected = selected === track.id;
                      const isPlayingThis = state.ambientPlaying && state.ambient === track.id;
                      const isLoadingThis = state.loading && selected === track.id;
                      const isHighlighted = isPlayingThis || (!state.ambientPlaying && isSelected);

                      return (
                        <button
                          key={track.id}
                          type="button"
                          aria-pressed={isPlayingThis || isSelected}
                          onClick={() => handleCardClick(track.id)}
                          className="flex flex-col items-start text-left p-3.5 rounded-2xl transition-all cursor-pointer"
                          style={{
                            minHeight: 92,
                            background: isHighlighted ? '#1c1c1c' : '#181818',
                            border: isPlayingThis
                              ? '1px solid #d2d4d8'
                              : isSelected
                                ? '1px solid rgba(210, 212, 216, 0.45)'
                                : '1px solid #2a2a2e',
                            boxShadow: isPlayingThis ? '0 0 0 1px rgba(210, 212, 216, 0.18)' : 'none',
                          }}
                        >
                          <div className="flex items-center justify-between w-full mb-3">
                            <span
                              className="flex items-center justify-center rounded-lg"
                              style={{
                                width: 30,
                                height: 30,
                                background: isPlayingThis ? '#d2d4d8' : '#121212',
                                color: isPlayingThis ? '#121212' : isSelected ? '#d2d4d8' : '#8d9096',
                                border: isPlayingThis ? '1px solid #d2d4d8' : '1px solid #2a2a2e',
                              }}
                            >
                              {isLoadingThis ? <LoaderCircle size={15} className="fs-spin" /> : <Icon size={15} />}
                            </span>

                            {isPlayingThis && !state.interrupted && (
                              <span className="flex items-end gap-[2.5px] h-3.5" aria-hidden="true">
                                <span className="fs-eq-bar" style={{ height: 10, animationDelay: '0s' }} />
                                <span className="fs-eq-bar" style={{ height: 14, animationDelay: '0.2s' }} />
                                <span className="fs-eq-bar" style={{ height: 8, animationDelay: '0.4s' }} />
                              </span>
                            )}
                          </div>

                          <strong
                            className="block w-full truncate"
                            style={{ fontSize: '13px', fontWeight: 600, color: '#d2d4d8', lineHeight: 1.25 }}
                          >
                            {meta.title}
                          </strong>
                          <span
                            className="block w-full mt-1"
                            style={{ fontSize: '11px', color: '#7e8187', lineHeight: 1.35 }}
                          >
                            {meta.caption}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Minimal Master Volume Control */}
                  <div
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl"
                    style={{ background: '#181818', border: '1px solid #232326' }}
                  >
                    <span className="shrink-0" style={{ color: currentVolumePct === 0 ? '#66686e' : '#9c9fa6' }}>
                      <VolumeIcon value={settings.ambientVolume} />
                    </span>
                    <input
                      aria-label="Ortam ses seviyesi"
                      type="range"
                      min="0"
                      max="100"
                      value={currentVolumePct}
                      onChange={event => update({ ambientVolume: Number(event.target.value) / 100 })}
                      className="fs-slider flex-1"
                      style={{ '--fs-fill': `${currentVolumePct}%` } as CSSProperties}
                    />
                    <output
                      className="shrink-0 text-right tabular-nums"
                      style={{ width: 34, fontSize: '11.5px', fontWeight: 500, color: '#d2d4d8' }}
                    >
                      {currentVolumePct}%
                    </output>
                  </div>
                </div>
              )}

              {/* RİTİM (METRONOM) TAB */}
              {tab === 'rhythm' && (
                <div id={rhythmPanelId} role="tabpanel" className="flex flex-col gap-3.5">
                  {/* Beat Hero */}
                  <div
                    className="flex items-center justify-between gap-3 p-4 rounded-2xl"
                    style={{
                      background: '#181818',
                      border: metronomePlaying ? '1px solid #343434' : '1px solid #232326',
                    }}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className="relative flex items-center justify-center shrink-0"
                        style={{ width: 44, height: 44, '--beat-duration': `${60 / bpm}s` } as CSSProperties}
                        aria-hidden="true"
                      >
                        {metronomePlaying && (
                          <span
                            className="fs-beat-ring absolute inset-0 rounded-full"
                            style={{ border: '1px solid #d2d4d8' }}
                          />
                        )}
                        <span
                          className={`rounded-full ${metronomePlaying ? 'fs-beat-core' : ''}`}
                          style={{
                            width: 18,
                            height: 18,
                            background: metronomePlaying ? '#d2d4d8' : '#343434',
                            transition: 'background-color 0.2s ease',
                          }}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1.5">
                          <span
                            className="tabular-nums"
                            style={{ fontSize: '26px', fontWeight: 600, color: '#d2d4d8', lineHeight: 1, letterSpacing: '-0.03em' }}
                          >
                            {bpm}
                          </span>
                          <span style={{ fontSize: '11px', fontWeight: 500, color: '#7e8187', letterSpacing: '0.04em' }}>
                            BPM
                          </span>
                        </div>
                        <div
                          role="status"
                          className="mt-1 truncate"
                          style={{ fontSize: '11px', color: metronomePlaying ? '#a7aab1' : '#787b82' }}
                        >
                          {state.metronomeLoading
                            ? 'Ritim hazırlanıyor…'
                            : metronomePlaying
                              ? 'Ritim açık'
                              : 'Başlatmak için dokun'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={toggleMetronome}
                      aria-label={state.metronomePlaying || state.metronomeLoading ? 'Metronomu durdur' : 'Metronomu başlat'}
                      aria-pressed={state.metronomePlaying || state.metronomeLoading}
                      className="flex items-center justify-center shrink-0 rounded-full transition-transform active:scale-95 cursor-pointer"
                      style={{
                        width: 42,
                        height: 42,
                        background: state.metronomePlaying ? '#d2d4d8' : '#2a2a2e',
                        color: state.metronomePlaying ? '#121212' : '#d2d4d8',
                        border: state.metronomePlaying ? '1px solid #d2d4d8' : '1px solid #343434',
                      }}
                    >
                      {state.metronomeLoading ? (
                        <LoaderCircle size={16} className="fs-spin" />
                      ) : state.metronomePlaying ? (
                        <Pause size={16} fill="currentColor" />
                      ) : (
                        <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                      )}
                    </button>
                  </div>

                  {/* Quick BPM Presets + Slider */}
                  <div
                    className="flex flex-col gap-3 p-3.5 rounded-2xl"
                    style={{ background: '#181818', border: '1px solid #232326' }}
                  >
                    <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Hızlı tempo seçimi">
                      {BPM_PRESETS.map(preset => {
                        const isCurrent = bpm === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            aria-pressed={isCurrent}
                            onClick={() => update({ metronomeBpm: preset })}
                            className="py-1.5 rounded-lg text-xs font-medium tabular-nums transition-colors cursor-pointer"
                            style={{
                              background: isCurrent ? '#d2d4d8' : '#121212',
                              color: isCurrent ? '#121212' : '#9c9fa6',
                              border: isCurrent ? '1px solid #d2d4d8' : '1px solid #2a2a2e',
                            }}
                          >
                            {preset}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="tabular-nums" style={{ fontSize: '10.5px', color: '#6e7177' }}>40</span>
                      <input
                        aria-label="Metronom temposu"
                        type="range"
                        min="40"
                        max="140"
                        value={bpm}
                        onChange={event => update({ metronomeBpm: Number(event.target.value) })}
                        className="fs-slider flex-1"
                        style={{ '--fs-fill': `${bpmFillPct}%` } as CSSProperties}
                      />
                      <span className="tabular-nums" style={{ fontSize: '10.5px', color: '#6e7177' }}>140</span>
                    </div>
                  </div>

                  {/* Segmented Tone Picker */}
                  <div className="flex flex-col gap-1.5">
                    <div
                      role="group"
                      aria-label="Metronom tonu"
                      className="grid grid-cols-3 p-1 rounded-xl"
                      style={{ background: '#181818', border: '1px solid #2a2a2e' }}
                    >
                      {METRONOME_TONES.map(tone => {
                        const isCurrent = metronomeTone === tone.id;
                        return (
                          <button
                            key={tone.id}
                            type="button"
                            aria-pressed={isCurrent}
                            onClick={() => update({ metronomeTone: safeMetronomeTone(tone.id) })}
                            className="py-2 px-1 rounded-lg text-xs font-medium transition-all cursor-pointer truncate"
                            style={{
                              background: isCurrent ? '#2a2a2e' : 'transparent',
                              color: isCurrent ? '#d2d4d8' : '#7e8187',
                              border: 'none',
                            }}
                          >
                            {tone.label}
                          </button>
                        );
                      })}
                    </div>
                    {activeToneObj && (
                      <p className="px-1 m-0" style={{ fontSize: '11px', color: '#787b82' }}>
                        {activeToneObj.description}
                      </p>
                    )}
                  </div>

                  {/* Metronome Volume Slider */}
                  <div
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl"
                    style={{ background: '#181818', border: '1px solid #232326' }}
                  >
                    <span className="shrink-0" style={{ color: metronomeVolumePct === 0 ? '#66686e' : '#9c9fa6' }}>
                      <VolumeIcon value={metronomeVolume} />
                    </span>
                    <input
                      aria-label="Metronom ses seviyesi"
                      type="range"
                      min="0"
                      max="100"
                      value={metronomeVolumePct}
                      onChange={event => update({ metronomeVolume: Number(event.target.value) / 100 })}
                      className="fs-slider flex-1"
                      style={{ '--fs-fill': `${metronomeVolumePct}%` } as CSSProperties}
                    />
                    <output
                      className="shrink-0 text-right tabular-nums"
                      style={{ width: 34, fontSize: '11.5px', fontWeight: 500, color: '#d2d4d8' }}
                    >
                      {metronomeVolumePct}%
                    </output>
                  </div>
                </div>
              )}

              {/* Interrupted Banner */}
              {state.interrupted && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 flex-wrap mt-3 px-3 py-2.5 rounded-xl"
                  style={{ background: '#1c1c1c', border: '1px solid #343434', fontSize: '11.5px', color: '#d2d4d8' }}
                >
                  <span className="min-w-0">Tarayıcı sesi duraklattı.</span>
                  <button
                    type="button"
                    onClick={() => void focusAudio.resume()}
                    className="shrink-0 px-2.5 py-1 rounded-lg font-medium cursor-pointer"
                    style={{ background: '#d2d4d8', color: '#121212', fontSize: '11px', border: 'none' }}
                  >
                    Sesi sürdür
                  </button>
                </div>
              )}

              {/* Error Message */}
              {state.error && (
                <p
                  role="alert"
                  className="mt-3 px-3 py-2 rounded-xl m-0"
                  style={{
                    background: '#1c1c1c',
                    border: '1px solid #343434',
                    fontSize: '11.5px',
                    color: '#d2d4d8',
                    lineHeight: 1.45,
                  }}
                >
                  {state.error}
                </p>
              )}

              {/* Subtle Stop All when playing */}
              {anyActiveOrLoading && (
                <div className="flex items-center justify-between mt-3.5 pt-3" style={{ borderTop: '1px solid #222225' }}>
                  <span style={{ fontSize: '11px', color: '#6e7177' }}>
                    Panel kapansa da çalmaya devam eder
                  </span>
                  <button
                    type="button"
                    onClick={focusAudio.stopAll}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer shrink-0"
                    style={{
                      background: '#1c1c1c',
                      border: '1px solid #2a2a2e',
                      color: '#d2d4d8',
                      fontSize: '11px',
                    }}
                  >
                    <Square size={10} fill="currentColor" />
                    Durdur
                  </button>
                </div>
              )}

              {/* Discreet License / Credits Footer */}
              <details
                className="mt-3 pt-2.5"
                style={{ borderTop: anyActiveOrLoading ? 'none' : '1px solid #1e1e21' }}
              >
                <summary
                  className="fs-credits-summary flex items-center justify-center gap-1 cursor-pointer select-none py-1"
                  style={{ fontSize: '10.5px', color: '#63666c' }}
                >
                  <span>Ses kaynakları</span>
                  <ChevronDown size={11} className="fs-credits-chevron transition-transform" />
                </summary>
                <div
                  className="flex flex-col gap-1.5 mt-2 p-2.5 rounded-xl"
                  style={{ background: '#181818', border: '1px solid #232326', fontSize: '10.5px', color: '#82858c', lineHeight: 1.5 }}
                >
                  <p className="m-0" style={{ color: '#9c9fa6' }}>
                    Ortam kayıtları Freesound’dan (CC0). Metronom örnekleri biner88/metronome projesinden (BSD-3-Clause).
                  </p>
                  {AMBIENT_TRACKS.map(track => (
                    <a
                      key={track.id}
                      href={track.source}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline-offset-2 hover:underline"
                      style={{ color: '#a7aab1' }}
                    >
                      {TRACK_META[track.id].title} · {track.author}
                    </a>
                  ))}
                  {METRONOME_TONES.map(track => (
                    <a
                      key={track.id}
                      href={track.source}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline-offset-2 hover:underline"
                      style={{ color: '#a7aab1' }}
                    >
                      Metronom / {track.label} · {track.author}
                    </a>
                  ))}
                  <a
                    href="/audio/metronome/LICENSE.txt"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline-offset-2 hover:underline"
                    style={{ color: '#a7aab1' }}
                  >
                    Metronom örneklerinin lisansı
                  </a>
                </div>
              </details>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
