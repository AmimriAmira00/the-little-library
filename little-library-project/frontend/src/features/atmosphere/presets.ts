import { ATMOSPHERE_IDS, type AtmosphereDefinition, type AtmosphereId } from './types';

/**
 * Nine hand-tuned atmospheres. Structure is shared; each entry changes only
 * palette, lighting, weather, decorative accents and optional sound beds.
 */
export const ATMOSPHERES: Record<AtmosphereId, AtmosphereDefinition> = {
  'rainy-afternoon': {
    id: 'rainy-afternoon',
    name: 'Rainy Afternoon',
    description: 'Cool slate daylight, rain on the window and the soft hush of a storm outside.',
    timeOfDay: 'Afternoon',
    palette: {
      hallTop: '#26333d',
      hallBottom: '#11181e',
      hallGlow: 'rgba(154, 186, 206, 0.22)',
      windowSky: '#5b7182',
      windowHorizon: '#354856',
      sconceColor: 'rgba(255, 206, 140, 0.24)',
      accent: '#a9c8d8',
      beamTint: 'rgba(24, 40, 52, 0.36)',
    },
    lighting: { sconceOpacity: 0.85, windowGlowOpacity: 0.6, vignetteOpacity: 0.68, flicker: false },
    weather: { effect: 'rain', particles: 16, opacity: 0.55, color: 'rgba(198, 224, 240, 0.75)' },
    decor: { windowScenery: 'rain', candle: false, plants: true, lantern: false },
    sound: { ambient: ['rain'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
  'golden-morning': {
    id: 'golden-morning',
    name: 'Golden Morning',
    description: 'Honeyed sunlight across the shelves with drifting dust motes.',
    timeOfDay: 'Morning',
    palette: {
      hallTop: '#4a341d',
      hallBottom: '#1c1209',
      hallGlow: 'rgba(255, 209, 127, 0.34)',
      windowSky: '#f5d79c',
      windowHorizon: '#c79455',
      sconceColor: 'rgba(255, 226, 158, 0.28)',
      accent: '#f2d390',
      beamTint: 'rgba(86, 55, 24, 0.22)',
    },
    lighting: { sconceOpacity: 0.45, windowGlowOpacity: 1, vignetteOpacity: 0.42, flicker: false },
    weather: { effect: 'motes', particles: 12, opacity: 0.65, color: 'rgba(255, 236, 185, 0.9)' },
    decor: { windowScenery: 'morning', candle: false, plants: true, lantern: false },
    sound: { ambient: ['wind'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
  'midnight-library': {
    id: 'midnight-library',
    name: 'Midnight Library',
    description: 'Moonlight through the tall window, low brass lamps and a quiet hush.',
    timeOfDay: 'Night',
    palette: {
      hallTop: '#172038',
      hallBottom: '#080b15',
      hallGlow: 'rgba(116, 146, 214, 0.2)',
      windowSky: '#1b2a4a',
      windowHorizon: '#2c3f63',
      sconceColor: 'rgba(255, 192, 110, 0.26)',
      accent: '#b6c6e8',
      beamTint: 'rgba(10, 16, 34, 0.48)',
    },
    lighting: { sconceOpacity: 1, windowGlowOpacity: 0.45, vignetteOpacity: 0.86, flicker: false },
    weather: { effect: 'stars', particles: 12, opacity: 0.7, color: 'rgba(216, 230, 255, 0.95)' },
    decor: { windowScenery: 'moonlit', candle: true, plants: false, lantern: true },
    sound: { ambient: ['wind'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
  'autumn-evening': {
    id: 'autumn-evening',
    name: 'Autumn Evening',
    description: 'Amber leaves beyond the glass and a fire glowing in the hearth.',
    timeOfDay: 'Evening',
    palette: {
      hallTop: '#4a2916',
      hallBottom: '#1b0e07',
      hallGlow: 'rgba(244, 150, 74, 0.28)',
      windowSky: '#b4693b',
      windowHorizon: '#6d3821',
      sconceColor: 'rgba(255, 194, 112, 0.34)',
      accent: '#e2a061',
      beamTint: 'rgba(66, 32, 14, 0.3)',
    },
    lighting: { sconceOpacity: 1, windowGlowOpacity: 0.72, vignetteOpacity: 0.66, flicker: true },
    weather: { effect: 'leaves', particles: 10, opacity: 0.7, color: 'rgba(214, 128, 62, 0.85)' },
    decor: { windowScenery: 'autumn', candle: true, plants: true, lantern: false },
    sound: { ambient: ['fireplace'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
  'winter-evening': {
    id: 'winter-evening',
    name: 'Winter Evening',
    description: 'Snow falling past the window while the reading desk glows warm.',
    timeOfDay: 'Evening',
    palette: {
      hallTop: '#2b3948',
      hallBottom: '#101923',
      hallGlow: 'rgba(186, 214, 236, 0.22)',
      windowSky: '#8ca8bf',
      windowHorizon: '#c6d8e6',
      sconceColor: 'rgba(255, 194, 120, 0.34)',
      accent: '#cfe2f0',
      beamTint: 'rgba(24, 39, 54, 0.38)',
    },
    lighting: { sconceOpacity: 1, windowGlowOpacity: 0.72, vignetteOpacity: 0.74, flicker: true },
    weather: { effect: 'snow', particles: 16, opacity: 0.8, color: 'rgba(240, 248, 255, 0.95)' },
    decor: { windowScenery: 'winter', candle: true, plants: false, lantern: false },
    sound: { ambient: ['fireplace', 'wind'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
  'spring-morning': {
    id: 'spring-morning',
    name: 'Spring Morning',
    description: 'Fresh sage light, blooming branches and petals on the breeze.',
    timeOfDay: 'Morning',
    palette: {
      hallTop: '#3c4b38',
      hallBottom: '#161e14',
      hallGlow: 'rgba(214, 236, 180, 0.26)',
      windowSky: '#d6e9d3',
      windowHorizon: '#8fb58c',
      sconceColor: 'rgba(255, 228, 174, 0.22)',
      accent: '#c7dfae',
      beamTint: 'rgba(40, 62, 38, 0.22)',
    },
    lighting: { sconceOpacity: 0.4, windowGlowOpacity: 1, vignetteOpacity: 0.4, flicker: false },
    weather: { effect: 'petals', particles: 10, opacity: 0.72, color: 'rgba(247, 198, 210, 0.9)' },
    decor: { windowScenery: 'spring', candle: false, plants: true, lantern: false },
    sound: { ambient: ['wind'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
  'foggy-library': {
    id: 'foggy-library',
    name: 'Foggy Library',
    description: 'Grey-green mist against the panes; the room feels hushed and still.',
    timeOfDay: 'Morning',
    palette: {
      hallTop: '#3b4642',
      hallBottom: '#141b18',
      hallGlow: 'rgba(188, 204, 194, 0.18)',
      windowSky: '#9faea7',
      windowHorizon: '#6e7d75',
      sconceColor: 'rgba(248, 214, 156, 0.24)',
      accent: '#b7c8bd',
      beamTint: 'rgba(34, 46, 41, 0.34)',
    },
    lighting: { sconceOpacity: 0.75, windowGlowOpacity: 0.55, vignetteOpacity: 0.65, flicker: false },
    weather: { effect: 'fog', particles: 6, opacity: 0.5, color: 'rgba(214, 224, 216, 0.42)' },
    decor: { windowScenery: 'fog', candle: false, plants: true, lantern: false },
    sound: { ambient: ['wind'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
  candlelight: {
    id: 'candlelight',
    name: 'Candlelight',
    description: 'Deep sepia shadows, a living flame and embers drifting upward.',
    timeOfDay: 'Night',
    palette: {
      hallTop: '#3c2512',
      hallBottom: '#120a04',
      hallGlow: 'rgba(255, 170, 82, 0.32)',
      windowSky: '#1e150e',
      windowHorizon: '#302014',
      sconceColor: 'rgba(255, 178, 88, 0.42)',
      accent: '#f0bc72',
      beamTint: 'rgba(48, 26, 10, 0.46)',
    },
    lighting: { sconceOpacity: 1, windowGlowOpacity: 0.28, vignetteOpacity: 0.88, flicker: true },
    weather: { effect: 'embers', particles: 10, opacity: 0.72, color: 'rgba(255, 190, 104, 0.9)' },
    decor: { windowScenery: 'candle', candle: true, plants: false, lantern: true },
    sound: { ambient: ['fireplace'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
  'summer-afternoon': {
    id: 'summer-afternoon',
    name: 'Summer Afternoon',
    description: 'Bright blue sky, warm sunbeams and slow motes in the golden air.',
    timeOfDay: 'Afternoon',
    palette: {
      hallTop: '#5a4726',
      hallBottom: '#21180b',
      hallGlow: 'rgba(255, 226, 150, 0.36)',
      windowSky: '#8fc3dc',
      windowHorizon: '#e7d5a1',
      sconceColor: 'rgba(255, 232, 168, 0.2)',
      accent: '#f5d98d',
      beamTint: 'rgba(96, 70, 28, 0.16)',
    },
    lighting: { sconceOpacity: 0.3, windowGlowOpacity: 1, vignetteOpacity: 0.36, flicker: false },
    weather: { effect: 'sunbeams', particles: 8, opacity: 0.6, color: 'rgba(255, 244, 198, 0.85)' },
    decor: { windowScenery: 'summer', candle: false, plants: true, lantern: false },
    sound: { ambient: ['wind'], accents: ['pageTurn', 'footsteps', 'bookPlace'] },
  },
};

export const ATMOSPHERE_LIST: readonly AtmosphereDefinition[] = ATMOSPHERE_IDS.map((id) => ATMOSPHERES[id]);

export function isAtmosphereId(value: unknown): value is AtmosphereId {
  return typeof value === 'string' && (ATMOSPHERE_IDS as readonly string[]).includes(value);
}

/** Clamps numeric atmosphere controls into their supported range. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Maps one atmosphere + intensity to scoped CSS custom properties. */
export function atmosphereCssVariables(atmosphere: AtmosphereDefinition, intensity: number): Record<string, string> {
  const level = clamp(intensity, 0, 1);
  return {
    '--atm-hall-top': atmosphere.palette.hallTop,
    '--atm-hall-bottom': atmosphere.palette.hallBottom,
    '--atm-hall-glow': atmosphere.palette.hallGlow,
    '--atm-window-sky': atmosphere.palette.windowSky,
    '--atm-window-horizon': atmosphere.palette.windowHorizon,
    '--atm-sconce-color': atmosphere.palette.sconceColor,
    '--atm-accent': atmosphere.palette.accent,
    '--atm-beam-tint': atmosphere.palette.beamTint,
    '--atm-sconce-opacity': String(atmosphere.lighting.sconceOpacity * (0.45 + level * 0.55)),
    '--atm-window-opacity': String(atmosphere.lighting.windowGlowOpacity * (0.4 + level * 0.6)),
    '--atm-vignette-opacity': String(atmosphere.lighting.vignetteOpacity),
    '--atm-weather-opacity': String(atmosphere.weather.opacity * level),
    '--atm-flicker': atmosphere.lighting.flicker && level > 0 ? '1' : '0',
    '--atm-flicker-animation': atmosphere.lighting.flicker && level > 0 ? 'atm-flicker' : 'none',
  };
}
