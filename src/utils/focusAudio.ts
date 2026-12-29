import type { MetronomeTone } from '../types/note';

export const AMBIENT_TRACKS = [
  { id: 'rain', label: 'Pencerede yağmur', description: 'Cama düşen damlalar', file: '/audio/rain-v1.mp3', author: 'Northern Rebel', source: 'https://freesound.org/people/Northern%20Rebel/sounds/54964/' },
  { id: 'fireplace', label: 'Şömine', description: 'Sıcak odun çıtırtıları', file: '/audio/fireplace-v1.mp3', author: 'BonnyOrbit', source: 'https://freesound.org/people/BonnyOrbit/sounds/484337/' },
  { id: 'forest', label: 'Orman', description: 'Rüzgâr ve yaprak hışırtısı', file: '/audio/forest-v1.mp3', author: 'Anya_Media', source: 'https://freesound.org/people/Anya_Media/sounds/523389/' },
  { id: 'exam', label: 'Sınav ortamı', description: 'Kâğıt, kalem ve oda sesleri', file: '/audio/exam-v1.mp3', author: 'Group39', source: 'https://freesound.org/people/Group39/sounds/708407/' },
] as const;

export type RecordedAmbient = typeof AMBIENT_TRACKS[number]['id'];
export const isRecordedAmbient = (value: unknown): value is RecordedAmbient => AMBIENT_TRACKS.some(track => track.id === value);
export const safeVolume = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
export const safeTempo = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(140, Math.max(40, value))) : 60;
export const METRONOME_TONES = [
  { id: 'woodblock', label: 'Tahta', description: 'Kısa bir ahşap blok vuruşu.', file: '/audio/metronome/woodblock-v3.wav', author: 'biner88/metronome', source: 'https://github.com/biner88/metronome/blob/1d40c6bf1762f0b6f83dc7a8f694c8e3ba751c36/example/assets/audio/woodblock_high44_wav.wav' },
  { id: 'claves', label: 'Claves', description: 'Daha ince, hızlı sönen bir tık.', file: '/audio/metronome/claves-v3.wav', author: 'biner88/metronome', source: 'https://github.com/biner88/metronome/blob/1d40c6bf1762f0b6f83dc7a8f694c8e3ba751c36/example/assets/audio/claves44_wav.wav' },
  { id: 'low', label: 'Pes vuruş', description: 'Bas davuldan kısa, tok bir vuruş.', file: '/audio/metronome/low-v3.wav', author: 'biner88/metronome', source: 'https://github.com/biner88/metronome/blob/1d40c6bf1762f0b6f83dc7a8f694c8e3ba751c36/example/assets/audio/base44_wav.wav' },
] as const;
export const safeMetronomeTone = (value: unknown): MetronomeTone => METRONOME_TONES.find(tone => tone.id === value)?.id ?? 'woodblock';

interface Playback { source: AudioBufferSourceNode; gain: GainNode; startedAt?: number; }
interface AudioState {
  ambient: RecordedAmbient | null;
  ambientPlaying: boolean;
  loading: boolean;
  metronomePlaying: boolean;
  metronomeLoading: boolean;
  metronomeTone: MetronomeTone | null;
  interrupted: boolean;
  error: string;
}

class FocusAudioEngine {
  private context: AudioContext | null = null;
  private ambient: Playback | null = null;
  private metronome: Playback | null = null;
  private ticks = new Map<MetronomeTone, ArrayBuffer>();
  private cache = new Map<RecordedAmbient, ArrayBuffer>();
  private decodedTicks = new Map<MetronomeTone, AudioBuffer>();
  private decodedCache = new Map<RecordedAmbient, AudioBuffer>();
  private releaseTimer: number | null = null;
  private request: AbortController | null = null;
  private metronomeRequest: AbortController | null = null;
  private retiringTicks = new Set<Playback>();
  private generation = 0;
  private metronomeGeneration = 0;
  private volume = 0.4;
  private tickVolume = 0.2;
  private tempo = 60;
  private tone: MetronomeTone = 'woodblock';
  private listeners = new Set<() => void>();
  private refCount = 0;
  private pageHideRegistered = false;
  private state: AudioState = { ambient: null, ambientPlaying: false, loading: false, metronomePlaying: false, metronomeLoading: false, metronomeTone: null, interrupted: false, error: '' };

