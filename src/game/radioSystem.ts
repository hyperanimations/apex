import * as THREE from 'three';

export interface RadioTrack {
  id: string;
  title: string;
  artist: string;
  isYouTube: boolean;
  youtubePlaylistId?: string;
  youtubePlaylistUrl?: string;
  synthTheme?: 'synthwave' | 'chill' | 'cyberpunk' | 'retro' | 'ambient';
}

export const RADIO_SOUNDTRACKS: RadioTrack[] = [
  {
    id: 'track-0',
    title: 'Battle for BFDI (Original Soundtrack)',
    artist: 'Official YouTube Soundtrack Playlist · Michael & Cary Huang',
    isYouTube: true,
    youtubePlaylistId: 'OLAK5uy_mgOJ2Df_W1lmhUGvutHhIqtZKJHgQVCbg',
    youtubePlaylistUrl:
      'https://youtube.com/playlist?list=OLAK5uy_mgOJ2Df_W1lmhUGvutHhIqtZKJHgQVCbg&si=k4cvKGWmkafhjCp6',
  },
  {
    id: 'track-1',
    title: 'Neon Horizon (Apex Synthwave)',
    artist: 'CyberDrive 1984',
    isYouTube: false,
    synthTheme: 'synthwave',
  },
  {
    id: 'track-2',
    title: 'Midnight Highway Cruise',
    artist: 'Stellar Velocity',
    isYouTube: false,
    synthTheme: 'chill',
  },
  {
    id: 'track-3',
    title: 'Sub-Zero Overdrive',
    artist: 'Quantum Pulse',
    isYouTube: false,
    synthTheme: 'cyberpunk',
  },
  {
    id: 'track-4',
    title: 'Retro Sunset Chords',
    artist: 'Vapor Wave Runners',
    isYouTube: false,
    synthTheme: 'retro',
  },
  {
    id: 'track-5',
    title: 'Deep Horizon Ambient',
    artist: 'Apex Orbital',
    isYouTube: false,
    synthTheme: 'ambient',
  },
];

