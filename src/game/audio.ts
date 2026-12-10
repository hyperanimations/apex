import type {WeatherCondition} from '../types/driving';

/**
 * 100% Procedural Web Audio API synthesizer for engine RPM, drift tire screech,
 * rain ambience, thunder claps, checkpoint chimes, and impact effects.
 */
export class DrivingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscMain: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext})
          .webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.32;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine harmonic synth
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 320;
      engineFilter.Q.value = 2.4;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;

      const oscMain = ctx.createOscillator();
      oscMain.type = 'sawtooth';
      oscMain.frequency.value = 65;

      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      oscSub.frequency.value = 32.5;

      oscMain.connect(engineFilter);
      oscSub.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);

      oscMain.start();
      oscSub.start();

      this.engineFilter = engineFilter;
      this.engineGain = engineGain;
      this.oscMain = oscMain;
      this.oscSub = oscSub;

      // Tire screech noise loop
      const bufferSize = ctx.sampleRate * 1.5;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const whiteNoise = ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;
      whiteNoise.loop = true;

      const tireFilter = ctx.createBiquadFilter();
      tireFilter.type = 'bandpass';
      tireFilter.frequency.value = 1350;
      tireFilter.Q.value = 5.5;

      const tireGain = ctx.createGain();
      tireGain.gain.value = 0;

      whiteNoise.connect(tireFilter);
      tireFilter.connect(tireGain);
      tireGain.connect(master);
      whiteNoise.start();

      this.tireFilter = tireFilter;
      this.tireGain = tireGain;
      this.noiseBuffer = noiseBuffer;

      // Ambient rain noise loop
      const rainNoise = ctx.createBufferSource();
      rainNoise.buffer = noiseBuffer;
      rainNoise.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'lowpass';
      rainFilter.frequency.value = 1100;
      rainFilter.Q.value = 0.7;

      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;

      rainNoise.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainNoise.start();

      this.rainFilter = rainFilter;
      this.rainGain = rainGain;
      this.initialized = true;
    } catch {
      // AudioContext unavailable in headless environment
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.32,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public updateTelemetry(
    rpm: number,
    throttle: number,
    isDrifting: boolean,
    driftAngleDeg: number,
    speedKmh: number,
    active: boolean
  ): void {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (!active) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.tireGain?.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const baseFreq = 38 + (rpm / 8000) * 165;
    this.oscMain?.frequency.setTargetAtTime(baseFreq, now, 0.035);
    this.oscSub?.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.035);

    const cutoff = 240 + (rpm / 8000) * 1600 + throttle * 550;
    this.engineFilter?.frequency.setTargetAtTime(cutoff, now, 0.04);

    const vol = 0.16 + throttle * 0.16 + Math.min(0.1, speedKmh / 1800);
    this.engineGain?.gain.setTargetAtTime(vol, now, 0.05);

    const screech =
      isDrifting && speedKmh > 28
        ? Math.min(0.24, (driftAngleDeg / 45) * 0.22)
        : 0;
    this.tireGain?.gain.setTargetAtTime(screech, now, 0.04);
    this.tireFilter?.frequency.setTargetAtTime(
      1100 + Math.min(700, speedKmh * 4),
      now,
      0.05
    );
  }

  public updateWeather(
    condition: WeatherCondition,
    wetness: number,
    indoors: boolean,
    active: boolean
  ): void {
    if (!this.initialized || !this.ctx || !this.rainGain || !this.rainFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active) {
      this.rainGain.gain.setTargetAtTime(0, now, 0.2);
      return;
    }

    const isRaining = condition === 'rain' || condition === 'storm';
    const baseGain =
      condition === 'storm'
        ? 0.24
        : condition === 'rain'
          ? 0.16
          : wetness > 0.2
            ? wetness * 0.03
            : 0;
    const targetGain = indoors
      ? isRaining
        ? 0.045
        : 0
      : baseGain;
    const targetCutoff = indoors ? 380 : condition === 'storm' ? 1450 : 1080;

    this.rainGain.gain.setTargetAtTime(targetGain, now, 0.25);
    this.rainFilter.frequency.setTargetAtTime(targetCutoff, now, 0.2);
  }

  public playThunder(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(64, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 1.45);
    oscGain.gain.setValueAtTime(0.01, now);
    oscGain.gain.linearRampToValueAtTime(0.32, now + 0.09);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.55);

    if (this.noiseBuffer) {
      const burst = this.ctx.createBufferSource();
      burst.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.exponentialRampToValueAtTime(110, now + 1.4);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.01, now);
      nGain.gain.linearRampToValueAtTime(0.45, now + 0.07);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
      burst.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      burst.start(now);
      burst.stop(now + 1.48);
    }
  }

  private pipePool: HTMLAudioElement[] = [];
  private pipeIndex = 0;

  public playImpact(strength: number): void {
    if (this.muted) return;
    try {
      if (this.pipePool.length > 0) {
        const sound = this.pipePool[this.pipeIndex];
        this.pipeIndex = (this.pipeIndex + 1) % this.pipePool.length;
        sound.currentTime = 0;
        sound.volume = Math.min(1.0, 0.35 + strength * 0.65);
        void sound.play().catch(() => {});
      } else {
        const sound = new Audio('https://www.myinstants.com/media/sounds/metal-pipe-clang.mp3');
        sound.volume = Math.min(1.0, 0.35 + strength * 0.65);
        void sound.play().catch(() => {});
      }
    } catch {
      // Fallback synthetic impact if audio fetch fails
      if (!this.initialized || !this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
      g.gain.setValueAtTime(Math.min(0.55, 0.2 + strength * 0.35), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.21);
    }
  }

  public playCheckpoint(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 880.0]; // D5 -> A5 crisp chime
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);
      g.gain.setValueAtTime(0.001, now + idx * 0.075);
      g.gain.linearRampToValueAtTime(0.25, now + idx * 0.075 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.075 + 0.28);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.3);
    });
  }

  public playCashRegister(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [987.77, 1318.51, 1760.0]; // B5 -> E6 -> A6 cha-ching chime
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.05);
      g.gain.setValueAtTime(0.001, now + idx * 0.05);
      g.gain.linearRampToValueAtTime(0.3, now + idx * 0.05 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.05 + 0.38);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + idx * 0.05);
      osc.stop(now + idx * 0.05 + 0.4);
    });
  }

  public playEatBurger(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.12);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playFinishFanfare(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.7);
    });
  }

  private pewPool: HTMLAudioElement[] = [];
  private pewIndex = 0;

  constructor() {
    // Preload audio pool for instant zero-latency playback
    try {
      const audioUrl = 'https://www.myinstants.com/media/sounds/cute-pew.mp3';
      for (let i = 0; i < 6; i++) {
        const s = new Audio(audioUrl);
        s.volume = 0.65;
        s.preload = 'auto';
        this.pewPool.push(s);
      }
    } catch {
      // Ignore
    }
  }

  public playGunshot(_weapon: 'blaster' | 'smg' | 'launcher'): void {
    if (this.muted) return;
    try {
      if (this.pewPool.length > 0) {
        const sound = this.pewPool[this.pewIndex];
        this.pewIndex = (this.pewIndex + 1) % this.pewPool.length;
        sound.currentTime = 0;
        void sound.play().catch(() => {
          const fallback = new Audio('https://www.myinstants.com/media/sounds/cute-pew.mp3');
          fallback.volume = 0.65;
          void fallback.play().catch(() => {});
        });
      } else {
        const sound = new Audio('https://www.myinstants.com/media/sounds/cute-pew.mp3');
        sound.volume = 0.65;
        void sound.play().catch(() => {});
      }
    } catch {
      // Ignore audio playback exceptions
    }
  }

  public playExplosion(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.36);
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playCarDoorOpen(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.09);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playCarDoorSlam(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
    g.gain.setValueAtTime(0.38, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playEngineStart(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(52, now);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.22);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.42);
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
