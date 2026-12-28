import type { AtmosphereDefinition, SoundId } from './types';

/**
 * Original, procedurally synthesized ambience — no downloaded audio files and
 * no third-party samples. Looping buffers avoid per-frame JavaScript timers,
 * and the master gain is deliberately capped so playback is never loud.
 */
const MASTER_CEILING = 0.22;
const BUFFER_SECONDS = 5;

type AudioContextCtor = typeof AudioContext;

interface AmbientVoice {
  source: AudioBufferSourceNode;
  filter?: BiquadFilterNode;
  gain: GainNode;
  lfo?: OscillatorNode;
}

function makeNoiseBuffer(context: AudioContext, seconds: number, kind: 'rain' | 'wind' | 'fireplace'): AudioBuffer {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.floor(rate * seconds), rate);
  const data = buffer.getChannelData(0);
  let last = 0;
  let crackle = 0;

  for (let i = 0; i < data.length; i += 1) {
    const white = Math.random() * 2 - 1;
    if (kind === 'rain') {
      last = last * 0.45 + white * 0.55;
      data[i] = last * 0.65 + white * 0.25;
    } else if (kind === 'wind') {
      last = last * 0.96 + white * 0.04;
      const swell = 0.55 + 0.45 * Math.sin((i / rate) * 0.9);
      data[i] = last * 2.2 * swell;
    } else {
      // Low hearth rumble with sparse, soft crackle bursts.
      last = last * 0.94 + white * 0.06;
      if (Math.random() < 0.00035) crackle = 0.6 + Math.random() * 0.4;
      crackle *= 0.997;
      data[i] = last * 1.4 + (Math.random() * 2 - 1) * crackle * 0.45;
    }
  }
  return buffer;
}

function makeAccentBuffer(context: AudioContext, kind: 'pageTurn' | 'footsteps' | 'bookPlace'): AudioBuffer {
  const rate = context.sampleRate;
  const seconds = kind === 'footsteps' ? 0.36 : 0.28;
  const buffer = context.createBuffer(1, Math.floor(rate * seconds), rate);
  const data = buffer.getChannelData(0);
  let last = 0;

  for (let i = 0; i < data.length; i += 1) {
    const t = i / rate;
    const progress = t / seconds;
    const white = Math.random() * 2 - 1;
    if (kind === 'pageTurn') {
      const envelope = Math.sin(Math.PI * progress) ** 1.4;
      last = last * 0.72 + white * 0.28;
      data[i] = last * envelope * 0.7;
    } else if (kind === 'footsteps') {
      const stepA = Math.exp(-(((t - 0.07) / 0.035) ** 2));
      const stepB = Math.exp(-(((t - 0.23) / 0.035) ** 2));
      last = last * 0.88 + white * 0.12;
      data[i] = last * (stepA + stepB * 0.8) * 0.65;
    } else {
      const thump = Math.exp(-(((t - 0.06) / 0.045) ** 2));
      const rustle = Math.exp(-(((t - 0.16) / 0.06) ** 2));
      last = last * 0.8 + white * 0.2;
      data[i] = (last * rustle * 0.4 + Math.sin(2 * Math.PI * 92 * t) * thump * 0.45);
    }
  }
  return buffer;
}

