// Ivory interface chimes & softened Web Audio page-turn playback.
// Focus soundscapes live in focusAudio.ts.

const PAGE_TURN_URL = '/audio/page-turn-v1.mp3';
const PAGE_TURN_SOURCE_DURATION = 1.224;
const PAGE_TURN_MIN_RATE = 0.92;
const PAGE_TURN_MAX_RATE = 1.22;
const PAGE_TURN_TARGET_GAIN = 0.34;
const PAGE_TURN_LOWPASS_HZ = 3400;
const RIFFLE_LOWPASS_HZ = 2850;

class SoundEngine {
  private uiSoundsEnabled = false;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private pageTurnBuffer: AudioBuffer | null = null;
  private pageTurnBufferPromise: Promise<AudioBuffer | null> | null = null;
  private activePageTurn: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private activeRiffle: { sources: AudioBufferSourceNode[]; gain: GainNode } | null = null;

  public setUiSoundsEnabled(enabled: boolean) {
    this.uiSoundsEnabled = enabled;
    if (!enabled) {
      this.stopActivePaperSounds(true);
      this.releaseContext();
    }
  }

  private releaseContext() {
    this.masterGain = null;
    this.masterCompressor = null;
    this.pageTurnBuffer = null;
    this.pageTurnBufferPromise = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.uiSoundsEnabled || typeof window === 'undefined') return null;
    if (this.ctx?.state === 'closed') {
      this.ctx = null;
      this.masterGain = null;
      this.masterCompressor = null;
      this.pageTurnBuffer = null;
      this.pageTurnBufferPromise = null;
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (typeof AudioCtx !== 'function') return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (!this.masterCompressor || !this.masterGain) {
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 18;
      compressor.ratio.value = 10;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      const master = this.ctx.createGain();
      master.gain.value = 0.92;

      compressor.connect(master);
      master.connect(this.ctx.destination);
      this.masterCompressor = compressor;
      this.masterGain = master;
    }
    return this.ctx;
  }

  private getOutputNode(ctx: AudioContext): AudioNode {
    return this.masterCompressor ?? ctx.destination;
  }

  private async resumeContext(ctx: AudioContext): Promise<boolean> {
    if (ctx.state === 'running') return true;
    if (ctx.state === 'closed') return false;
    try {
      await ctx.resume();
    } catch {
      return false;
    }
    return (ctx.state as AudioContextState) === 'running';
  }

