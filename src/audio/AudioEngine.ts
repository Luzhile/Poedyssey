import type { GamePhase } from '../types/chapter';

export type MusicId = 'atlas' | 'sail' | 'spire' | 'trench' | 'verse';
export type AmbienceId = 'tide' | 'gale' | 'wake' | 'canopy' | 'pressure' | 'screw';
export type SfxId =
  | 'open'
  | 'page'
  | 'depart'
  | 'marker'
  | 'cross'
  | 'land'
  | 'watcher'
  | 'walker'
  | 'dialogue'
  | 'word'
  | 'bell'
  | 'mill'
  | 'leaves'
  | 'cloth'
  | 'hull'
  | 'dive'
  | 'ballast'
  | 'ping'
  | 'echo'
  | 'bubbles'
  | 'fish'
  | 'wreck'
  | 'axis'
  | 'rise'
  | 'line'
  | 'pick'
  | 'return'
  | 'seal_d'
  | 'seal_a'
  | 'seal_e'
  | 'complete'
  | 'archive'
  | 'circle';

export interface AudioMixSettings {
  muted: boolean;
  musicVolume: number;
  ambienceVolume: number;
  sfxVolume: number;
}

export interface PlaySfxOptions {
  pan?: number;
  delaySec?: number;
  gain?: number;
}

const DEFAULT_MUSIC_VOL = 0.72;
const DEFAULT_AMBIENCE_VOL = 0.62;
const DEFAULT_SFX_VOL = 0.86;
const PAUSE_DUCK_GAIN = 0.35;

interface ActiveMusicChannel {
  id: MusicId;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface ActiveAmbienceChannel {
  id: AmbienceId;
  source: AudioBufferSourceNode | null;
  gain: GainNode;
  starting: boolean;
}

function phaseToMusic(phase: GamePhase): MusicId {
  switch (phase) {
    case 'TITLE':
    case 'PROLOGUE':
    case 'CHART':
      return 'atlas';
    case 'SAILING':
    case 'CROSSING':
      return 'sail';
    case 'ISLAND':
      return 'spire';
    case 'TRANSFORM':
    case 'UNDERWATER':
      return 'trench';
    case 'SURFACING':
    case 'COMPOSING':
      return 'verse';
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

/**
 * Sample-accurate Web Audio engine for 《Poedyssey · 红帆诗航》.
 * - 3 independent buses: music (72%), ambience (62%), sfx (86%).
 * - Seamless loop playback for WAV music & ambience assets in public/audio/.
 * - Scene-based crossfading (1.6s normal, 0.72s on dive), pause ducking,
 *   and automatic suspend/resume on document visibilitychange.
 */
class AudioEngineImpl {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;

  private initialized = false;
  private muted = false;
  private paused = false;
  private musicVolume = DEFAULT_MUSIC_VOL;
  private ambienceVolume = DEFAULT_AMBIENCE_VOL;
  private sfxVolume = DEFAULT_SFX_VOL;

  private currentPhase: GamePhase = 'TITLE';
  private windProximity = 0;
  private boatSpeed01 = 0;
  private subSpeed01 = 0;

  private bufferCache = new Map<string, AudioBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();

  private activeMusic: ActiveMusicChannel | null = null;
  private targetMusicId: MusicId | null = null;
  private musicSwitchSeq = 0;

  private ambienceChannels = new Map<AmbienceId, ActiveAmbienceChannel>();
  private visibilityListenerBound = false;

  public isInitialized(): boolean {
    return this.initialized;
  }

  public ensureStarted(settings: Partial<AudioMixSettings>, phase: GamePhase): void {
    this.applySettings(settings);
    this.currentPhase = phase;

    if (!this.initialized) {
      this.init();
    }
    if (this.ctx && this.ctx.state === 'suspended' && !document.hidden) {
      this.ctx.resume().catch(() => {});
    }
    this.applySettings(settings);
    this.setPhase(phase);
  }

  private init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.computeMasterGain();
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      const musicBus = ctx.createGain();
      musicBus.gain.value = this.musicVolume;
      musicBus.connect(masterGain);
      this.musicBus = musicBus;

      const ambienceBus = ctx.createGain();
      ambienceBus.gain.value = this.ambienceVolume;
      ambienceBus.connect(masterGain);
      this.ambienceBus = ambienceBus;

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = this.sfxVolume;
      sfxBus.connect(masterGain);
      this.sfxBus = sfxBus;

      this.bindVisibilityHandler();
      this.initialized = true;
    } catch {
      // Audio failure must never block gameplay
    }
  }

  private bindVisibilityHandler(): void {
    if (this.visibilityListenerBound || typeof document === 'undefined') return;
    this.visibilityListenerBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        if (this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      } else if (this.initialized && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    });
  }

