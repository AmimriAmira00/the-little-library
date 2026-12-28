import { useMemo } from 'react';
import type { AtmosphereDefinition } from '../../features/atmosphere/types';

export interface WeatherLayerProps {
  atmosphere: AtmosphereDefinition;
  intensity: number;
  reducedMotion: boolean;
}

interface Particle {
  left: number;
  delay: number;
  duration: number;
  size: number;
  drift: number;
  endOpacity: number;
}

/** Integer-only hash is bit-identical in Node and the browser (no float drift). */
function seeded(index: number, salt: number): number {
  let x = Math.imul(index + 1, 374761393) + Math.imul(salt, 668265263);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x = x ^ (x >>> 16);
  return (x >>> 0) / 4294967296;
}

/** Fixed-precision values avoid SSR/client float formatting mismatches. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function buildParticles(count: number, salt: number): Particle[] {
  return Array.from({ length: count }, (_, index) => ({
    left: round(seeded(index, salt + 1) * 100),
    delay: round(-seeded(index, salt + 2) * 12),
    duration: round(3.5 + seeded(index, salt + 3) * 6),
    size: round(0.6 + seeded(index, salt + 4) * 1.1),
    drift: round((seeded(index, salt + 5) - 0.5) * 90),
    endOpacity: round(0.25 + seeded(index, salt + 6) * 0.75),
  }));
}

const EFFECT_SALT: Record<AtmosphereDefinition['weather']['effect'], number> = {
  rain: 1,
  sunbeams: 2,
  stars: 3,
  leaves: 4,
  snow: 5,
  petals: 6,
  fog: 7,
  embers: 8,
  motes: 9,
};

/**
 * A single CSS-driven weather layer. No per-frame JavaScript timers; all
 * movement is composited transforms, removed entirely for reduced motion.
 */
export function WeatherLayer({ atmosphere, intensity, reducedMotion }: WeatherLayerProps) {
  const { effect, particles: baseParticles, color } = atmosphere.weather;
  const count = reducedMotion ? 0 : Math.round(baseParticles * Math.min(1, Math.max(0, intensity)));
  const items = useMemo(() => buildParticles(count, EFFECT_SALT[effect]), [count, effect]);

  if (count === 0 || intensity <= 0) return null;

  return (
    <div
      className={`weather-layer weather-layer--${effect}`}
      data-effect={effect}
      aria-hidden="true"
      style={{ '--p-color': color } as React.CSSProperties}
    >
      {items.map((particle, index) => (
        <span
          key={index}
          className="weather-layer__particle"
          style={{
            left: `${particle.left}%`,
            animationDelay: `${particle.delay}s`,
            animationDuration: `${particle.duration}s`,
            '--p-size': particle.size,
            '--p-drift': `${particle.drift}px`,
            '--p-end-opacity': particle.endOpacity,
            '--p-color': color,
          } as React.CSSProperties}
        />
      ))}
      {effect === 'sunbeams' && <span className="weather-layer__beam weather-layer__beam--one" />}
      {effect === 'sunbeams' && <span className="weather-layer__beam weather-layer__beam--two" />}
    </div>
  );
}