  private resumeContextFireAndForget(ctx: AudioContext) {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => { /* Audio restrictions must not interrupt the user's action. */ });
    }
  }

  private stopActivePaperSounds(immediate = false) {
    const ctx = this.ctx;
    if (this.activePageTurn) {
      const { source, gain } = this.activePageTurn;
      this.activePageTurn = null;
      this.fadeAndStopSource(ctx, source, gain, immediate);
    }
    if (this.activeRiffle) {
      const { sources, gain } = this.activeRiffle;
      this.activeRiffle = null;
      if (ctx && !immediate && ctx.state === 'running') {
        const now = ctx.currentTime;
        try {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
          gain.gain.linearRampToValueAtTime(0.0001, now + 0.02);
        } catch { /* ignore */ }
      }
      for (const source of sources) {
        try {
          source.stop(ctx && !immediate && ctx.state === 'running' ? ctx.currentTime + 0.025 : undefined);
        } catch { /* ignore */ }
      }
    }
  }

  private fadeAndStopSource(ctx: AudioContext | null, source: AudioBufferSourceNode, gain: GainNode, immediate: boolean) {
    try {
      if (ctx && !immediate && ctx.state === 'running') {
        const now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.02);
        source.stop(now + 0.025);
      } else {
        source.stop();
      }
    } catch { /* Already stopped. */ }
  }

  private loadPageTurnBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
    if (this.pageTurnBuffer) return Promise.resolve(this.pageTurnBuffer);
    if (this.pageTurnBufferPromise) return this.pageTurnBufferPromise;
    if (typeof fetch !== 'function') return Promise.resolve(null);

    const request = fetch(PAGE_TURN_URL)
      .then(response => {
        if (!response.ok) throw new Error('Page turn audio fetch failed');
        return response.arrayBuffer();
      })
      .then(arrayBuffer => ctx.decodeAudioData(arrayBuffer.slice(0)))
      .then(decoded => {
        if (this.ctx === ctx && this.uiSoundsEnabled) {
          this.pageTurnBuffer = decoded;
        }
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        if (this.pageTurnBufferPromise === request) {
          this.pageTurnBufferPromise = null;
        }
      });

    this.pageTurnBufferPromise = request;
    return request;
  }

  public preparePageTurn() {
    if (!this.uiSoundsEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    void this.loadPageTurnBuffer(ctx);
  }

  public async playPageTurn(durationSeconds = PAGE_TURN_SOURCE_DURATION) {
    if (!this.uiSoundsEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const bufferPromise = this.loadPageTurnBuffer(ctx);
    const running = await this.resumeContext(ctx);
    if (!running || !this.uiSoundsEnabled || this.ctx !== ctx) return;

    const buffer = await bufferPromise;
    if (!buffer || !this.uiSoundsEnabled || this.ctx !== ctx || ctx.state !== 'running') return;

    this.stopActivePaperSounds(false);

    const safeDuration = Number.isFinite(durationSeconds) && durationSeconds > 0
      ? durationSeconds
      : PAGE_TURN_SOURCE_DURATION;
    // Limit time-compression so the transient at ~0.70s does not pitch up into a harsh slap.
    const playbackRate = Math.max(
      PAGE_TURN_MIN_RATE,
      Math.min(PAGE_TURN_MAX_RATE, PAGE_TURN_SOURCE_DURATION / safeDuration),
    );
    const naturalDuration = buffer.duration / playbackRate;
    const playDuration = Math.max(0.28, Math.min(naturalDuration, safeDuration + 0.14));

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate;

    // Gentle low-pass removes brittle high-frequency crackle from the page-turn spike.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = PAGE_TURN_LOWPASS_HZ;
    filter.Q.value = 0.65;

    // Soft local limiter ahead of the master compressor tames the -0.28 dB burst cleanly.
    const localLimiter = ctx.createDynamicsCompressor();
    localLimiter.threshold.value = -26;
    localLimiter.knee.value = 16;
    localLimiter.ratio.value = 12;
    localLimiter.attack.value = 0.003;
    localLimiter.release.value = 0.12;

    const gain = ctx.createGain();
    const now = ctx.currentTime + 0.004;
    const fadeInEnd = Math.min(now + 0.032, now + playDuration * 0.25);
    const fadeOutStart = Math.max(fadeInEnd + 0.02, now + playDuration - 0.12);
    const stopAt = now + playDuration;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(PAGE_TURN_TARGET_GAIN, fadeInEnd);
    gain.gain.setValueAtTime(PAGE_TURN_TARGET_GAIN, fadeOutStart);
    gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    source.connect(filter);
    filter.connect(localLimiter);
    localLimiter.connect(gain);
    gain.connect(this.getOutputNode(ctx));

    const active = { source, gain };
    this.activePageTurn = active;

    source.onended = () => {
      source.onended = null;
      if (this.activePageTurn === active) this.activePageTurn = null;
      this.disconnectNodes(source, filter, localLimiter, gain);
    };

    try {
      source.start(now);
      source.stop(stopAt + 0.02);
    } catch {
      if (this.activePageTurn === active) this.activePageTurn = null;
      this.disconnectNodes(source, filter, localLimiter, gain);
    }
  }

  public playPageRiffle(leafCount: number, totalDurationSec = 0.52) {
    if (!this.uiSoundsEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state !== 'running') {
      void this.resumeContext(ctx).then(running => {
        if (running && this.uiSoundsEnabled && this.ctx === ctx) {
          this.scheduleRiffle(ctx, leafCount, totalDurationSec);
        }
      });
      return;
    }
    this.scheduleRiffle(ctx, leafCount, totalDurationSec);
  }

  private scheduleRiffle(ctx: AudioContext, leafCount: number, totalDurationSec: number) {
    this.stopActivePaperSounds(false);

    const count = Math.max(1, Math.min(20, Math.round(Number.isFinite(leafCount) ? leafCount : 6)));
    const safeTotal = Number.isFinite(totalDurationSec) && totalDurationSec > 0 ? totalDurationSec : 0.52;
    const burstDuration = 0.064;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * burstDuration));
    const noiseBuffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    // Lightly smoothed pink-ish noise reduces harsh digital hiss on overlapping flips.
    let prev = 0;
    for (let i = 0; i < sampleCount; i++) {
      const white = Math.random() * 2 - 1;
      prev = prev * 0.58 + white * 0.42;
      channel[i] = prev;
    }

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = RIFFLE_LOWPASS_HZ;
    lowpass.Q.value = 0.6;

    const busGain = ctx.createGain();
    const now = ctx.currentTime + 0.005;
    busGain.gain.setValueAtTime(0.0001, now);
    busGain.gain.linearRampToValueAtTime(1, now + 0.02);
    busGain.gain.setValueAtTime(1, now + Math.max(0.03, safeTotal - 0.06));
    busGain.gain.exponentialRampToValueAtTime(0.0001, now + safeTotal + burstDuration + 0.02);

    lowpass.connect(busGain);
    busGain.connect(this.getOutputNode(ctx));

    const spacing = count > 1 ? Math.max(0.026, (safeTotal - burstDuration) / (count - 1)) : 0;
    // Scale individual burst gain down as overlap density rises.
    const densityScale = 1 / Math.sqrt(Math.max(1, count * 0.42));
    const sources: AudioBufferSourceNode[] = [];
    const active = { sources, gain: busGain };
    this.activeRiffle = active;
    let remaining = count;

    for (let i = 0; i < count; i++) {
      const startAt = now + i * spacing;
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      source.buffer = noiseBuffer;
      source.playbackRate.value = 0.9 + Math.random() * 0.2;

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1250 + Math.random() * 680, startAt);
      filter.Q.setValueAtTime(1.25 + Math.random() * 0.7, startAt);

      const peak = (0.045 + Math.random() * 0.018) * densityScale;
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(peak, startAt + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + burstDuration);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(lowpass);

      sources.push(source);
      source.onended = () => {
        source.onended = null;
        this.disconnectNodes(source, filter, gain);
        remaining -= 1;
        if (remaining <= 0) {
          if (this.activeRiffle === active) this.activeRiffle = null;
          this.disconnectNodes(lowpass, busGain);
        }
      };

      source.start(startAt);
      source.stop(startAt + burstDuration + 0.01);
    }
  }

  private disconnectNodes(...nodes: AudioNode[]) {
    for (const node of nodes) {
      try {
        node.disconnect();
      } catch { /* Ignore already-disconnected nodes. */ }
    }
  }

  private scheduleTone(
    type: OscillatorType,
    freq: number,
    startOffset: number,
    duration: number,
    peak: number,
    options?: { attack?: number; endFreq?: number },
  ) {
    if (!this.uiSoundsEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.resumeContextFireAndForget(ctx);
    if (ctx.state !== 'running') return;

    const now = ctx.currentTime + 0.003 + startOffset;
    const attack = Math.min(options?.attack ?? 0.008, duration * 0.35);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (options?.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(options.endFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.onended = () => {
      osc.onended = null;
      this.disconnectNodes(osc, gain);
    };
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playTaskComplete() {
    this.scheduleTone('sine', 659.25, 0, 0.28, 0.11, { attack: 0.014 });
    this.scheduleTone('sine', 987.77, 0.08, 0.3, 0.11, { attack: 0.014 });
  }

  public playActionChime(pitch: 'high' | 'low' = 'high') {
    this.scheduleTone('sine', pitch === 'high' ? 523.25 : 392.0, 0, 0.12, 0.075, { attack: 0.008 });
  }

  public playTerminalBeep(freq = 880) {
    this.scheduleTone('triangle', freq, 0, 0.08, 0.045, { attack: 0.006 });
  }

  public playKeyClick() {
    this.scheduleTone('triangle', 1320, 0, 0.028, 0.025, { attack: 0.004, endFreq: 210 });
  }

  public playCuteChime() {
    this.scheduleTone('triangle', 1046.5, 0, 0.22, 0.07, { attack: 0.01 });
    this.scheduleTone('triangle', 1318.51, 0.07, 0.22, 0.07, { attack: 0.01 });
    this.scheduleTone('triangle', 1567.98, 0.14, 0.24, 0.07, { attack: 0.01 });
  }
}

export const soundEngine = new SoundEngine();
