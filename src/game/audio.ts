export type MusicTrack = 'explore' | 'samurai' | 'kurogane' | 'mizuchi' | 'vaelor' | 'ending';

export class AudioEngine {
  ctx: AudioContext | null = null;
  masterGain: GainNode | null = null;
  musicBusGain: GainNode | null = null;
  musicSlowMoFilter: BiquadFilterNode | null = null;
  exploreGain: GainNode | null = null;
  exploreBgmGain: GainNode | null = null;
  samuraiBgmGain: GainNode | null = null;
  kuroganeGain: GainNode | null = null;
  mizuchiGain: GainNode | null = null;
  vaelorGain: GainNode | null = null;
  endingGain: GainNode | null = null;
  bossBgmGain: GainNode | null = null;
  nightAmbienceGain: GainNode | null = null;
  sfxGain: GainNode | null = null;
  noiseBuffer: AudioBuffer | null = null;
  enabled = true;
  unlocked = false;
  currentTrack: MusicTrack = 'explore';
  exploreStep = 0;
  kuroganeStep = 0;
  mizuchiStep = 0;
  vaelorStep = 0;
  endingStep = 0;
  private intervals: number[] = [];
  private sfxBuffers: {
    slash?: AudioBuffer;
    impact?: AudioBuffer;
    parry?: AudioBuffer;
    waterSplash?: AudioBuffer;
    eclipseBlast?: AudioBuffer;
    powerPunch?: AudioBuffer;
    hitTree?: AudioBuffer;
    respawnReveal?: AudioBuffer;
    vaelorChargedLaser?: AudioBuffer;
    vaelorLaserZap?: AudioBuffer;
    samuraiUnsheathe?: AudioBuffer;
    samuraiSlice?: AudioBuffer;
    samuraiClash?: AudioBuffer;
    stepGrass?: AudioBuffer;
    stepGround?: AudioBuffer;
    stepWater?: AudioBuffer;
  } = {};
  private activeVaelorChargeSrc: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private exploreBgmEl: HTMLAudioElement | null = null;
  private exploreBgmSource: MediaElementAudioSourceNode | null = null;
  private exploreBgmFailed = false;
  private exploreBgmPauseTimer: number | null = null;
  private samuraiBgmEl: HTMLAudioElement | null = null;
  private samuraiBgmSource: MediaElementAudioSourceNode | null = null;
  private samuraiBgmFailed = false;
  private samuraiBgmPauseTimer: number | null = null;
  private bossBgmEl: HTMLAudioElement | null = null;
  private bossBgmSource: MediaElementAudioSourceNode | null = null;
  private bossBgmFailed = false;
  private bossBgmPauseTimer: number | null = null;
  private readonly nightAmbienceUrls = [
    '/audio/night-ambience-1.mp3',
    '/audio/night-ambience-2.mp3',
    '/audio/night-ambience-3.mp3',
  ];
  private nightAmbienceEl: HTMLAudioElement | null = null;
  private nightAmbienceSource: MediaElementAudioSourceNode | null = null;
  private nightAmbienceFailed = false;
  private nightAmbiencePauseTimer: number | null = null;
  private nightTrackIndex = Math.floor(Math.random() * 3);
  private nightAmbienceLoadedIdx = -1;
  private wasNightActive = false;
  private hasPlayedNightOnce = false;
  private currentNightFactor = 0;
  private groundStepIdx = 0;

  private isBossTrack(track: MusicTrack): boolean {
    return track === 'kurogane' || track === 'mizuchi' || track === 'vaelor';
  }

  private useCustomBossBgm(): boolean {
    return !!this.bossBgmEl && !this.bossBgmFailed;
  }

  private useCustomExploreBgm(): boolean {
    return !!this.exploreBgmEl && !this.exploreBgmFailed;
  }

  private useCustomSamuraiBgm(): boolean {
    return !!this.samuraiBgmEl && !this.samuraiBgmFailed;
  }

  init() {
    if (this.unlocked) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.82;
    this.masterGain.connect(this.ctx.destination);

    this.musicSlowMoFilter = this.ctx.createBiquadFilter();
    this.musicSlowMoFilter.type = 'lowpass';
    this.musicSlowMoFilter.frequency.value = 20000;
    this.musicSlowMoFilter.Q.value = 0.7;
    this.musicSlowMoFilter.connect(this.masterGain);

    this.musicBusGain = this.ctx.createGain();
    this.musicBusGain.gain.value = this.enabled ? 1.0 : 0.0;
    this.musicBusGain.connect(this.musicSlowMoFilter);

    this.exploreGain = this.ctx.createGain();
    this.exploreGain.gain.value = 0.0001;
    this.exploreGain.connect(this.musicBusGain);

    this.exploreBgmGain = this.ctx.createGain();
    this.exploreBgmGain.gain.value = 0.0001;
    this.exploreBgmGain.connect(this.musicBusGain);

    this.samuraiBgmGain = this.ctx.createGain();
    this.samuraiBgmGain.gain.value = 0.0001;
    this.samuraiBgmGain.connect(this.musicBusGain);

    this.kuroganeGain = this.ctx.createGain();
    this.kuroganeGain.gain.value = 0.0001;
    this.kuroganeGain.connect(this.musicBusGain);

    this.mizuchiGain = this.ctx.createGain();
    this.mizuchiGain.gain.value = 0.0001;
    this.mizuchiGain.connect(this.musicBusGain);

    this.vaelorGain = this.ctx.createGain();
    this.vaelorGain.gain.value = 0.0001;
    this.vaelorGain.connect(this.musicBusGain);

    this.endingGain = this.ctx.createGain();
    this.endingGain.gain.value = this.currentTrack === 'ending' ? 0.30 : 0.0001;
    this.endingGain.connect(this.musicBusGain);

    this.bossBgmGain = this.ctx.createGain();
    this.bossBgmGain.gain.value = 0.0001;
    this.bossBgmGain.connect(this.musicBusGain);

    this.nightAmbienceGain = this.ctx.createGain();
    this.nightAmbienceGain.gain.value = 0.0001;
    this.nightAmbienceGain.connect(this.musicSlowMoFilter);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.68;
    this.sfxGain.connect(this.masterGain);

    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr * 1.5, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
    this.unlocked = true;

    // Stream peaceful open-world exploration BGM (The Forgotten Keep)
    try {
      const exploreBgm = new Audio('/audio/explore-bgm.mp3');
      exploreBgm.loop = true;
      exploreBgm.preload = 'auto';
      exploreBgm.crossOrigin = 'anonymous';
      exploreBgm.addEventListener('error', () => {
        this.exploreBgmFailed = true;
        if (this.currentTrack === 'explore' && this.exploreGain && this.ctx) {
          this.exploreGain.gain.setTargetAtTime(0.25, this.ctx.currentTime, 0.45);
        }
      });
      this.exploreBgmEl = exploreBgm;
      this.exploreBgmSource = this.ctx.createMediaElementSource(exploreBgm);
      this.exploreBgmSource.connect(this.exploreBgmGain);

      if (this.currentTrack === 'explore') {
        this.exploreBgmGain.gain.setTargetAtTime(0.42, this.ctx.currentTime, 0.65);
        if (this.enabled) exploreBgm.play().catch(() => {});
      }
    } catch {
      this.exploreBgmFailed = true;
      if (this.currentTrack === 'explore') {
        this.exploreGain.gain.value = 0.25;
      }
    }

    // Stream Samurai Group battle BGM (Aberrant Shogun)
    try {
      const samBgm = new Audio('/audio/samurai-bgm.mp3');
      samBgm.loop = true;
      samBgm.preload = 'auto';
      samBgm.crossOrigin = 'anonymous';
      samBgm.addEventListener('error', () => {
        this.samuraiBgmFailed = true;
      });
      this.samuraiBgmEl = samBgm;
      this.samuraiBgmSource = this.ctx.createMediaElementSource(samBgm);
      this.samuraiBgmSource.connect(this.samuraiBgmGain);

      if (this.currentTrack === 'samurai') {
        this.samuraiBgmGain.gain.setTargetAtTime(0.52, this.ctx.currentTime, 0.35);
        if (this.enabled) samBgm.play().catch(() => {});
      }
    } catch {
      this.samuraiBgmFailed = true;
    }

    // Stream epic custom boss battle BGM through Web Audio masterGain for smooth fades & mute support
    try {
      const bgm = new Audio('/audio/boss-bgm.mp3');
      bgm.loop = true;
      bgm.preload = 'auto';
      bgm.crossOrigin = 'anonymous';
      bgm.addEventListener('error', () => {
        this.bossBgmFailed = true;
      });
      this.bossBgmEl = bgm;
      this.bossBgmSource = this.ctx.createMediaElementSource(bgm);
      this.bossBgmSource.connect(this.bossBgmGain);

      if (this.isBossTrack(this.currentTrack)) {
        this.bossBgmGain.gain.setTargetAtTime(0.56, this.ctx.currentTime, 0.35);
        if (this.enabled) bgm.play().catch(() => {});
      }
    } catch {
      this.bossBgmFailed = true;
    }

    // Lazily load rotating Night Nature Ambience tracks (3 distinct environments, rotates each night)
    try {
      const nightEl = new Audio();
      nightEl.loop = true;
      nightEl.preload = 'none';
      nightEl.crossOrigin = 'anonymous';
      nightEl.addEventListener('error', () => {
        this.nightAmbienceFailed = true;
      });
      this.nightAmbienceEl = nightEl;
      this.nightAmbienceSource = this.ctx.createMediaElementSource(nightEl);
      this.nightAmbienceSource.connect(this.nightAmbienceGain);
    } catch {
      this.nightAmbienceFailed = true;
    }

    this.loadCustomSfx();
    this.startLoops();
  }

