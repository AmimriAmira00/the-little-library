import type { CSSProperties, ReactNode } from 'react';
import type { AtmosphereDefinition } from '../../features/atmosphere/types';
import { WeatherLayer } from '../atmosphere/WeatherLayer';
import { LibraryDetails } from './LibraryDetails';

export interface LibraryLayoutProps {
  header: ReactNode;
  children: ReactNode;
  atmosphere: AtmosphereDefinition;
  cssVariables: CSSProperties;
  intensity: number;
  reducedMotion: boolean;
}

/**
 * The room: atmosphere backdrop and weather behind it, permanent walnut
 * bookcase in front, plus non-interactive furniture around the margins.
 */
export function LibraryLayout({
  header,
  children,
  atmosphere,
  cssVariables,
  intensity,
  reducedMotion,
}: LibraryLayoutProps) {
  return (
    <div className="library" id="top" data-atmosphere={atmosphere.id} style={cssVariables}>
      <div className="library__backdrop" aria-hidden="true" />
      <WeatherLayer atmosphere={atmosphere} intensity={intensity} reducedMotion={reducedMotion} />
      {header}
      <main className="library__main">
        <div className="library__hall" aria-hidden="true">
          <span className="library__sconce library__sconce--left" />
          <span className="library__sconce library__sconce--right" />
        </div>
        <LibraryDetails atmosphere={atmosphere} />
        {children}
        <div className="library__floor" aria-hidden="true" />
      </main>
      <footer className="library__footer">
        <p>The Little Library · First edition</p>
      </footer>
    </div>
  );
}