export class GameRadioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private trackGain: GainNode | null = null;
  private activeOscs: OscillatorNode[] = [];
  private activeGains: GainNode[] = [];
  private currentTrackIdx = 0;
  private isPlaying = false;
  private muted = false;
  private timerId: number | null = null;
  private step = 0;
  private bpm = 120;

  constructor() {
    // Lazy init on user interaction
  }

  public unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      const master = this.ctx.createGain();
      master.gain.value = 0.28;
      master.connect(this.ctx.destination);
      this.masterGain = master;

      const trackGain = this.ctx.createGain();
      trackGain.gain.value = 0.65;
      trackGain.connect(master);
      this.trackGain = trackGain;
    } catch {
      // Ignore
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, this.ctx.currentTime, 0.05);
    }
  }

  public togglePlay(): boolean {
    this.unlock();
    this.isPlaying = !this.isPlaying;
    if (this.isPlaying) {
      if (!RADIO_SOUNDTRACKS[this.currentTrackIdx].isYouTube) {
        this.startSequence();
      }
    } else {
      this.stopSequence();
    }
    return this.isPlaying;
  }

  public setPlaying(playing: boolean): boolean {
    this.unlock();
    this.isPlaying = playing;
    if (this.isPlaying) {
      if (!RADIO_SOUNDTRACKS[this.currentTrackIdx].isYouTube) {
        this.startSequence();
      }
    } else {
      this.stopSequence();
    }
    return this.isPlaying;
  }

  public selectTrack(index: number): RadioTrack {
    this.currentTrackIdx = Math.max(0, Math.min(index, RADIO_SOUNDTRACKS.length - 1));
    if (this.isPlaying) {
      if (RADIO_SOUNDTRACKS[this.currentTrackIdx].isYouTube) {
        this.stopSequence();
      } else {
        this.startSequence();
      }
    }
    return RADIO_SOUNDTRACKS[this.currentTrackIdx];
  }

  public pauseSynth() {
    this.stopSequence();
  }

  public resumeSynth() {
    if (this.isPlaying && !RADIO_SOUNDTRACKS[this.currentTrackIdx].isYouTube) {
      this.startSequence();
    }
  }

  public nextTrack(): RadioTrack {
    this.currentTrackIdx = (this.currentTrackIdx + 1) % RADIO_SOUNDTRACKS.length;
    if (this.isPlaying) {
      if (RADIO_SOUNDTRACKS[this.currentTrackIdx].isYouTube) {
        this.stopSequence();
      } else {
        this.startSequence();
      }
    }
    return RADIO_SOUNDTRACKS[this.currentTrackIdx];
  }

  public prevTrack(): RadioTrack {
    this.currentTrackIdx =
      (this.currentTrackIdx - 1 + RADIO_SOUNDTRACKS.length) %
      RADIO_SOUNDTRACKS.length;
    if (this.isPlaying) {
      if (RADIO_SOUNDTRACKS[this.currentTrackIdx].isYouTube) {
        this.stopSequence();
      } else {
        this.startSequence();
      }
    }
    return RADIO_SOUNDTRACKS[this.currentTrackIdx];
  }

  public getCurrentTrack(): RadioTrack {
    return RADIO_SOUNDTRACKS[this.currentTrackIdx];
  }

  public getCurrentTrackIndex(): number {
    return this.currentTrackIdx;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  private stopSequence() {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.clearActiveNotes();
  }

  private clearActiveNotes() {
    this.activeOscs.forEach((o) => {
      try {
        o.stop();
        o.disconnect();
      } catch {}
    });
    this.activeGains.forEach((g) => {
      try {
        g.disconnect();
      } catch {}
    });
    this.activeOscs = [];
    this.activeGains = [];
  }

  private startSequence() {
    this.stopSequence();
    const intervalMs = (60 / this.bpm) * 250; // 16th notes

    this.timerId = window.setInterval(() => {
      if (!this.isPlaying || !this.ctx || !this.trackGain) return;
      this.stepSequenceTick();
    }, intervalMs);
  }

  private stepSequenceTick() {
    if (!this.ctx || !this.trackGain) return;
    const now = this.ctx.currentTime;
    const track = RADIO_SOUNDTRACKS[this.currentTrackIdx];

    // Synthwave arpeggios & basslines procedural generator for tracks
    const rootFreq = track.isYouTube ? 130.81 : 110.0; // C3 vs A2
    const scale = [0, 3, 5, 7, 10, 12, 15, 17];
    const bassScale = [0, 0, 7, 7, 3, 3, 5, 5];

    // Bass note on every 4th step
    if (this.step % 4 === 0) {
      const bIdx = Math.floor(this.step / 4) % bassScale.length;
      const f = rootFreq * Math.pow(2, bassScale[bIdx] / 12) * 0.5;
      this.playSynthNote(f, 'sawtooth', 0.28, 0.22, now);
    }

    // Arp note on every step
    const arpIdx = this.step % scale.length;
    const arpFreq = rootFreq * Math.pow(2, scale[arpIdx] / 12) * 2;
    this.playSynthNote(arpFreq, 'square', 0.14, 0.12, now);

    this.step = (this.step + 1) % 64;
  }

  private playSynthNote(
    freq: number,
    type: OscillatorType,
    duration: number,
    vol: number,
    now: number
  ) {
    if (!this.ctx || !this.trackGain || this.muted) return;
    try {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(350, now + duration);

      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(filter);
      filter.connect(g);
      g.connect(this.trackGain);

      osc.start(now);
      osc.stop(now + duration + 0.05);

      this.activeOscs.push(osc);
      this.activeGains.push(g);

      if (this.activeOscs.length > 12) {
        const oldO = this.activeOscs.shift();
        try {
          oldO?.stop();
          oldO?.disconnect();
        } catch {}
      }
    } catch {}
  }

  public dispose() {
    this.stopSequence();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