  private loadCustomSfx() {
    if (!this.ctx) return;
    const files: {
      key:
        | 'slash'
        | 'impact'
        | 'parry'
        | 'waterSplash'
        | 'eclipseBlast'
        | 'powerPunch'
        | 'hitTree'
        | 'respawnReveal'
        | 'vaelorChargedLaser'
        | 'vaelorLaserZap'
        | 'samuraiUnsheathe'
        | 'samuraiSlice'
        | 'samuraiClash'
        | 'stepGrass'
        | 'stepGround'
        | 'stepWater';
      url: string;
    }[] = [
      { key: 'slash', url: '/audio/sword-slash.mp3' },
      { key: 'impact', url: '/audio/sword-impact.mp3' },
      { key: 'parry', url: '/audio/sword-parry.mp3' },
      { key: 'waterSplash', url: '/audio/water-splash.mp3' },
      { key: 'eclipseBlast', url: '/audio/eclipse-blast.mp3' },
      { key: 'powerPunch', url: '/audio/power-punch.mp3' },
      { key: 'hitTree', url: '/audio/hit-tree.mp3' },
      { key: 'respawnReveal', url: '/audio/respawn-reveal.mp3' },
      { key: 'vaelorChargedLaser', url: '/audio/vaelor-charged-laser.mp3' },
      { key: 'vaelorLaserZap', url: '/audio/vaelor-laser-zap.mp3' },
      { key: 'samuraiUnsheathe', url: '/audio/samurai-unsheathe.mp3' },
      { key: 'samuraiSlice', url: '/audio/samurai-slice.mp3' },
      { key: 'samuraiClash', url: '/audio/samurai-clash.mp3' },
      { key: 'stepGrass', url: '/audio/step-grass.mp3' },
      { key: 'stepGround', url: '/audio/step-ground.mp3' },
      { key: 'stepWater', url: '/audio/step-water.mp3' },
    ];
    files.forEach(({ key, url }) => {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((arr) => (this.ctx ? this.ctx.decodeAudioData(arr) : Promise.reject(new Error('Disposed'))))
        .then((decoded) => {
          this.sfxBuffers[key] = decoded;
        })
        .catch(() => {
          // Keep procedural Web Audio fallback silently if a sample fails to load
        });
    });
  }

  private playSfxBuffer(buffer: AudioBuffer, volume = 0.9, playbackRate = 1.0) {
    if (!this.ctx || !this.sfxGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(playbackRate, this.ctx.currentTime);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, this.ctx.currentTime);
    src.connect(g);
    g.connect(this.sfxGain);
    src.start(this.ctx.currentTime);
  }

  private playSfxSlice(
    buffer: AudioBuffer,
    opts: {
      volume?: number;
      playbackRate?: number;
      offsetRatio?: number;
      durationRatio?: number;
      maxPlaySec?: number;
      fadeIn?: number;
      fadeOut?: number;
      lowpassHz?: number;
      trackAsVaelorCharge?: boolean;
    } = {},
  ) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const rate = opts.playbackRate ?? 1.0;
    const vol = opts.volume ?? 0.9;
    const offset = Math.max(0, Math.min(buffer.duration - 0.05, buffer.duration * (opts.offsetRatio ?? 0)));
    const rawSlice =
      opts.durationRatio !== undefined
        ? Math.min(buffer.duration - offset, buffer.duration * opts.durationRatio)
        : buffer.duration - offset;
    const playSec = Math.max(
      0.06,
      opts.maxPlaySec !== undefined ? Math.min(rawSlice / rate, opts.maxPlaySec) : rawSlice / rate,
    );
    const bufDur = Math.min(buffer.duration - offset, playSec * rate);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(rate, now);

