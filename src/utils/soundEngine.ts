// Ivory interface chimes. Focus soundscapes live in focusAudio.ts.

class SoundEngine {
  private uiSoundsEnabled = false;
  private pageTurnAudio: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private releaseTimer: number | null = null;

  public setUiSoundsEnabled(enabled: boolean) {
    this.uiSoundsEnabled = enabled;
    if (!enabled) {
      this.releaseNow();
    }
  }

  private clearReleaseTimer() {
    if (this.releaseTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.releaseTimer);
    }
    this.releaseTimer = null;
  }

  private releaseNow() {
    this.clearReleaseTimer();
    if (this.pageTurnAudio) {
      try {
        this.pageTurnAudio.pause();
        this.pageTurnAudio.src = '';
      } catch {
        /* ignore */
      }
      this.pageTurnAudio = null;
    }
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }

  private scheduleContextRelease(delayMs = 750) {
    if (typeof window === 'undefined') return;
    this.clearReleaseTimer();
    this.releaseTimer = window.setTimeout(() => {
      this.releaseTimer = null;
      const ctx = this.ctx;
      this.ctx = null;
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => undefined);
      }
    }, delayMs);
  }

  private getPageTurnAudio() {
    if (!this.uiSoundsEnabled || typeof Audio === 'undefined') return null;
    if (!this.pageTurnAudio) {
      this.pageTurnAudio = new Audio('/audio/page-turn-v1.mp3');
      this.pageTurnAudio.preload = 'auto';
      this.pageTurnAudio.volume = 0.22;
      this.pageTurnAudio.load();
    }
    return this.pageTurnAudio;
  }

  public preparePageTurn() {
    if (!this.uiSoundsEnabled) return;
    this.getPageTurnAudio();
  }

  public async playPageTurn(durationSeconds = 1.224) {
    if (!this.uiSoundsEnabled) return;
    const audio = this.getPageTurnAudio();
    if (!audio) return;
    audio.pause();
    const safeDuration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 1.224;
    audio.playbackRate = Math.min(4, Math.max(0.25, 1.224 / safeDuration));
    audio.preservesPitch = true;
    try { audio.currentTime = 0; } catch { /* The browser may not know the duration yet. */ }
    try { await audio.play(); } catch { /* Browser audio may be unavailable until a user gesture. */ }
  }

  public playPageRiffle(leafCount: number, totalDurationSec = 0.52) {
    if (!this.uiSoundsEnabled) return;
    this.initContext();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const count = Math.max(1, Math.min(20, Math.round(Number.isFinite(leafCount) ? leafCount : 6)));
    const safeTotal = Number.isFinite(totalDurationSec) && totalDurationSec > 0 ? totalDurationSec : 0.52;
    const burstDuration = 0.056;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * burstDuration));
    const noiseBuffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      channel[i] = Math.random() * 2 - 1;
    }

    const now = ctx.currentTime;
    const spacing = count > 1 ? Math.max(0.018, (safeTotal - burstDuration) / (count - 1)) : 0;

    for (let i = 0; i < count; i++) {
      const startAt = now + i * spacing;
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      source.buffer = noiseBuffer;
      source.playbackRate.value = 0.9 + Math.random() * 0.24;

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450 + Math.random() * 850, startAt);
      filter.Q.setValueAtTime(1.4 + Math.random() * 0.9, startAt);

      const peak = 0.062 + Math.random() * 0.026;
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(peak, startAt + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + burstDuration);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      source.onended = () => {
        source.onended = null;
        try { source.disconnect(); } catch { /* Ignore already-disconnected nodes. */ }
        try { filter.disconnect(); } catch { /* Ignore already-disconnected nodes. */ }
        try { gain.disconnect(); } catch { /* Ignore already-disconnected nodes. */ }
      };

      source.start(startAt);
      source.stop(startAt + burstDuration + 0.008);
    }
    this.scheduleContextRelease(Math.ceil((safeTotal + burstDuration + 0.25) * 1000));
  }

  private initContext() {
    if (!this.uiSoundsEnabled || typeof window === 'undefined') return;
    this.clearReleaseTimer();
    if (this.ctx?.state === 'closed') this.ctx = null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (typeof AudioCtx !== 'function') return;
      try { this.ctx = new AudioCtx(); } catch { return; }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => { /* Audio restrictions must not interrupt the user's action. */ });
    }
  }

  private disconnectOnEnd(osc: OscillatorNode, gain: GainNode) {
    osc.onended = () => {
      osc.onended = null;
      try { osc.disconnect(); } catch { /* Ignore already-disconnected nodes. */ }
      try { gain.disconnect(); } catch { /* Ignore already-disconnected nodes. */ }
    };
  }

  public playTaskComplete() {
    if (!this.uiSoundsEnabled) return;
    this.initContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [659.25, 987.77].forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);

      gain.gain.setValueAtTime(0, now + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.2, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.3);

      osc.connect(gain);
      gain.connect(this.ctx.destination); this.disconnectOnEnd(osc, gain);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.35);
    });
    this.scheduleContextRelease(750);
  }

  public playActionChime(pitch: 'high' | 'low' = 'high') {
    if (!this.uiSoundsEnabled) return;
    this.initContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch === 'high' ? 523.25 : 392.00, now);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(this.ctx.destination); this.disconnectOnEnd(osc, gain);
    osc.start(now);
    osc.stop(now + 0.14);
    this.scheduleContextRelease(450);
  }

  public playTerminalBeep(freq = 880) {
    if (!this.uiSoundsEnabled) return;
    this.initContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

    osc.connect(gain);
    gain.connect(this.ctx.destination); this.disconnectOnEnd(osc, gain);
    osc.start(now);
    osc.stop(now + 0.09);
    this.scheduleContextRelease(400);
  }

  public playKeyClick() {
    if (!this.uiSoundsEnabled) return;
    this.initContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.025);

    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.03);

    osc.connect(gain);
    gain.connect(this.ctx.destination); this.disconnectOnEnd(osc, gain);
    osc.start(now);
    osc.stop(now + 0.035);
    this.scheduleContextRelease(350);
  }

  public playCuteChime() {
    if (!this.uiSoundsEnabled) return;
    this.initContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [1046.50, 1318.51, 1567.98].forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);

      gain.gain.setValueAtTime(0.12, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.07 + 0.25);

      osc.connect(gain);
      gain.connect(this.ctx.destination); this.disconnectOnEnd(osc, gain);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.28);
    });
    this.scheduleContextRelease(750);
  }
}

export const soundEngine = new SoundEngine();
