/**
 * Version 5 atmosphere contracts.
 *
 * The library architecture (walnut bookcase, brass inlay, shelf rails, status
 * stickers, typography) is permanent and defined in tokens.css / bookshelf.css.
 * An atmosphere only supplies palette, lighting, weather, decor and sound layers.
 */

export const ATMOSPHERE_IDS = [
  'rainy-afternoon',
  'golden-morning',
  'midnight-library',
  'autumn-evening',
  'winter-evening',
  'spring-morning',
  'foggy-library',
  'candlelight',
  'summer-afternoon',
] as const;

export type AtmosphereId = (typeof ATMOSPHERE_IDS)[number];

export type WeatherEffect = 'rain' | 'sunbeams' | 'stars' | 'leaves' | 'snow' | 'petals' | 'fog' | 'embers' | 'motes';

export type SoundId = 'rain' | 'fireplace' | 'wind' | 'pageTurn' | 'footsteps' | 'bookPlace';

export type WindowScenery = 'rain' | 'morning' | 'moonlit' | 'autumn' | 'winter' | 'spring' | 'fog' | 'candle' | 'summer';

export interface AtmospherePalette {
  /** Used for the hall gradient and header wash; wood grain remains visible beneath. */
  hallTop: string;
  hallBottom: string;
  hallGlow: string;
  windowSky: string;
  windowHorizon: string;
  sconceColor: string;
  accent: string;
  beamTint: string;
}

export interface AtmosphereLighting {
  sconceOpacity: number;
  windowGlowOpacity: number;
  vignetteOpacity: number;
  /** Candlelight and fireplace glow softly pulse when motion is allowed. */
  flicker: boolean;
}

export interface AtmosphereWeather {
  effect: WeatherEffect;
  /** Base particle count before intensity scaling. */
  particles: number;
  opacity: number;
  color: string;
}

export interface AtmosphereDecor {
  windowScenery: WindowScenery;
  candle: boolean;
  plants: boolean;
  lantern: boolean;
}

export interface AtmosphereSound {
  /** Looping ambient beds (synthesized locally, never autoplayed). */
  ambient: SoundId[];
  /** Short interaction sounds. */
  accents: SoundId[];
}

export interface AtmosphereDefinition {
  id: AtmosphereId;
  name: string;
  description: string;
  timeOfDay: string;
  palette: AtmospherePalette;
  lighting: AtmosphereLighting;
  weather: AtmosphereWeather;
  decor: AtmosphereDecor;
  sound: AtmosphereSound;
}

export interface AtmosphereSettings {
  atmosphere: AtmosphereId;
  soundEnabled: boolean;
  /** Effect intensity 0..1. */
  intensity: number;
  /** Ambient volume 0..1. */
  volume: number;
}

export const DEFAULT_ATMOSPHERE_SETTINGS: AtmosphereSettings = {
  atmosphere: 'rainy-afternoon',
  soundEnabled: false,
  intensity: 0.7,
  volume: 0.5,
};

export const INTENSITY_MIN = 0;
export const INTENSITY_MAX = 1;
export const VOLUME_MIN = 0;
export const VOLUME_MAX = 1;