    const g = this.ctx.createGain();
    const fadeIn = Math.min(opts.fadeIn ?? 0.015, playSec * 0.35);
    const fadeOut = Math.min(opts.fadeOut ?? 0.08, playSec * 0.45);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + fadeIn);
    if (playSec > fadeIn + fadeOut) {
      g.gain.setValueAtTime(vol, now + playSec - fadeOut);
    }
    g.gain.exponentialRampToValueAtTime(0.001, now + playSec);

    if (opts.lowpassHz) {
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(opts.lowpassHz, now);
      src.connect(flt);
      flt.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(this.sfxGain);

    if (opts.trackAsVaelorCharge) {
      this.stopVaelorChargeSfx();
      this.activeVaelorChargeSrc = { src, gain: g };
      src.onended = () => {
        if (this.activeVaelorChargeSrc?.src === src) {
          this.activeVaelorChargeSrc = null;
        }
      };
    }

    src.start(now, offset, bufDur + 0.02);
  }

  stopVaelorChargeSfx() {
    if (!this.activeVaelorChargeSrc || !this.ctx) {
      this.activeVaelorChargeSrc = null;
      return;
    }
    const { src, gain } = this.activeVaelorChargeSrc;
    this.activeVaelorChargeSrc = null;
    try {
      const now = this.ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.001, gain.gain.value), now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.075);
      src.stop(now + 0.085);
    } catch {
      // ignore if already stopped
    }
  }

  dispose() {
    this.stopVaelorChargeSfx();
    this.intervals.forEach((id) => window.clearInterval(id));
    this.intervals = [];
    if (this.exploreBgmPauseTimer !== null) {
      window.clearTimeout(this.exploreBgmPauseTimer);
      this.exploreBgmPauseTimer = null;
    }
    if (this.exploreBgmEl) {
      this.exploreBgmEl.pause();
      this.exploreBgmEl.src = '';
      this.exploreBgmEl = null;
    }
    if (this.exploreBgmSource) {
      try {
        this.exploreBgmSource.disconnect();
      } catch {
        // ignore disconnect errors during teardown
      }
      this.exploreBgmSource = null;
    }
    if (this.samuraiBgmPauseTimer !== null) {
      window.clearTimeout(this.samuraiBgmPauseTimer);
      this.samuraiBgmPauseTimer = null;
    }
    if (this.samuraiBgmEl) {
      this.samuraiBgmEl.pause();
      this.samuraiBgmEl.src = '';
      this.samuraiBgmEl = null;
    }
    if (this.samuraiBgmSource) {
      try {
        this.samuraiBgmSource.disconnect();
      } catch {
        // ignore disconnect errors during teardown
      }
      this.samuraiBgmSource = null;
    }
    if (this.bossBgmPauseTimer !== null) {
      window.clearTimeout(this.bossBgmPauseTimer);
      this.bossBgmPauseTimer = null;
    }
    if (this.bossBgmEl) {
      this.bossBgmEl.pause();
      this.bossBgmEl.src = '';
      this.bossBgmEl = null;
    }
    if (this.bossBgmSource) {
      try {
        this.bossBgmSource.disconnect();
      } catch {
        // ignore disconnect errors during teardown
      }
      this.bossBgmSource = null;
    }
    if (this.nightAmbiencePauseTimer !== null) {
      window.clearTimeout(this.nightAmbiencePauseTimer);
      this.nightAmbiencePauseTimer = null;
    }
    if (this.nightAmbienceEl) {
      this.nightAmbienceEl.pause();
      this.nightAmbienceEl.src = '';
      this.nightAmbienceEl = null;
    }
    if (this.nightAmbienceSource) {
      try {
        this.nightAmbienceSource.disconnect();
      } catch {
        // ignore disconnect errors during teardown
      }
      this.nightAmbienceSource = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.unlocked = false;
  }

  setEnabled(value: boolean): boolean {
    this.enabled = value;
    if (this.musicBusGain && this.ctx) {
      this.musicBusGain.gain.setTargetAtTime(this.enabled ? 1.0 : 0.0, this.ctx.currentTime, 0.08);
    }
    if (this.nightAmbienceGain && this.ctx && this.currentNightFactor > 0.015) {
      const duckForMusic =
        this.enabled && (this.isBossTrack(this.currentTrack) || this.currentTrack === 'samurai');
      const target =
        this.currentNightFactor * (duckForMusic ? 0.14 : this.enabled && this.currentTrack === 'ending' ? 0.12 : 0.42);
      this.nightAmbienceGain.gain.setTargetAtTime(Math.max(0.0001, target), this.ctx.currentTime, 0.25);
    }
    if (this.enabled) {
      this.resumeActiveBgm();
    } else {
      window.setTimeout(() => {
        if (this.enabled) return;
        this.exploreBgmEl?.pause();
        this.samuraiBgmEl?.pause();
        this.bossBgmEl?.pause();
      }, 280);
    }
    return this.enabled;
  }

  resumeActiveBgm() {
    if (!this.unlocked) return;
    if (this.enabled) {
      if (this.currentTrack === 'explore' && this.useCustomExploreBgm() && this.exploreBgmEl?.paused) {
        this.exploreBgmEl.play().catch(() => {});
      } else if (this.currentTrack === 'samurai' && this.useCustomSamuraiBgm() && this.samuraiBgmEl?.paused) {
        this.samuraiBgmEl.play().catch(() => {});
      } else if (this.isBossTrack(this.currentTrack) && this.useCustomBossBgm() && this.bossBgmEl?.paused) {
        this.bossBgmEl.play().catch(() => {});
      }
    }
    if (this.currentNightFactor > 0.015 && this.nightAmbienceEl && !this.nightAmbienceFailed && this.nightAmbienceEl.paused) {
      this.ensureNightAmbienceTrack(this.nightTrackIndex);
      this.nightAmbienceEl.play().catch(() => {});
    }
  }

  toggle(): boolean {
    return this.setEnabled(!this.enabled);
  }

  setMusicTrack(track: MusicTrack) {
    if (this.currentTrack === track) return;
    const wasBoss = this.isBossTrack(this.currentTrack);
    const wasSamurai = this.currentTrack === 'samurai';
    const isBoss = this.isBossTrack(track);
    this.currentTrack = track;
    if (!this.ctx || !this.exploreGain || !this.kuroganeGain || !this.mizuchiGain || !this.vaelorGain || !this.endingGain) return;
    const now = this.ctx.currentTime;
    const useCustomExplore = this.useCustomExploreBgm();
    const useCustomSamurai = this.useCustomSamuraiBgm();
    const useCustomBoss = this.useCustomBossBgm();

    // Silence legacy synth explore loop whenever custom peaceful exploration BGM is active
    this.exploreGain.gain.setTargetAtTime(!useCustomExplore && track === 'explore' ? 0.25 : 0.0001, now, 0.55);
    this.endingGain.gain.setTargetAtTime(track === 'ending' ? 0.30 : 0.0001, now, 0.75);

    // Silence legacy synth boss loops whenever the custom orchestral boss BGM is active
    this.kuroganeGain.gain.setTargetAtTime(!useCustomBoss && track === 'kurogane' ? 0.32 : 0.0001, now, 0.45);
    this.mizuchiGain.gain.setTargetAtTime(!useCustomBoss && track === 'mizuchi' ? 0.32 : 0.0001, now, 0.45);
    this.vaelorGain.gain.setTargetAtTime(!useCustomBoss && track === 'vaelor' ? 0.34 : 0.0001, now, 0.45);

    // Peaceful Exploration BGM (The Forgotten Keep)
    if (this.exploreBgmGain && this.exploreBgmEl && useCustomExplore) {
      if (track === 'explore') {
        if (this.exploreBgmPauseTimer !== null) {
          window.clearTimeout(this.exploreBgmPauseTimer);
          this.exploreBgmPauseTimer = null;
        }
        if (this.enabled) this.exploreBgmEl.play().catch(() => {});
        this.exploreBgmGain.gain.setTargetAtTime(0.42, now, 0.65);
      } else {
        this.exploreBgmGain.gain.setTargetAtTime(0.0001, now, 0.42);
        if (this.exploreBgmPauseTimer !== null) window.clearTimeout(this.exploreBgmPauseTimer);
        this.exploreBgmPauseTimer = window.setTimeout(() => {
          if (this.currentTrack !== 'explore' && this.exploreBgmEl) {
            this.exploreBgmEl.pause();
          }
          this.exploreBgmPauseTimer = null;
        }, 1600);
      }
    }

    // Samurai Group Combat BGM (Aberrant Shogun)
    if (this.samuraiBgmGain && this.samuraiBgmEl && useCustomSamurai) {
      if (track === 'samurai') {
        if (this.samuraiBgmPauseTimer !== null) {
          window.clearTimeout(this.samuraiBgmPauseTimer);
          this.samuraiBgmPauseTimer = null;
        }
        if (!wasSamurai && this.samuraiBgmEl.paused) {
          this.samuraiBgmEl.currentTime = 0;
        }
        if (this.enabled) this.samuraiBgmEl.play().catch(() => {});
        this.samuraiBgmGain.gain.setTargetAtTime(0.52, now, 0.36);
      } else {
        this.samuraiBgmGain.gain.setTargetAtTime(0.0001, now, 0.45);
        if (this.samuraiBgmPauseTimer !== null) window.clearTimeout(this.samuraiBgmPauseTimer);
        this.samuraiBgmPauseTimer = window.setTimeout(() => {
          if (this.currentTrack !== 'samurai' && this.samuraiBgmEl) {
            this.samuraiBgmEl.pause();
          }
          this.samuraiBgmPauseTimer = null;
        }, 1600);
      }
    }

    // Major Boss Battle BGM
    if (this.bossBgmGain && this.bossBgmEl && useCustomBoss) {
      if (isBoss) {
        if (this.bossBgmPauseTimer !== null) {
          window.clearTimeout(this.bossBgmPauseTimer);
          this.bossBgmPauseTimer = null;
        }
        if (!wasBoss || this.bossBgmEl.paused) {
          this.bossBgmEl.currentTime = 0;
        }
        if (this.enabled) this.bossBgmEl.play().catch(() => {});
        this.bossBgmGain.gain.setTargetAtTime(0.56, now, 0.38);
      } else {
        this.bossBgmGain.gain.setTargetAtTime(0.0001, now, 0.45);
        if (this.bossBgmPauseTimer !== null) window.clearTimeout(this.bossBgmPauseTimer);
        this.bossBgmPauseTimer = window.setTimeout(() => {
          if (!this.isBossTrack(this.currentTrack) && this.bossBgmEl) {
            this.bossBgmEl.pause();
          }
          this.bossBgmPauseTimer = null;
        }, 1600);
      }
    }

    // Re-apply ducking for night nature ambience when switching between combat and exploration
    if (this.nightAmbienceGain && this.currentNightFactor > 0.015) {
      const duckForMusic = this.enabled && (isBoss || track === 'samurai');
      const target =
        this.currentNightFactor * (duckForMusic ? 0.14 : this.enabled && track === 'ending' ? 0.12 : 0.42);
      this.nightAmbienceGain.gain.setTargetAtTime(Math.max(0.0001, target), now, 0.55);
    }
  }

  private ensureNightAmbienceTrack(idx: number) {
    if (!this.nightAmbienceEl || this.nightAmbienceFailed) return;
    if (this.nightAmbienceLoadedIdx === idx && this.nightAmbienceEl.src) return;
    this.nightAmbienceLoadedIdx = idx;
    this.nightAmbienceEl.src = this.nightAmbienceUrls[idx];
    this.nightAmbienceEl.load();
  }

  updateNightAmbience(nightFactor: number) {
    const clamped = Math.max(0, Math.min(1, nightFactor));
    this.currentNightFactor = clamped;

    // Rotate to a different nature soundscape each time a new night begins
    if (!this.wasNightActive && clamped > 0.02) {
      this.wasNightActive = true;
      if (this.hasPlayedNightOnce) {
        this.nightTrackIndex = (this.nightTrackIndex + 1) % this.nightAmbienceUrls.length;
      }
      this.hasPlayedNightOnce = true;
    } else if (this.wasNightActive && clamped <= 0.005) {
      this.wasNightActive = false;
    }

    if (!this.ctx || !this.nightAmbienceGain || !this.nightAmbienceEl || this.nightAmbienceFailed) return;
    const now = this.ctx.currentTime;

    if (clamped > 0.015) {
      this.ensureNightAmbienceTrack(this.nightTrackIndex);
      if (this.nightAmbiencePauseTimer !== null) {
        window.clearTimeout(this.nightAmbiencePauseTimer);
        this.nightAmbiencePauseTimer = null;
      }
      if (this.nightAmbienceEl.paused) {
        this.nightAmbienceEl.play().catch(() => {});
      }
      const duckForMusic =
        this.enabled && (this.isBossTrack(this.currentTrack) || this.currentTrack === 'samurai');
      const target =
        clamped * (duckForMusic ? 0.14 : this.enabled && this.currentTrack === 'ending' ? 0.12 : 0.42);
      this.nightAmbienceGain.gain.setTargetAtTime(Math.max(0.0001, target), now, 0.7);
    } else {
      this.nightAmbienceGain.gain.setTargetAtTime(0.0001, now, 0.7);
      if (!this.nightAmbienceEl.paused && this.nightAmbiencePauseTimer === null) {
        this.nightAmbiencePauseTimer = window.setTimeout(() => {
          if (this.currentNightFactor <= 0.015 && this.nightAmbienceEl) {
            this.nightAmbienceEl.pause();
          }
          this.nightAmbiencePauseTimer = null;
        }, 1600);
      }
    }
  }

  private startLoops() {
    const exploreArp = [
      [523.25, 659.25, 783.99, 987.77, 783.99, 659.25, 587.33, 659.25],
      [440.0, 523.25, 659.25, 783.99, 659.25, 523.25, 493.88, 523.25],
      [349.23, 440.0, 523.25, 659.25, 523.25, 440.0, 392.0, 440.0],
      [392.0, 493.88, 587.33, 659.25, 587.33, 493.88, 440.0, 493.88],
    ];
    const padRoots = [130.81, 110.0, 174.61, 196.0];

    this.intervals.push(
      window.setInterval(() => {
        if (!this.ctx || !this.enabled || this.ctx.state !== 'running' || this.currentTrack !== 'explore' || !this.exploreGain || this.useCustomExploreBgm()) return;
        const now = this.ctx.currentTime;
        const bar = Math.floor(this.exploreStep / 8) % exploreArp.length;
        const idx = this.exploreStep % 8;

        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(exploreArp[bar][idx], now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.16, now + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 1.3);
        osc.connect(g);
        g.connect(this.exploreGain);
        osc.start(now);
        osc.stop(now + 1.35);

        if (idx === 0) {
          const r = padRoots[bar];
          [r, r * 1.5, r * 2.0].forEach((f) => {
            if (!this.ctx || !this.exploreGain) return;
            const po = this.ctx.createOscillator();
            const pf = this.ctx.createBiquadFilter();
            const pg = this.ctx.createGain();
            po.type = 'triangle';
            po.frequency.setValueAtTime(f, now);
            pf.type = 'lowpass';
            pf.frequency.setValueAtTime(420, now);
            pg.gain.setValueAtTime(0.001, now);
            pg.gain.linearRampToValueAtTime(0.08, now + 0.7);
            pg.gain.exponentialRampToValueAtTime(0.001, now + 4.2);
            po.connect(pf);
            pf.connect(pg);
            pg.connect(this.exploreGain);
            po.start(now);
            po.stop(now + 4.3);
          });
        }
        this.exploreStep++;
      }, 560),
    );

    const kuroNotes = [
      293.66, 349.23, 440.0, 587.33, 523.25, 440.0, 349.23, 440.0,
      233.08, 293.66, 349.23, 466.16, 440.0, 349.23, 293.66, 349.23,
      261.63, 329.63, 392.0, 523.25, 493.88, 392.0, 329.63, 392.0,
      220.0, 277.18, 329.63, 440.0, 554.37, 440.0, 329.63, 277.18,
    ];
    const kuroBass = [73.42, 58.27, 65.41, 55.0];

    this.intervals.push(
      window.setInterval(() => {
        if (!this.ctx || !this.enabled || this.ctx.state !== 'running' || this.currentTrack !== 'kurogane' || !this.kuroganeGain || this.useCustomBossBgm()) return;
        const now = this.ctx.currentTime;
        const step = this.kuroganeStep % 32;
        const bar = Math.floor(step / 8);

        const osc = this.ctx.createOscillator();
        const flt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(kuroNotes[step], now);
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(1600, now);
        flt.frequency.exponentialRampToValueAtTime(480, now + 0.16);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.11, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
        osc.connect(flt);
        flt.connect(g);
        g.connect(this.kuroganeGain);
        osc.start(now);
        osc.stop(now + 0.18);

        if (step % 2 === 0) {
          const bOsc = this.ctx.createOscillator();
          const bG = this.ctx.createGain();
          bOsc.type = 'triangle';
          bOsc.frequency.setValueAtTime(kuroBass[bar], now);
          bG.gain.setValueAtTime(0.24, now);
          bG.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
          bOsc.connect(bG);
          bG.connect(this.kuroganeGain);
          bOsc.start(now);
          bOsc.stop(now + 0.3);
        }

        const sub = step % 8;
        if (sub === 0 || sub === 3 || sub === 4 || sub === 6) {
          const tOsc = this.ctx.createOscillator();
          const tG = this.ctx.createGain();
          tOsc.type = 'sine';
          tOsc.frequency.setValueAtTime(sub === 0 ? 115 : 95, now);
          tOsc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
          tG.gain.setValueAtTime(sub === 0 ? 0.38 : 0.24, now);
          tG.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
          tOsc.connect(tG);
          tG.connect(this.kuroganeGain);
          tOsc.start(now);
          tOsc.stop(now + 0.2);
        }

        this.kuroganeStep++;
      }, 175),
    );

    const mizuNotes = [
      329.63, 493.88, 659.25, 783.99, 987.77, 783.99, 659.25, 493.88,
      261.63, 392.0, 493.88, 659.25, 783.99, 659.25, 493.88, 392.0,
      293.66, 440.0, 587.33, 659.25, 880.0, 659.25, 587.33, 440.0,
      246.94, 369.99, 493.88, 587.33, 739.99, 587.33, 493.88, 369.99,
    ];
    const mizuBass = [82.41, 65.41, 73.42, 61.74];

    this.intervals.push(
      window.setInterval(() => {
        if (!this.ctx || !this.enabled || this.ctx.state !== 'running' || this.currentTrack !== 'mizuchi' || !this.mizuchiGain || this.useCustomBossBgm()) return;
        const now = this.ctx.currentTime;
        const step = this.mizuchiStep % 32;
        const bar = Math.floor(step / 8);

        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(mizuNotes[step], now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.14, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(g);
        g.connect(this.mizuchiGain);
        osc.start(now);
        osc.stop(now + 0.3);

        if (step % 4 === 0) {
          const bell = this.ctx.createOscillator();
          const bg = this.ctx.createGain();
          bell.type = 'sine';
          bell.frequency.setValueAtTime(mizuNotes[step] * 2.0, now);
          bg.gain.setValueAtTime(0.08, now);
          bg.gain.exponentialRampToValueAtTime(0.0008, now + 0.45);
          bell.connect(bg);
          bg.connect(this.mizuchiGain);
          bell.start(now);
          bell.stop(now + 0.48);
        }

        if (step % 2 === 0) {
          const bOsc = this.ctx.createOscillator();
          const bFlt = this.ctx.createBiquadFilter();
          const bG = this.ctx.createGain();
          bOsc.type = 'sawtooth';
          bOsc.frequency.setValueAtTime(mizuBass[bar], now);
          bFlt.type = 'lowpass';
          bFlt.frequency.setValueAtTime(340, now);
          bG.gain.setValueAtTime(0.22, now);
          bG.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
          bOsc.connect(bFlt);
          bFlt.connect(bG);
          bG.connect(this.mizuchiGain);
          bOsc.start(now);
          bOsc.stop(now + 0.26);
        }

        this.mizuchiStep++;
      }, 150),
    );

    const vaelorArp = [
      220.0, 329.63, 440.0, 523.25, 659.25, 523.25, 440.0, 329.63,
      174.61, 261.63, 349.23, 440.0, 523.25, 440.0, 349.23, 261.63,
      196.0, 293.66, 392.0, 493.88, 587.33, 493.88, 392.0, 293.66,
      164.81, 246.94, 329.63, 415.3, 493.88, 415.3, 329.63, 246.94,
    ];
    const vaelorChoir = [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [196.0, 246.94, 293.66],
      [164.81, 207.65, 246.94],
    ];
    const vaelorBass = [55.0, 43.65, 49.0, 41.2];

    this.intervals.push(
      window.setInterval(() => {
        if (!this.ctx || !this.enabled || this.ctx.state !== 'running' || this.currentTrack !== 'vaelor' || !this.vaelorGain || this.useCustomBossBgm()) return;
        const now = this.ctx.currentTime;
        const step = this.vaelorStep % 32;
        const bar = Math.floor(step / 8);

        const osc = this.ctx.createOscillator();
        const flt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(vaelorArp[step], now);
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(2200, now);
        flt.frequency.exponentialRampToValueAtTime(520, now + 0.14);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.11, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.connect(flt);
        flt.connect(g);
        g.connect(this.vaelorGain);
        osc.start(now);
        osc.stop(now + 0.16);

        if (step % 8 === 0) {
          vaelorChoir[bar].forEach((freq) => {
            if (!this.ctx || !this.vaelorGain) return;
            const co = this.ctx.createOscillator();
            const cf = this.ctx.createBiquadFilter();
            const cg = this.ctx.createGain();
            co.type = 'sawtooth';
            co.frequency.setValueAtTime(freq, now);
            cf.type = 'bandpass';
            cf.frequency.setValueAtTime(750, now);
            cf.Q.value = 1.8;
            cg.gain.setValueAtTime(0.001, now);
            cg.gain.linearRampToValueAtTime(0.09, now + 0.25);
            cg.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
            co.connect(cf);
            cf.connect(cg);
            cg.connect(this.vaelorGain);
            co.start(now);
            co.stop(now + 1.3);
          });
        }

        if (step % 2 === 0) {
          const bOsc = this.ctx.createOscillator();
          const bG = this.ctx.createGain();
          bOsc.type = 'triangle';
          bOsc.frequency.setValueAtTime(vaelorBass[bar], now);
          bG.gain.setValueAtTime(0.26, now);
          bG.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
          bOsc.connect(bG);
          bG.connect(this.vaelorGain);
          bOsc.start(now);
          bOsc.stop(now + 0.24);
        }

        this.vaelorStep++;
      }, 145),
    );

    const endingMelody = [
      523.25, 659.25, 783.99, 659.25, 587.33, 523.25, 440.0, 523.25,
      392.0, 493.88, 587.33, 659.25, 523.25, 440.0, 392.0, 329.63,
    ];
    const endingStrings = [
      [130.81, 196.0, 261.63, 329.63],
      [110.0, 164.81, 220.0, 261.63],
      [174.61, 220.0, 261.63, 349.23],
      [196.0, 246.94, 293.66, 392.0],
    ];

    this.intervals.push(
      window.setInterval(() => {
        if (!this.ctx || !this.enabled || this.ctx.state !== 'running' || this.currentTrack !== 'ending' || !this.endingGain) return;
        const now = this.ctx.currentTime;
        const step = this.endingStep % 16;
        const bar = Math.floor(step / 4);

        const pOsc = this.ctx.createOscillator();
        const pG = this.ctx.createGain();
        pOsc.type = 'triangle';
        pOsc.frequency.setValueAtTime(endingMelody[step], now);
        pG.gain.setValueAtTime(0.001, now);
        pG.gain.linearRampToValueAtTime(0.2, now + 0.025);
        pG.gain.exponentialRampToValueAtTime(0.0008, now + 1.6);
        pOsc.connect(pG);
        pG.connect(this.endingGain);
        pOsc.start(now);
        pOsc.stop(now + 1.65);

        if (step % 4 === 0) {
          endingStrings[bar].forEach((f) => {
            if (!this.ctx || !this.endingGain) return;
            const sOsc = this.ctx.createOscillator();
            const sFlt = this.ctx.createBiquadFilter();
            const sG = this.ctx.createGain();
            sOsc.type = 'sawtooth';
            sOsc.frequency.setValueAtTime(f, now);
            sFlt.type = 'lowpass';
            sFlt.frequency.setValueAtTime(580, now);
            sG.gain.setValueAtTime(0.001, now);
            sG.gain.linearRampToValueAtTime(0.055, now + 0.8);
            sG.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
            sOsc.connect(sFlt);
            sFlt.connect(sG);
            sG.connect(this.endingGain);
            sOsc.start(now);
            sOsc.stop(now + 3.3);
          });
        }

        this.endingStep++;
      }, 680),
    );
  }

  playFootstep(surface = 'grass', isSprint = false) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const vol = isSprint ? 0.28 : 0.19;
    const jitter = 0.88 + Math.random() * 0.22;

    if (surface === 'grass' && this.sfxBuffers.stepGrass) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.sfxBuffers.stepGrass;
      src.playbackRate.setValueAtTime((isSprint ? 1.06 : 0.94) + (Math.random() - 0.5) * 0.12, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol * 1.15 * jitter, now);
      src.connect(g);
      g.connect(this.sfxGain);
      src.start(now);
      return;
    }

    if ((surface === 'stone' || surface === 'dirt') && this.sfxBuffers.stepGround) {
      // 4 crisp real footsteps inside step-ground.mp3 — cycle cleanly so strides never sound robotic
      const slices: [number, number][] = [
        [0.01, 0.30],
        [0.52, 0.22],
        [1.04, 0.18],
        [1.53, 0.23],
      ];
      const [offset, dur] = slices[this.groundStepIdx % slices.length];
      this.groundStepIdx = (this.groundStepIdx + 1) % slices.length;

      const src = this.ctx.createBufferSource();
      src.buffer = this.sfxBuffers.stepGround;
      const baseRate = surface === 'dirt' ? 0.86 : 1.0;
      src.playbackRate.setValueAtTime(baseRate + (isSprint ? 0.06 : 0) + (Math.random() - 0.5) * 0.09, now);
      const g = this.ctx.createGain();
      const stepGain = vol * (surface === 'dirt' ? 0.62 : 0.72) * jitter;
      g.gain.setValueAtTime(stepGain, now);
      g.gain.setValueAtTime(stepGain, now + Math.max(0.02, dur - 0.04));
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(g);
      g.connect(this.sfxGain);
      src.start(now, offset, dur);
      return;
    }

    if (surface === 'water' && this.sfxBuffers.stepWater) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.sfxBuffers.stepWater;
      src.playbackRate.setValueAtTime((isSprint ? 1.08 : 0.94) + (Math.random() - 0.5) * 0.14, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol * 1.18 * jitter, now);
      src.connect(g);
      g.connect(this.sfxGain);
      src.start(now);
      return;
    }

    if (!this.noiseBuffer) return;
    if (surface === 'wood') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175 + Math.random() * 55, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.065);
      g.gain.setValueAtTime(vol * 1.1, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.08);
      return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    flt.type = 'bandpass';
    if (surface === 'water') {
      flt.frequency.setValueAtTime(1600 + Math.random() * 650, now);
      flt.Q.value = 1.2;
      g.gain.setValueAtTime(vol * 1.25, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else if (surface === 'stone' || surface === 'dirt') {
      flt.frequency.setValueAtTime(surface === 'stone' ? 1150 : 750, now);
      flt.Q.value = 1.8;
      g.gain.setValueAtTime(vol * 0.85, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    } else {
      flt.frequency.setValueAtTime(950 + Math.random() * 350, now);
      flt.Q.value = 1.0;
      g.gain.setValueAtTime(vol * 0.72, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    }
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random() * 0.8, 0.17);
  }

  playJump() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playLand() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playDash() {
    if (!this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(420, now);
    flt.frequency.exponentialRampToValueAtTime(2400, now + 0.11);
    flt.frequency.exponentialRampToValueAtTime(600, now + 0.28);
    flt.Q.value = 1.6;
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.38, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now, 0, 0.32);
  }

  playSwordSwing(comboStep: number) {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.slash) {
      const rate =
        comboStep === 1
          ? 0.98 + (Math.random() - 0.5) * 0.08
          : comboStep === 2
            ? 1.12 + (Math.random() - 0.5) * 0.08
            : 0.84 + (Math.random() - 0.5) * 0.06;
      const vol = comboStep === 3 ? 1.05 : comboStep === 2 ? 0.9 : 0.85;
      this.playSfxBuffer(this.sfxBuffers.slash, vol, rate);
      return;
    }
    if (!this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    flt.type = 'bandpass';
    const startF = comboStep === 1 ? 1200 : comboStep === 2 ? 1500 : 900;
    const endF = comboStep === 3 ? 2800 : 450;
    flt.frequency.setValueAtTime(startF, now);
    flt.frequency.exponentialRampToValueAtTime(endF, now + 0.16);
    flt.Q.value = 2.2;
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(comboStep === 3 ? 0.45 : 0.32, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now, 0.1, 0.22);
  }

  playHitImpact(isHeavy = false) {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.impact) {
      const rate = isHeavy
        ? 0.88 + (Math.random() - 0.5) * 0.06
        : 1.03 + (Math.random() - 0.5) * 0.1;
      this.playSfxBuffer(this.sfxBuffers.impact, isHeavy ? 1.08 : 0.85, rate);
      // Layer crisp metallic shimmer ring on heavy / critical hits!
      if (isHeavy && this.sfxBuffers.parry) {
        this.playSfxBuffer(this.sfxBuffers.parry, 0.4, 1.18 + (Math.random() - 0.5) * 0.06);
      }
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isHeavy ? 220 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + (isHeavy ? 0.18 : 0.11));
    g.gain.setValueAtTime(isHeavy ? 0.48 : 0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isHeavy ? 0.2 : 0.12));
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.22);

    const mOsc = this.ctx.createOscillator();
    const mG = this.ctx.createGain();
    mOsc.type = 'sine';
    mOsc.frequency.setValueAtTime(isHeavy ? 1480 : 1850, now);
    mOsc.frequency.exponentialRampToValueAtTime(920, now + 0.12);
    mG.gain.setValueAtTime(0.14, now);
    mG.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    mOsc.connect(mG);
    mG.connect(this.sfxGain);
    mOsc.start(now);
    mOsc.stop(now + 0.15);
  }

  playSkillWave() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.slash) {
      this.playSfxBuffer(this.sfxBuffers.slash, 0.92, 0.78);
    }
    if (this.sfxBuffers.parry) {
      this.playSfxBuffer(this.sfxBuffers.parry, 0.44, 1.24);
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(960, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.38);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(2400, now);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  playBossWindup() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.parry) {
      this.playSfxBuffer(this.sfxBuffers.parry, 0.38, 1.28 + (Math.random() - 0.5) * 0.08);
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.22);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playBossSlam() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.powerPunch) {
      this.playSfxBuffer(this.sfxBuffers.powerPunch, 0.96, 0.92 + (Math.random() - 0.5) * 0.1);
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.45);
    g.gain.setValueAtTime(this.sfxBuffers.powerPunch ? 0.36 : 0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.52);
  }

  playBossRoar() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.linearRampToValueAtTime(72, now + 0.65);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(600, now);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  playHydroSpear() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.waterSplash) {
      this.playSfxBuffer(this.sfxBuffers.waterSplash, 0.46, 1.48 + (Math.random() - 0.5) * 0.14);
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1150, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.16);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playGeyserBlast() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.waterSplash) {
      this.playSfxBuffer(this.sfxBuffers.waterSplash, 0.96, 0.96 + (Math.random() - 0.5) * 0.12);
      return;
    }
    if (!this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(550, now);
    flt.frequency.exponentialRampToValueAtTime(2200, now + 0.14);
    flt.frequency.exponentialRampToValueAtTime(700, now + 0.36);
    flt.Q.value = 1.2;
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.46, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now, 0, 0.4);
  }

  playMizuchiVortexBurst() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.waterSplash) {
      this.playSfxBuffer(this.sfxBuffers.waterSplash, 1.08, 0.84);
    }
    if (this.sfxBuffers.powerPunch) {
      this.playSfxBuffer(this.sfxBuffers.powerPunch, 0.72, 0.86);
    }
    if (!this.sfxBuffers.waterSplash) {
      this.playGeyserBlast();
    }
  }

  playEclipseBurst(isHeavy = false) {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.eclipseBlast) {
      const rate = isHeavy
        ? 0.84 + (Math.random() - 0.5) * 0.06
        : 1.0 + (Math.random() - 0.5) * 0.1;
      this.playSfxBuffer(this.sfxBuffers.eclipseBlast, isHeavy ? 1.04 : 0.86, rate);
      if (isHeavy && this.sfxBuffers.powerPunch) {
        this.playSfxBuffer(this.sfxBuffers.powerPunch, 0.68, 0.88);
      }
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isHeavy ? 260 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + (isHeavy ? 0.38 : 0.24));
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1100, now);
    flt.Q.value = 1.6;
    g.gain.setValueAtTime(isHeavy ? 0.44 : 0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isHeavy ? 0.4 : 0.26));
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  playTreeHit(isHeavy = false) {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.hitTree) {
      const rate = isHeavy
        ? 0.9 + (Math.random() - 0.5) * 0.08
        : 1.02 + (Math.random() - 0.5) * 0.12;
      this.playSfxBuffer(this.sfxBuffers.hitTree, isHeavy ? 1.0 : 0.84, rate);
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isHeavy ? 170 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.11);
    g.gain.setValueAtTime(isHeavy ? 0.42 : 0.3, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playPlayerDeath() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [329.63, 246.94, 174.61].forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx === 2 ? 'sine' : 'triangle';
      const t0 = now + idx * 0.11;
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, t0 + 0.65);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(idx === 2 ? 0.28 : 0.18, t0 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.75);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + 0.78);
    });
  }

  playRespawnReveal() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.respawnReveal) {
      this.playSfxBuffer(this.sfxBuffers.respawnReveal, 0.95, 1.0);
      return;
    }
    this.playHealChime();
  }

  playVortexHum() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.linearRampToValueAtTime(340, now + 1.4);
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.26, now + 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.6);
  }

  playPlayerHurt() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.18);
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playVictoryFanfare() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.09);
      g.gain.setValueAtTime(0.001, now + i * 0.09);
      g.gain.linearRampToValueAtTime(0.16, now + i * 0.09 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 1.35);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 1.45);
    });
  }

  playSealShatter() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [880, 1174.66, 1567.98, 2093.0].forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.05);
      osc.frequency.exponentialRampToValueAtTime(f * 1.15, now + i * 0.05 + 0.5);
      g.gain.setValueAtTime(0.2, now + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.9);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.95);
    });
  }

  playVaelorBeamCharge() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.vaelorLaserZap) {
      // Rising harmonic charge-up slice synced cleanly to VAELOR's ~0.95s post-teleport windup
      this.playSfxSlice(this.sfxBuffers.vaelorLaserZap, {
        volume: 0.88,
        playbackRate: 0.96,
        offsetRatio: 0.0,
        durationRatio: 0.44,
        maxPlaySec: 0.96,
        fadeIn: 0.03,
        fadeOut: 0.1,
        lowpassHz: 3600,
        trackAsVaelorCharge: true,
      });
      return;
    }
    this.playBossWindup();
  }

  playLaserHum() {
    if (!this.ctx || !this.sfxGain) return;
    this.stopVaelorChargeSfx();
    if (this.sfxBuffers.vaelorLaserZap) {
      // Deep celestial laser discharge for Stage 1 rotating Eclipse Light Beam
      this.playSfxSlice(this.sfxBuffers.vaelorLaserZap, {
        volume: 0.96,
        playbackRate: 0.78,
        offsetRatio: 0.42,
        durationRatio: 0.58,
        fadeIn: 0.015,
        fadeOut: 0.22,
        lowpassHz: 4600,
      });
    } else if (this.sfxBuffers.eclipseBlast) {
      this.playSfxBuffer(this.sfxBuffers.eclipseBlast, 0.78, 0.94);
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.linearRampToValueAtTime(360, now + 0.45);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(820, now);
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(this.sfxBuffers.vaelorLaserZap ? 0.16 : 0.24, now + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 2.45);
  }

  playVaelorSkyBeamStrike() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.vaelorLaserZap) {
      // Crisp pitch-varied laser discharge slice for Stage 2 vertical Sky-Falling Light Beams
      this.playSfxSlice(this.sfxBuffers.vaelorLaserZap, {
        volume: 0.58,
        playbackRate: 0.98 + (Math.random() - 0.5) * 0.18,
        offsetRatio: 0.45,
        durationRatio: 0.34,
        maxPlaySec: 0.48,
        fadeIn: 0.01,
        fadeOut: 0.14,
        lowpassHz: 4800,
      });
      if (this.sfxBuffers.eclipseBlast) {
        this.playSfxBuffer(this.sfxBuffers.eclipseBlast, 0.38, 1.14 + (Math.random() - 0.5) * 0.12);
      }
      return;
    }
    this.playEclipseBurst(false);
  }

  playVaelorUltimateCharge() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.vaelorChargedLaser) {
      // Dramatic rising turbine swell synced to Stage 3A's 2.65s Celestial Energy Orb summon
      this.playSfxSlice(this.sfxBuffers.vaelorChargedLaser, {
        volume: 0.94,
        playbackRate: 0.92,
        offsetRatio: 0.0,
        durationRatio: 0.48,
        maxPlaySec: 2.7,
        fadeIn: 0.05,
        fadeOut: 0.18,
        trackAsVaelorCharge: true,
      });
      return;
    }
    this.playBossWindup();
  }

  playVaelorUltimateThrow() {
    if (!this.ctx || !this.sfxGain) return;
    this.stopVaelorChargeSfx();
    if (this.sfxBuffers.vaelorChargedLaser) {
      // Colossal charged-laser release & booming blast tail for Stage 3B overhead orb throw!
      this.playSfxSlice(this.sfxBuffers.vaelorChargedLaser, {
        volume: 1.08,
        playbackRate: 0.88,
        offsetRatio: 0.47,
        durationRatio: 0.53,
        fadeIn: 0.012,
        fadeOut: 0.26,
      });
      return;
    }
    this.playEclipseBurst(true);
  }

  playSlowMoFinisher() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 1.15);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.34, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.3);
  }

  playVaelorDeathImplosion() {
    if (!this.ctx || !this.sfxGain) return;
    this.stopVaelorChargeSfx();
    const now = this.ctx.currentTime;
    // Smooth, balanced celestial gravity-pull swell leading into the supernova (never clips)
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 1.75);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(520, now);
    flt.frequency.exponentialRampToValueAtTime(1650, now + 1.75);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.2, now + 0.55);
    g.gain.linearRampToValueAtTime(0.24, now + 1.55);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.9);

    // Subtle crystalline upper overtone shimmer
    const hi = this.ctx.createOscillator();
    const hiG = this.ctx.createGain();
    hi.type = 'sine';
    hi.frequency.setValueAtTime(440, now);
    hi.frequency.exponentialRampToValueAtTime(880, now + 1.7);
    hiG.gain.setValueAtTime(0.001, now);
    hiG.gain.linearRampToValueAtTime(0.075, now + 0.8);
    hiG.gain.exponentialRampToValueAtTime(0.001, now + 1.82);
    hi.connect(hiG);
    hiG.connect(this.sfxGain);
    hi.start(now);
    hi.stop(now + 1.86);
  }

  playRestorationSwell() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [261.63, 329.63, 392.0, 523.25, 659.25].forEach((f) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 1.1);
      g.gain.exponentialRampToValueAtTime(0.001, now + 3.4);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 3.5);
    });
  }

  playDialogueTick() {
    if (!this.ctx || this.ctx.state !== 'running' || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520 + Math.random() * 90, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.032);
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playKatanaDraw() {
    if (!this.ctx || this.ctx.state !== 'running' || !this.sfxGain) return;
    if (this.sfxBuffers.parry) {
      this.playSfxBuffer(this.sfxBuffers.parry, 0.82, 1.06);
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(2420, now + 0.22);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  playBossParry() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.parry) {
      this.playSfxBuffer(this.sfxBuffers.parry, 1.12, 1.04 + (Math.random() - 0.5) * 0.08);
    }
    // Crisp high-steel overtone resonance so blade clashes cut through boss music
    const now = this.ctx.currentTime;
    [1760, 2637].forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.86, now + 0.26);
      g.gain.setValueAtTime(idx === 0 ? 0.22 : 0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.3);
    });
  }

  playGuardBreak() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.impact) {
      this.playSfxBuffer(this.sfxBuffers.impact, 1.15, 0.78);
    }
    if (this.sfxBuffers.parry) {
      this.playSfxBuffer(this.sfxBuffers.parry, 0.92, 0.72);
    }
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(190, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.32);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(950, now);
    subG.gain.setValueAtTime(0.42, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    sub.connect(flt);
    flt.connect(subG);
    subG.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.37);
  }

  playHealChime() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + i * 0.065;
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.95);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + 1.0);
    });
  }

  playSupernovaExplosion() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Balanced warm sub-bass detonation drop (cinematic weight without clipping)
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 1.35);
    subG.gain.setValueAtTime(0.001, now);
    subG.gain.linearRampToValueAtTime(0.34, now + 0.028);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
    sub.connect(subG);
    subG.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 1.6);

    // Filtered radiant celestial supernova chord burst (clean headroom)
    const chordFlt = this.ctx.createBiquadFilter();
    chordFlt.type = 'lowpass';
    chordFlt.frequency.setValueAtTime(2400, now);
    chordFlt.frequency.exponentialRampToValueAtTime(920, now + 1.9);
    chordFlt.connect(this.sfxGain);

    [440, 554.37, 659.25, 880, 1318.5].forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.042;
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 1.04, t0 + 1.65);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.068, t0 + 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 2.05);
      osc.connect(g);
      g.connect(chordFlt);
      osc.start(t0);
      osc.stop(t0 + 2.1);
    });
  }

  playElectricShock(heavy = false) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const dur = heavy ? 0.34 : 0.16;

    // High-voltage sawtooth crackle buzz
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(heavy ? 185 : 240 + Math.random() * 140, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 62 : 95, now + dur);
    og.gain.setValueAtTime(heavy ? 0.24 : 0.13, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(og);
    og.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // Crisp bandpass-filtered electric arc snap noise
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(heavy ? 3100 : 3800 + Math.random() * 1200, now);
      bp.Q.value = 2.5;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.38 : 0.2, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + dur + 0.02);
    }
  }

  playPerfectDodge() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Crisp anime time-dilation shimmer chord (crystalline high chime)
    [880, 1318.5, 1760].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      const t0 = now + i * 0.025;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, t0 + 0.42);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(i === 0 ? 0.16 : 0.11, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.48);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + 0.5);
    });

    // Subtle deep time-slow whoosh drop
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(240, now);
    sub.frequency.exponentialRampToValueAtTime(58, now + 0.36);
    subG.gain.setValueAtTime(0.001, now);
    subG.gain.linearRampToValueAtTime(0.24, now + 0.02);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    sub.connect(subG);
    subG.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.42);
  }

  /** Smoothly muffles BGM & night ambience during Perfect Dodge slow-mo while keeping SFX crisp. */
  setSlowMoFilter(strength: number) {
    if (!this.ctx || !this.musicSlowMoFilter) return;
    const clamped = Math.max(0, Math.min(1, strength));
    // Exponential perceptual curve: 20kHz (open) -> ~950Hz (deep cinema bullet-time muffle)
    const targetHz = 20000 * Math.pow(950 / 20000, clamped);
    const now = this.ctx.currentTime;
    this.musicSlowMoFilter.frequency.setTargetAtTime(targetHz, now, clamped > 0.05 ? 0.045 : 0.14);
  }

  playCounterSlash() {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.slash) {
      this.playSfxBuffer(this.sfxBuffers.slash, 0.96, 1.18);
    }
    if (this.sfxBuffers.parry) {
      this.playSfxBuffer(this.sfxBuffers.parry, 0.52, 1.32);
    }
    const now = this.ctx.currentTime;
    // Razor-sharp golden flash overtone
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.2, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playLockOnToggle(locked: boolean) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(locked ? 740 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(locked ? 1180 : 410, now + 0.085);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playMapOpen(opening: boolean) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const freqs = opening ? [523.25, 783.99] : [659.25, 440.0];
    freqs.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.045;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * (opening ? 1.06 : 0.94), t0 + 0.16);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.09, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.19);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + 0.21);
    });
  }

  playMapSelect() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.09);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.095, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playTeleport() {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Luminous ascending crystalline harp chord (Aether warp)
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      const t0 = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t0 + 0.55);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.11 - i * 0.012, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.62);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + 0.65);
    });

    // Soft airy shimmer swell
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(900, now);
      bp.frequency.exponentialRampToValueAtTime(3400, now + 0.48);
      bp.Q.value = 3.2;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.11, now + 0.18);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.6);
    }
  }

  playSamuraiUnsheathe(intense = false) {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.samuraiUnsheathe) {
      const rate = intense
        ? 0.91 + (Math.random() - 0.5) * 0.05
        : 1.02 + (Math.random() - 0.5) * 0.08;
      this.playSfxBuffer(this.sfxBuffers.samuraiUnsheathe, intense ? 1.05 : 0.92, rate);
      return;
    }
    this.playKatanaDraw();
  }

  playSamuraiSlash(intensity: 'light' | 'medium' | 'heavy' = 'medium') {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.samuraiSlice) {
      const rate =
        intensity === 'light'
          ? 1.12 + (Math.random() - 0.5) * 0.08
          : intensity === 'heavy'
            ? 0.85 + (Math.random() - 0.5) * 0.06
            : 0.98 + (Math.random() - 0.5) * 0.08;
      const vol = intensity === 'heavy' ? 0.86 : intensity === 'light' ? 0.66 : 0.76;
      this.playSfxBuffer(this.sfxBuffers.samuraiSlice, vol, rate);
      return;
    }
    this.playSwordSwing(intensity === 'heavy' ? 3 : intensity === 'light' ? 2 : 1);
  }

  playSamuraiClash(isPerfect = false) {
    if (!this.ctx || !this.sfxGain) return;
    if (this.sfxBuffers.samuraiClash) {
      const rate = isPerfect
        ? 1.06 + (Math.random() - 0.5) * 0.05
        : 0.96 + (Math.random() - 0.5) * 0.08;
      this.playSfxBuffer(this.sfxBuffers.samuraiClash, isPerfect ? 0.94 : 0.8, rate);
      if (isPerfect && this.sfxBuffers.parry) {
        this.playSfxBuffer(this.sfxBuffers.parry, 0.52, 1.18);
      }
      return;
    }
    this.playBossParry();
  }

  playSamuraiSteelHit(isHeavy = false) {
    if (!this.ctx || !this.sfxGain) return;
    this.playHitImpact(isHeavy);
    if (this.sfxBuffers.samuraiClash) {
      this.playSfxBuffer(
        this.sfxBuffers.samuraiClash,
        isHeavy ? 0.48 : 0.34,
        (isHeavy ? 0.94 : 1.14) + (Math.random() - 0.5) * 0.08,
      );
    }
  }
}