  private handlePageHide = () => {
    this.dispose();
  };

  private ensurePageHideListener() {
    if (this.pageHideRegistered || typeof window === 'undefined') return;
    this.pageHideRegistered = true;
    window.addEventListener('pagehide', this.handlePageHide);
  }

  public acquire = (): (() => void) => {
    this.ensurePageHideListener();
    this.refCount += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.release();
    };
  };

  public release = () => {
    if (this.refCount > 0) this.refCount -= 1;
    // Never dispose on component unmount so active playback persists across workspace navigation.
    if (this.refCount === 0) {
      this.releaseContextIfIdle(0);
    }
  };

  public getRefCount = () => this.refCount;

  public subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  public getSnapshot = () => this.state;
  private update(changes: Partial<AudioState>) {
    this.state = { ...this.state, ...changes };
    this.listeners.forEach(listener => listener());
  }

  private clearReleaseTimer() {
    if (this.releaseTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.releaseTimer);
    }
    this.releaseTimer = null;
  }

  private releaseContextIfIdle(delayMs = 0) {
    if (this.ambient || this.metronome || this.request || this.metronomeRequest) return;
    this.clearReleaseTimer();
    const closeNow = () => {
      this.releaseTimer = null;
      if (this.ambient || this.metronome || this.request || this.metronomeRequest) return;
      const context = this.context;
      this.context = null;
      this.retiringTicks.clear();
      this.decodedCache.clear();
      this.decodedTicks.clear();
      if (context && context.state !== 'closed') {
        context.onstatechange = null;
        void context.close().catch(() => undefined);
      }
    };
    if (delayMs <= 0 || typeof window === 'undefined') {
      closeNow();
    } else {
      this.releaseTimer = window.setTimeout(closeNow, delayMs);
    }
  }

  private async unlock() {
    this.ensurePageHideListener();
    this.clearReleaseTimer();
    if (!this.context || this.context.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('AudioNotSupported');
      this.context = new AudioCtx({ latencyHint: 'playback' });
      this.decodedCache.clear();
      this.decodedTicks.clear();
      this.context.onstatechange = () => {
        this.update({ interrupted: !!this.context && this.context.state !== 'running' && (this.state.ambientPlaying || this.state.metronomePlaying) });
      };
    }
    const context = this.context;
    // Called directly from a play button; preferences never start playback.
    if (context.state !== 'running') await context.resume();
    if (context.state !== 'running') throw new Error('Audio unavailable');
    this.update({ interrupted: false });
    return context;
  }

  public configure(ambientVolume: number, metronomeVolume: number, bpm: number, tone: MetronomeTone = 'woodblock') {
    this.volume = safeVolume(ambientVolume, 0.4);
    this.tickVolume = safeVolume(metronomeVolume, 0.2);
    const nextTempo = safeTempo(bpm);
    const nextTone = safeMetronomeTone(tone);
    const tempoChanged = nextTempo !== this.tempo;
    const toneChanged = nextTone !== this.tone;
    this.tempo = nextTempo;
    this.tone = nextTone;
    const context = this.context;
    if (context) {
      if (this.ambient) {
        this.holdGain(this.ambient.gain, context.currentTime);
        this.ambient.gain.gain.linearRampToValueAtTime(this.volume, context.currentTime + 0.12);
      }
      if (this.metronome) {
        this.holdGain(this.metronome.gain, context.currentTime);
        this.metronome.gain.gain.linearRampToValueAtTime(this.tickVolume * 0.35, context.currentTime + 0.04);
      }
      if (tempoChanged && this.metronome) this.replaceMetronome(this.metronome.source.buffer!);
    }
    if (toneChanged && (this.metronome || this.state.metronomeLoading)) void this.playMetronome();
  }

  private holdGain(gain: GainNode, now: number) {
    if (typeof gain.gain.cancelAndHoldAtTime === 'function') gain.gain.cancelAndHoldAtTime(now);
    else {
      const value = gain.gain.value;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(value, now);
    }
  }

  private fadeStop(playback: Playback | null, immediate = false) {
    if (!playback || !this.context) return;
    const now = this.context.currentTime;
    this.holdGain(playback.gain, now);
    playback.gain.gain.linearRampToValueAtTime(0, now + (immediate ? 0.01 : 0.35));
    playback.source.onended = () => { playback.source.disconnect(); playback.gain.disconnect(); this.retiringTicks.delete(playback); };
    playback.source.stop(now + (immediate ? 0.02 : 0.4));
  }

  public async playAmbient(type: RecordedAmbient) {
    this.request?.abort();
    const generation = ++this.generation;
    const request = new AbortController();
    this.request = request;
    this.update({ loading: true, error: '' });
    try {
      const context = await this.unlock();
      if (generation !== this.generation) return;
      let buffer = this.decodedCache.get(type);
      if (!buffer) {
        let raw = this.cache.get(type);
        if (!raw) {
          const track = AMBIENT_TRACKS.find(track => track.id === type)!;
          const response = await fetch(track.file, { signal: request.signal });
          if (!response.ok) throw new Error('Audio fetch failed');
          raw = await response.arrayBuffer();
          if (generation !== this.generation) return;
          if (this.cache.size >= 2) this.cache.delete(this.cache.keys().next().value!);
          this.cache.set(type, raw);
        }
        buffer = await context.decodeAudioData(raw.slice(0));
        if (generation !== this.generation) return;
        // Limit decoded memory to two tracks, regardless of library size.
        if (this.decodedCache.size >= 2) this.decodedCache.delete(this.decodedCache.keys().next().value!);
        this.decodedCache.set(type, buffer);
      }
      if (generation !== this.generation) return;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.setValueAtTime(0, context.currentTime);
      gain.gain.linearRampToValueAtTime(this.volume, context.currentTime + 0.5);
      source.connect(gain).connect(context.destination);
      source.start();
      this.fadeStop(this.ambient);
      this.ambient = { source, gain };
      this.request = null;
      this.update({ ambient: type, ambientPlaying: true, loading: false });
    } catch (error) {
      if (generation !== this.generation) return;
      this.request = null;
      this.update({ loading: false, error: error instanceof Error && error.message === 'AudioNotSupported' ? 'Bu tarayıcı ortam seslerini desteklemiyor.' : 'Ortam sesi yüklenemedi. Bağlantını kontrol edip yeniden deneyebilirsin.' });
      this.releaseContextIfIdle(0);
    }
  }

  public stopAmbient(immediate = false) {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.fadeStop(this.ambient, immediate);
    this.ambient = null;
    this.update({ ambient: null, ambientPlaying: false, loading: false, error: '' });
    this.releaseContextIfIdle(immediate ? 0 : 450);
  }

  private createMetronomePlayback(tick: AudioBuffer, startedAt: number): Playback {
    const context = this.context!;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = tick;
    source.loop = true;
    source.loopEnd = 60 / this.tempo;
    gain.gain.setValueAtTime(this.tickVolume * 0.35, context.currentTime);
    source.connect(gain).connect(context.destination);
    // Native audio looping maintains tempo in background tabs without JS timers.
    source.start(startedAt);
    return { source, gain, startedAt };
  }

  private replaceMetronome(tick: AudioBuffer) {
    const context = this.context!;
    for (const retiring of this.retiringTicks) {
      this.fadeStop(retiring, true);
    }
    this.retiringTicks.clear();
    const previous = this.metronome;
    if (!previous) { this.metronome = this.createMetronomePlayback(tick, context.currentTime + 0.03); return; }
    const startedAt = previous.startedAt!;
    const period = previous.source.loopEnd;
    const nextBeat = context.currentTime < startedAt ? startedAt : startedAt + (Math.floor((context.currentTime - startedAt) / period) + 1) * period;
    this.metronome = this.createMetronomePlayback(tick, nextBeat);
    // Downloading a new timbre leaves the old one playing; switch on its beat.
    const value = previous.gain.gain.value;
    this.holdGain(previous.gain, context.currentTime);
    previous.gain.gain.setValueAtTime(value, Math.max(context.currentTime, nextBeat - 0.008));
    previous.gain.gain.linearRampToValueAtTime(0, nextBeat);
    this.retiringTicks.add(previous);
    previous.source.onended = () => { previous.source.disconnect(); previous.gain.disconnect(); this.retiringTicks.delete(previous); };
    previous.source.stop(nextBeat);
  }

  public async playMetronome() {
    this.metronomeRequest?.abort();
    const generation = ++this.metronomeGeneration;
    const tone = this.tone;
    const request = new AbortController();
    this.metronomeRequest = request;
    this.update({ metronomeLoading: true, error: '' });
    try {
      const context = await this.unlock();
      if (generation !== this.metronomeGeneration) return;
      let tick = this.decodedTicks.get(tone);
      if (!tick) {
        let raw = this.ticks.get(tone);
        if (!raw) {
          const track = METRONOME_TONES.find(track => track.id === tone)!;
          const response = await fetch(track.file, { signal: request.signal });
          if (!response.ok) throw new Error('Audio fetch failed');
          raw = await response.arrayBuffer();
          if (generation !== this.metronomeGeneration) return;
          this.ticks.set(tone, raw);
        }
        const recorded = await context.decodeAudioData(raw.slice(0));
        if (generation !== this.metronomeGeneration) return;
        // Pad the one-shot with silence for a 40–140 BPM native loop.
        tick = context.createBuffer(1, Math.ceil(context.sampleRate * 1.5), context.sampleRate);
        tick.getChannelData(0).set(recorded.getChannelData(0).subarray(0, tick.length));
        this.decodedTicks.set(tone, tick);
      }
      if (generation !== this.metronomeGeneration) return;
      this.replaceMetronome(tick);
      this.metronomeRequest = null;
      this.update({ metronomePlaying: true, metronomeLoading: false, metronomeTone: tone, error: '' });
    } catch (error) {
      if (generation !== this.metronomeGeneration) return;
      this.metronomeRequest = null;
      this.update({ metronomeLoading: false, error: error instanceof Error && error.message === 'AudioNotSupported' ? 'Bu tarayıcı metronomu desteklemiyor.' : 'Metronom kaydı yüklenemedi. Yeniden deneyebilirsin.' });
      this.releaseContextIfIdle(0);
    }
  }

  public stopMetronome(immediate = false) {
    ++this.metronomeGeneration;
    this.metronomeRequest?.abort();
    this.metronomeRequest = null;
    this.fadeStop(this.metronome, immediate);
    for (const playback of this.retiringTicks) this.fadeStop(playback, immediate);
    this.metronome = null;
    this.update({ metronomePlaying: false, metronomeLoading: false, metronomeTone: null });
    this.releaseContextIfIdle(immediate ? 0 : 450);
  }

  public async resume() {
    try { await this.unlock(); this.update({ error: '' }); }
    catch { this.update({ error: 'Ses şu anda kullanılamıyor. Yeniden deneyebilirsin.' }); }
  }

  public stopAll = () => {
    this.stopAmbient();
    this.stopMetronome();
    this.update({ interrupted: false, error: '' });
  };

  public dispose = () => {
    this.stopAmbient(true);
    this.stopMetronome(true);
    this.clearReleaseTimer();
    const context = this.context;
    this.context = null;
    this.retiringTicks.clear();
    this.decodedTicks.clear();
    this.decodedCache.clear();
    this.ticks.clear();
    this.cache.clear();
    if (context && context.state !== 'closed') { context.onstatechange = null; void context.close().catch(() => undefined); }
    this.update({ interrupted: false });
  };
}

export const focusAudio = new FocusAudioEngine();