  private computeMasterGain(): number {
    if (this.muted) return 0;
    return this.paused ? PAUSE_DUCK_GAIN : 1.0;
  }

  private syncMasterGain(timeConstant = 0.08): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.computeMasterGain(), now, timeConstant);
  }

  public applySettings(settings: Partial<AudioMixSettings>): void {
    if (typeof settings.muted === 'boolean') {
      this.muted = settings.muted;
    }
    if (typeof settings.musicVolume === 'number') {
      this.musicVolume = clamp01(settings.musicVolume);
    }
    if (typeof settings.ambienceVolume === 'number') {
      this.ambienceVolume = clamp01(settings.ambienceVolume);
    }
    if (typeof settings.sfxVolume === 'number') {
      this.sfxVolume = clamp01(settings.sfxVolume);
    }

    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.syncMasterGain(0.06);
    if (this.musicBus) {
      this.musicBus.gain.setTargetAtTime(this.musicVolume, now, 0.06);
    }
    if (this.ambienceBus) {
      this.ambienceBus.gain.setTargetAtTime(this.ambienceVolume, now, 0.06);
    }
    if (this.sfxBus) {
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, now, 0.06);
    }
  }

  public setMuted(muted: boolean): void {
    this.applySettings({ muted });
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.syncMasterGain(0.14);
  }

  public setPhase(phase: GamePhase): void {
    const prevPhase = this.currentPhase;
    this.currentPhase = phase;
    if (!this.initialized || !this.ctx) return;

    const nextMusic = phaseToMusic(phase);
    const isDiveTransition =
      (phase === 'TRANSFORM' || phase === 'UNDERWATER') &&
      (prevPhase === 'ISLAND' || prevPhase === 'SAILING' || prevPhase === 'CROSSING');

    this.transitionMusic(nextMusic, isDiveTransition ? 0.72 : 1.6);
    this.syncAmbience(0.45);
    this.prefetchForPhase(phase);
  }

  public setWindProximity(proximity01: number): void {
    this.windProximity = clamp01(proximity01);
    if (!this.initialized || !this.ctx) return;
    if (this.currentPhase === 'SAILING') {
      this.updateAmbienceGain('gale', this.getAmbienceTargetGain('gale'), 0.14);
    }
  }

  public setBoatSpeed(speed01: number): void {
    this.boatSpeed01 = clamp01(speed01);
    if (!this.initialized || !this.ctx) return;
    if (this.currentPhase === 'SAILING' || this.currentPhase === 'PROLOGUE') {
      this.updateAmbienceGain('wake', this.getAmbienceTargetGain('wake'), 0.16);
    }
  }

  public setSubSpeed(speed01: number): void {
    this.subSpeed01 = clamp01(speed01);
    if (!this.initialized || !this.ctx) return;
    if (this.currentPhase === 'UNDERWATER') {
      this.updateAmbienceGain('screw', this.getAmbienceTargetGain('screw'), 0.14);
    }
  }

  private async loadBuffer(relPath: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(relPath);
    if (cached) return cached;

    const inFlight = this.loadingPromises.get(relPath);
    if (inFlight) return inFlight;

    const ctx = this.ctx;
    if (!ctx) return null;

    const url = `./audio/${relPath}`;
    const promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        this.bufferCache.set(relPath, decoded);
        this.loadingPromises.delete(relPath);
        return decoded;
      })
      .catch(() => {
        this.loadingPromises.delete(relPath);
        return null;
      });

    this.loadingPromises.set(relPath, promise);
    return promise;
  }

  private prefetchForPhase(phase: GamePhase): void {
    if (!this.ctx) return;
    const paths: string[] = [];
    if (phase === 'TITLE' || phase === 'PROLOGUE' || phase === 'CHART') {
      paths.push('music/sail.wav', 'ambience/tide.wav', 'sfx/open.wav', 'sfx/page.wav', 'sfx/depart.wav');
    } else if (phase === 'SAILING' || phase === 'CROSSING') {
      paths.push('music/spire.wav', 'ambience/canopy.wav', 'sfx/cross.wav', 'sfx/land.wav');
    } else if (phase === 'ISLAND') {
      paths.push(
        'music/trench.wav',
        'ambience/pressure.wav',
        'sfx/watcher.wav',
        'sfx/walker.wav',
        'sfx/dialogue.wav',
        'sfx/word.wav',
        'sfx/bell.wav',
        'sfx/dive.wav'
      );
    } else if (phase === 'TRANSFORM' || phase === 'UNDERWATER') {
      paths.push(
        'music/verse.wav',
        'sfx/ping.wav',
        'sfx/echo.wav',
        'sfx/bubbles.wav',
        'sfx/fish.wav',
        'sfx/wreck.wav',
        'sfx/axis.wav',
        'sfx/rise.wav',
        'sfx/line.wav'
      );
    } else if (phase === 'SURFACING' || phase === 'COMPOSING') {
      paths.push(
        'sfx/pick.wav',
        'sfx/return.wav',
        'sfx/seal_d.wav',
        'sfx/seal_a.wav',
        'sfx/seal_e.wav',
        'sfx/complete.wav',
        'sfx/archive.wav',
        'sfx/circle.wav'
      );
    }
    for (const p of paths) {
      void this.loadBuffer(p);
    }
  }

  private transitionMusic(id: MusicId, fadeOutSec: number): void {
    if (!this.ctx || !this.musicBus) return;
    if (this.targetMusicId === id && this.activeMusic?.id === id) return;
    if (this.targetMusicId === id && !this.activeMusic) return;

    this.targetMusicId = id;
    const seq = ++this.musicSwitchSeq;

    // Fade out existing track immediately
    if (this.activeMusic) {
      const old = this.activeMusic;
      this.activeMusic = null;
      const now = this.ctx.currentTime;
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + fadeOutSec);
      try {
        old.source.stop(now + fadeOutSec + 0.06);
      } catch {
        // Ignore if already stopped
      }
    }

    const fadeInSec = 1.6;
    void this.loadBuffer(`music/${id}.wav`).then((buffer) => {
      if (!buffer || !this.ctx || !this.musicBus) return;
      if (seq !== this.musicSwitchSeq || this.targetMusicId !== id) return;

      const now = this.ctx.currentTime;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = 0;
      source.loopEnd = buffer.duration;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1.0, now + fadeInSec);

      source.connect(gain);
      gain.connect(this.musicBus);
      source.start(now);

      this.activeMusic = { id, source, gain };
    });
  }

  private getAmbienceTargetGain(id: AmbienceId): number {
    const p = this.currentPhase;
    switch (id) {
      case 'tide':
        if (p === 'TITLE' || p === 'PROLOGUE' || p === 'CHART') return 0.33;
        if (p === 'SAILING' || p === 'CROSSING') return 0.68;
        if (p === 'ISLAND') return 0.25;
        if (p === 'SURFACING' || p === 'COMPOSING') return 0.49;
        return 0;
      case 'gale':
        if (p === 'SAILING') return 0.08 + 0.89 * this.windProximity * this.windProximity;
        if (p === 'CROSSING') return 1.0;
        if (p === 'ISLAND') return 0.19;
        return 0;
      case 'wake':
        if (p === 'SAILING') return 0.58 * this.boatSpeed01;
        if (p === 'PROLOGUE') return this.boatSpeed01 > 0.01 ? 0.34 * this.boatSpeed01 : 0;
        if (p === 'CROSSING') return 0.28;
        if (p === 'COMPOSING') return 0.18;
        return 0;
      case 'canopy':
        return p === 'ISLAND' ? 0.65 : 0;
      case 'pressure':
        return p === 'TRANSFORM' || p === 'UNDERWATER' ? 0.71 : 0;
      case 'screw':
        return p === 'UNDERWATER' && this.subSpeed01 >= 0.02 ? 0.51 * this.subSpeed01 : 0;
    }
  }

  private syncAmbience(timeConstant: number): void {
    const ids: AmbienceId[] = ['tide', 'gale', 'wake', 'canopy', 'pressure', 'screw'];
    for (const id of ids) {
      this.updateAmbienceGain(id, this.getAmbienceTargetGain(id), timeConstant);
    }
  }

  private updateAmbienceGain(id: AmbienceId, targetGain: number, timeConstant: number): void {
    if (!this.ctx || !this.ambienceBus) return;

    let ch = this.ambienceChannels.get(id);
    if (!ch) {
      if (targetGain <= 0.001) return;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.ambienceBus);
      ch = { id, source: null, gain, starting: false };
      this.ambienceChannels.set(id, ch);
    }

    if (!ch.source && !ch.starting && targetGain > 0.001) {
      ch.starting = true;
      const channelRef = ch;
      void this.loadBuffer(`ambience/${id}.wav`).then((buffer) => {
        channelRef.starting = false;
        if (!buffer || !this.ctx || channelRef.source) return;
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.loopStart = 0;
        source.loopEnd = buffer.duration;
        source.connect(channelRef.gain);
        source.start(this.ctx.currentTime);
        channelRef.source = source;

        const latestTarget = this.getAmbienceTargetGain(id);
        channelRef.gain.gain.setTargetAtTime(latestTarget, this.ctx.currentTime, 0.35);
      });
    }

    const now = this.ctx.currentTime;
    ch.gain.gain.setTargetAtTime(targetGain, now, timeConstant);
  }

  public playSfx(id: SfxId, opts?: PlaySfxOptions): void {
    if (!this.initialized || !this.ctx || !this.sfxBus) return;
    if (this.ctx.state === 'suspended' && !document.hidden) {
      this.ctx.resume().catch(() => {});
    }

    const delaySec = Math.max(0, opts?.delaySec ?? 0);
    const gainScale = opts?.gain ?? 1.0;
    const pan = opts?.pan;

    void this.loadBuffer(`sfx/${id}.wav`).then((buffer) => {
      if (!buffer || !this.ctx || !this.sfxBus) return;

      const now = this.ctx.currentTime;
      const startTime = now + delaySec;

      const source = this.ctx.createBufferSource();
      source.buffer = buffer;

      let tailNode: AudioNode = source;
      if (typeof pan === 'number' && typeof this.ctx.createStereoPanner === 'function') {
        const panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startTime);
        tailNode.connect(panner);
        tailNode = panner;
      }

      if (gainScale !== 1.0) {
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(gainScale, startTime);
        tailNode.connect(g);
        tailNode = g;
      }

      tailNode.connect(this.sfxBus);
      source.start(startTime);
    });
  }

  public dispose(): void {
    if (this.activeMusic) {
      try {
        this.activeMusic.source.stop();
      } catch {
        // ignore
      }
      this.activeMusic = null;
    }
    for (const ch of this.ambienceChannels.values()) {
      if (ch.source) {
        try {
          ch.source.stop();
        } catch {
          // ignore
        }
      }
    }
    this.ambienceChannels.clear();
  }
}

export const audioEngine = new AudioEngineImpl();
