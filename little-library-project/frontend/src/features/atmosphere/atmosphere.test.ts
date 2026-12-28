// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { atmosphereCssVariables, ATMOSPHERE_LIST, ATMOSPHERES } from './presets';
import { ATMOSPHERE_STORAGE_KEY, normalizeSettings } from './settings';
import { AtmosphereSoundEngine } from './soundEngine';
import { ATMOSPHERE_IDS, DEFAULT_ATMOSPHERE_SETTINGS, type AtmosphereId } from './types';

describe('atmosphere presets', () => {
  it('defines all nine requested atmospheres with distinct effects and scenery', () => {
    expect(ATMOSPHERE_IDS).toHaveLength(9);
    expect(ATMOSPHERE_LIST).toHaveLength(9);
    const effects = new Set(ATMOSPHERE_LIST.map((item) => item.weather.effect));
    const scenery = new Set(ATMOSPHERE_LIST.map((item) => item.decor.windowScenery));
    expect(effects.size).toBe(9);
    expect(scenery.size).toBe(9);
    for (const id of ATMOSPHERE_IDS) expect(ATMOSPHERES[id].id).toBe(id);
  });

  it('matches the specified traits of each preset', () => {
    expect(ATMOSPHERES['rainy-afternoon'].weather.effect).toBe('rain');
    expect(ATMOSPHERES['rainy-afternoon'].sound.ambient).toContain('rain');
    expect(ATMOSPHERES['golden-morning'].weather.effect).toBe('motes');
    expect(ATMOSPHERES['midnight-library'].weather.effect).toBe('stars');
    expect(ATMOSPHERES['autumn-evening'].weather.effect).toBe('leaves');
    expect(ATMOSPHERES['autumn-evening'].sound.ambient).toContain('fireplace');
    expect(ATMOSPHERES['winter-evening'].weather.effect).toBe('snow');
    expect(ATMOSPHERES['spring-morning'].weather.effect).toBe('petals');
    expect(ATMOSPHERES['foggy-library'].weather.effect).toBe('fog');
    expect(ATMOSPHERES.candlelight.weather.effect).toBe('embers');
    expect(ATMOSPHERES.candlelight.lighting.flicker).toBe(true);
    expect(ATMOSPHERES['summer-afternoon'].weather.effect).toBe('sunbeams');
  });

  it('separates palette, lighting, weather, decor and sound from library architecture', () => {
    for (const preset of ATMOSPHERE_LIST) {
      expect(Object.keys(preset.palette).sort()).toEqual([
        'accent',
        'beamTint',
        'hallBottom',
        'hallGlow',
        'hallTop',
        'sconceColor',
        'windowHorizon',
        'windowSky',
      ]);
      expect(Object.keys(preset.lighting).sort()).toEqual([
        'flicker',
        'sconceOpacity',
        'vignetteOpacity',
        'windowGlowOpacity',
      ]);
      expect(Object.keys(preset.decor).sort()).toEqual(['candle', 'lantern', 'plants', 'windowScenery']);
      expect(preset.sound.accents).toEqual(['pageTurn', 'footsteps', 'bookPlace']);
    }
  });

  it('scopes CSS variables to atmosphere layers and respects intensity', () => {
    const preset = ATMOSPHERES['rainy-afternoon'];
    const full = atmosphereCssVariables(preset, 1);
    const off = atmosphereCssVariables(preset, 0);
    expect(full['--atm-hall-top']).toBe(preset.palette.hallTop);
    expect(full['--atm-window-sky']).toBe(preset.palette.windowSky);
    expect(Number(full['--atm-weather-opacity'])).toBeGreaterThan(Number(off['--atm-weather-opacity']));
    expect(Number(off['--atm-weather-opacity'])).toBe(0);
    expect(off['--atm-flicker']).toBe('0');
    expect(atmosphereCssVariables(ATMOSPHERES.candlelight, 0.8)['--atm-flicker']).toBe('1');
  });
});

describe('atmosphere settings', () => {
  it('normalizes unknown ids and clamps out-of-range values', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_ATMOSPHERE_SETTINGS);
    expect(
      normalizeSettings({ atmosphere: 'thunderdome', soundEnabled: 'yes', intensity: 5, volume: -2 }),
    ).toEqual({ atmosphere: 'rainy-afternoon', soundEnabled: false, intensity: 1, volume: 0 });
    expect(ATMOSPHERE_STORAGE_KEY).toContain('atmosphere');
    for (const id of ATMOSPHERE_IDS) {
      expect(normalizeSettings({ atmosphere: id, soundEnabled: true, intensity: 0.4, volume: 0.3 })).toEqual({
        atmosphere: id,
        soundEnabled: true,
        intensity: 0.4,
        volume: 0.3,
      });
    }
  });
});

/** Minimal Web Audio double for verifying gating and gain, not sound quality. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: AudioContextState = 'running';
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  createdSources = 0;
  closed = false;
  masterGain = 0;
  buffers = new Map<string, AudioBuffer>();

  createGain() {
    const ctx = this;
    let gainValue = 0;
    return {
      gain: {
        set value(next: number) {
          gainValue = next;
        },
        get value() {
          return gainValue;
        },
        setTargetAtTime: vi.fn(),
      },
      connect: vi.fn((target: unknown) => {
        if (target === ctx.destination) ctx.masterGain = gainValue;
      }),
      disconnect: vi.fn(),
    } as unknown as GainNode;
  }

  createBuffer(channels: number, length: number, rate: number) {
    return {
      numberOfChannels: channels,
      length,
      sampleRate: rate,
      getChannelData: () => new Float32Array(length),
    } as unknown as AudioBuffer;
  }

  createBufferSource() {
    this.createdSources += 1;
    return {
      buffer: null,
      loop: false,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    } as unknown as AudioBufferSourceNode;
  }

  createBiquadFilter() {
    return {
      type: 'lowpass',
      frequency: { value: 0 },
      Q: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as BiquadFilterNode;
  }

  createOscillator() {
    return {
      frequency: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    } as unknown as OscillatorNode;
  }

  resume() {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }

  close() {
    this.closed = true;
    return Promise.resolve();
  }

  constructor() {
    FakeAudioContext.instances.push(this);
  }
}

describe('optional procedural sound engine', () => {
  it('never creates audio until enabled and started by a user gesture', () => {
    FakeAudioContext.instances = [];
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const engine = new AtmosphereSoundEngine();
    engine.setAtmosphere(ATMOSPHERES['rainy-afternoon']);
    engine.setVolume(0.8);
    engine.start();
    engine.playAccent('pageTurn');
    expect(FakeAudioContext.instances).toHaveLength(0);

    engine.setEnabled(true);
    engine.start();
    expect(FakeAudioContext.instances).toHaveLength(1);
    const context = FakeAudioContext.instances[0];
    expect(context.createdSources).toBe(1);
    expect(context.masterGain).toBeLessThanOrEqual(0.22);
    expect(context.masterGain).toBeGreaterThan(0);

    engine.playAccent('pageTurn');
    expect(context.createdSources).toBe(2);

    engine.setEnabled(false);
    expect(context.createdSources).toBe(2);
    engine.playAccent('pageTurn');
    expect(context.createdSources).toBe(2);
    engine.dispose();
    expect(context.closed).toBe(true);
    vi.unstubAllGlobals();
  });
});
