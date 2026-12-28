import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { atmosphereCssVariables, ATMOSPHERES, clamp } from './presets';
import { loadAtmosphereSettings, saveAtmosphereSettings } from './settings';
import { AtmosphereSoundEngine } from './soundEngine';
import { DEFAULT_ATMOSPHERE_SETTINGS, type AtmosphereId, type AtmosphereSettings } from './types';

export interface UseAtmosphereResult {
  settings: AtmosphereSettings;
  atmosphereId: AtmosphereId;
  atmosphere: (typeof ATMOSPHERES)[AtmosphereId];
  cssVariables: CSSProperties;
  prefersReducedMotion: boolean;
  setAtmosphere: (id: AtmosphereId) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setIntensity: (intensity: number) => void;
  setVolume: (volume: number) => void;
  playAccent: (sound: 'pageTurn' | 'footsteps' | 'bookPlace') => void;
}

/**
 * Owns atmosphere settings, persistence and optional procedural ambience.
 * Audio is created only after a user gesture and never autoplays loudly.
 */
export function useAtmosphere(): UseAtmosphereResult {
  const [settings, setSettings] = useState<AtmosphereSettings>({ ...DEFAULT_ATMOSPHERE_SETTINGS });
  const [hydrated, setHydrated] = useState(false);
  const engineRef = useRef<AtmosphereSoundEngine | null>(null);
  const prefersReducedMotion = useReducedMotion() === true;

  // Load persisted settings after mount so server and first client render agree.
  useEffect(() => {
    setSettings(loadAtmosphereSettings());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveAtmosphereSettings(settings);
  }, [hydrated, settings]);

  const getEngine = useCallback(() => {
    if (typeof window === 'undefined') return null;
    if (!engineRef.current) engineRef.current = new AtmosphereSoundEngine();
    return engineRef.current;
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (engine) {
      engine.setEnabled(settings.soundEnabled);
      engine.setVolume(settings.volume);
      engine.setAtmosphere(ATMOSPHERES[settings.atmosphere]);
    }
  }, [settings]);

  // The first interaction unlocks audio when the reader has opted in.
  useEffect(() => {
    if (!hydrated || !settings.soundEnabled) return undefined;
    const unlock = () => {
      const engine = getEngine();
      engine?.setEnabled(true);
      engine?.setVolume(settings.volume);
      engine?.setAtmosphere(ATMOSPHERES[settings.atmosphere]);
      engine?.start();
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [hydrated, settings.soundEnabled, settings.volume, settings.atmosphere, getEngine]);

  useEffect(() => () => engineRef.current?.dispose(), []);

  const setAtmosphere = useCallback((id: AtmosphereId) => {
    setSettings((current) => ({ ...current, atmosphere: id }));
  }, []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    const engine = getEngine();
    engine?.setEnabled(enabled);
    setSettings((current) => ({ ...current, soundEnabled: enabled }));
  }, [getEngine]);

  const setIntensity = useCallback((intensity: number) => {
    setSettings((current) => ({ ...current, intensity: clamp(intensity, 0, 1) }));
  }, []);

  const setVolume = useCallback((volume: number) => {
    const level = clamp(volume, 0, 1);
    getEngine()?.setVolume(level);
    setSettings((current) => ({ ...current, volume: level }));
  }, [getEngine]);

  const playAccent = useCallback(
    (sound: 'pageTurn' | 'footsteps' | 'bookPlace') => {
      getEngine()?.playAccent(sound);
    },
    [getEngine],
  );

  const atmosphere = ATMOSPHERES[settings.atmosphere];
  const effectiveIntensity = prefersReducedMotion ? Math.min(settings.intensity, 0.25) : settings.intensity;
  const cssVariables = useMemo(
    () => atmosphereCssVariables(atmosphere, effectiveIntensity) as CSSProperties,
    [atmosphere, effectiveIntensity],
  );

  return {
    settings,
    atmosphereId: settings.atmosphere,
    atmosphere,
    cssVariables,
    prefersReducedMotion,
    setAtmosphere,
    setSoundEnabled,
    setIntensity,
    setVolume,
    playAccent,
  };
}