export class AtmosphereSoundEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices: AmbientVoice[] = [];
  private buffers = new Map<string, AudioBuffer>();
  private enabled = false;
  private volume = 0.5;
  private ambient: SoundId[] = [];
  private activeAmbientKey = '';
  private disposed = false;

  private contextClass(): AudioContextCtor | null {
    if (typeof window === 'undefined') return null;
    return (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext) ?? null;
  }

  /** Must be called from a user gesture; never starts audio on page load. */
  start(): void {
    if (this.disposed || !this.enabled) return;
    const Ctor = this.contextClass();
    if (!Ctor) return;
    if (!this.context) {
      try {
        this.context = new Ctor();
        this.master = this.context.createGain();
        this.master.gain.value = this.effectiveVolume();
        this.master.connect(this.context.destination);
      } catch {
        return;
      }
    }
    if (this.context.state === 'suspended') void this.context.resume().catch(() => undefined);
    this.rebuildAmbient();
  }

  private effectiveVolume(): number {
    return this.enabled ? Math.min(1, Math.max(0, this.volume)) * MASTER_CEILING : 0;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.stopVoices();
      if (this.context?.state === 'running') void this.context.suspend().catch(() => undefined);
      return;
    }
    this.start();
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(this.effectiveVolume(), this.context.currentTime, 0.08);
    }
  }

  setAmbient(sounds: readonly SoundId[]): void {
    this.ambient = [...sounds];
    if (this.enabled && this.context?.state === 'running') this.rebuildAmbient();
  }

  setAtmosphere(atmosphere: AtmosphereDefinition): void {
    this.setAmbient(atmosphere.sound.ambient);
  }

  private getBuffer(kind: string, create: () => AudioBuffer): AudioBuffer | null {
    if (!this.context) return null;
    let buffer = this.buffers.get(kind);
    if (!buffer) {
      buffer = create();
      this.buffers.set(kind, buffer);
    }
    return buffer;
  }

  private stopVoices(): void {
    for (const voice of this.voices) {
      try {
        voice.source.stop();
        voice.lfo?.stop();
        voice.source.disconnect();
        voice.filter?.disconnect();
        voice.gain.disconnect();
        voice.lfo?.disconnect();
      } catch {
        // A source that already ended needs no cleanup.
      }
    }
    this.voices = [];
    this.activeAmbientKey = '';
  }

  private rebuildAmbient(): void {
    if (!this.context || !this.master) return;
    const key = this.ambient.join(',');
    if (this.voices.length > 0 && this.activeAmbientKey === key) return;
    this.stopVoices();
    this.activeAmbientKey = key;

    for (const sound of this.ambient) {
      if (sound !== 'rain' && sound !== 'fireplace' && sound !== 'wind') continue;
      const buffer = this.getBuffer(sound, () => makeNoiseBuffer(this.context!, BUFFER_SECONDS, sound));
      if (!buffer) continue;

      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = this.context.createBiquadFilter();
      const gain = this.context.createGain();
      let lfo: OscillatorNode | undefined;

      if (sound === 'rain') {
        filter.type = 'bandpass';
        filter.frequency.value = 1100;
        filter.Q.value = 0.55;
        gain.gain.value = 0.55;
      } else if (sound === 'fireplace') {
        filter.type = 'lowpass';
        filter.frequency.value = 620;
        gain.gain.value = 0.8;
      } else {
        filter.type = 'lowpass';
        filter.frequency.value = 380;
        gain.gain.value = 0.45;
        lfo = this.context.createOscillator();
        const lfoGain = this.context.createGain();
        lfo.frequency.value = 0.12;
        lfoGain.gain.value = 160;
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start();
      }

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      source.start();
      this.voices.push({ source, filter, gain, lfo });
    }
  }

  /** Plays a short, gentle interaction sound only when sound is enabled and started. */
  playAccent(kind: Exclude<SoundId, 'rain' | 'fireplace' | 'wind'>): void {
    if (!this.enabled || this.disposed || !this.context || !this.master || this.context.state !== 'running') return;
    const buffer = this.getBuffer(kind, () => makeAccentBuffer(this.context!, kind));
    if (!buffer) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const gain = this.context.createGain();
    gain.gain.value = 0.7;
    source.connect(gain);
    gain.connect(this.master);
    source.start();
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
  }

  dispose(): void {
    this.disposed = true;
    this.stopVoices();
    this.buffers.clear();
    if (this.context) {
      void this.context.close().catch(() => undefined);
      this.context = null;
      this.master = null;
    }
  }
}
