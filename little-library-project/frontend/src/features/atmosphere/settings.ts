import { clamp, isAtmosphereId } from './presets';
import { DEFAULT_ATMOSPHERE_SETTINGS, type AtmosphereSettings } from './types';

export const ATMOSPHERE_STORAGE_KEY = 'little-library:atmosphere:v1';

/** Validates and clamps persisted or user-supplied atmosphere settings. */
export function normalizeSettings(raw: unknown): AtmosphereSettings {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_ATMOSPHERE_SETTINGS };
  const value = raw as Record<string, unknown>;
  return {
    atmosphere: isAtmosphereId(value.atmosphere)
      ? value.atmosphere
      : DEFAULT_ATMOSPHERE_SETTINGS.atmosphere,
    soundEnabled: typeof value.soundEnabled === 'boolean'
      ? value.soundEnabled
      : DEFAULT_ATMOSPHERE_SETTINGS.soundEnabled,
    intensity:
      typeof value.intensity === 'number' && Number.isFinite(value.intensity)
        ? clamp(value.intensity, 0, 1)
        : DEFAULT_ATMOSPHERE_SETTINGS.intensity,
    volume:
      typeof value.volume === 'number' && Number.isFinite(value.volume)
        ? clamp(value.volume, 0, 1)
        : DEFAULT_ATMOSPHERE_SETTINGS.volume,
  };
}

/** Reads settings from localStorage; safe during server rendering. */
export function loadAtmosphereSettings(): AtmosphereSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_ATMOSPHERE_SETTINGS };
  try {
    const stored = window.localStorage.getItem(ATMOSPHERE_STORAGE_KEY);
    return stored ? normalizeSettings(JSON.parse(stored) as unknown) : { ...DEFAULT_ATMOSPHERE_SETTINGS };
  } catch {
    return { ...DEFAULT_ATMOSPHERE_SETTINGS };
  }
}

export function saveAtmosphereSettings(settings: AtmosphereSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ATMOSPHERE_STORAGE_KEY, JSON.stringify(normalizeSettings(settings)));
  } catch {
    // Private browsing or a full storage quota must never break the library.
  }
}
