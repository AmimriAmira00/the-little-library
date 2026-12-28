import { useEffect, useState } from 'react';
import type { AtmosphereDefinition } from '../../features/atmosphere/types';

export interface LibraryDetailsProps {
  atmosphere: AtmosphereDefinition;
}

/** Returns the hour and minute hand angles, updated only once a minute. */
function clockAngles(date: Date): { hour: number; minute: number } {
  const minutes = date.getMinutes();
  const hours = date.getHours() % 12;
  return { hour: hours * 30 + minutes * 0.5, minute: minutes * 6 };
}

function VintageClock() {
  // Start from a neutral dial so server and client markup agree; set local time on mount.
  const [angles, setAngles] = useState({ hour: 0, minute: 0 });
  useEffect(() => {
    setAngles(clockAngles(new Date()));
    const timer = window.setInterval(() => setAngles(clockAngles(new Date())), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="room-details__clock" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="room-details__clock-face">
        <circle cx="50" cy="50" r="47" className="clock__case" />
        <circle cx="50" cy="50" r="41" className="clock__dial" />
        {Array.from({ length: 12 }, (_, index) => {
          const angle = (index * Math.PI) / 6;
          // Fixed precision keeps Node and browser SVG attribute strings identical.
          const round = (value: number) => Math.round(value * 100) / 100;
          const x1 = round(50 + Math.sin(angle) * 33);
          const y1 = round(50 - Math.cos(angle) * 33);
          const x2 = round(50 + Math.sin(angle) * 38);
          const y2 = round(50 - Math.cos(angle) * 38);
          return <line key={index} x1={x1} y1={y1} x2={x2} y2={y2} className="clock__mark" />;
        })}
        <line
          x1="50"
          y1="50"
          x2="50"
          y2="26"
          className="clock__hand clock__hand--hour"
          transform={`rotate(${angles.hour} 50 50)`}
        />
        <line
          x1="50"
          y1="50"
          x2="50"
          y2="18"
          className="clock__hand clock__hand--minute"
          transform={`rotate(${angles.minute} 50 50)`}
        />
        <circle cx="50" cy="50" r="3" className="clock__pin" />
      </svg>
    </div>
  );
}

/** Tall arched window whose scenery follows the atmosphere palette. */
function WindowScenery({ scenery }: { scenery: AtmosphereDefinition['decor']['windowScenery'] }) {
  const isNight = scenery === 'moonlit' || scenery === 'candle';
  const hasSun = scenery === 'morning' || scenery === 'summer' || scenery === 'spring';
  const hasMoon = scenery === 'moonlit';

  return (
    <div className={`room-details__window room-details__window--${scenery}`} aria-hidden="true">
      <div className="window__pane">
        <div className="window__sky">
          {hasMoon && <span className="window__moon" />}
          {hasSun && <span className="window__sun" />}
          <svg className="window__landscape" viewBox="0 0 160 110" preserveAspectRatio="none">
            <path className="window__hill window__hill--back" d="M0 78 Q34 52 76 72 T160 64 V110 H0Z" />
            <path className="window__hill window__hill--front" d="M0 92 Q45 74 92 88 T160 82 V110 H0Z" />
            <path className="window__tree" d="M22 92 V70 M22 74 L14 66 M22 78 L30 68 M132 90 V64 M132 70 L124 62 M132 74 L140 64" />
          </svg>
          {scenery === 'rain' && <span className="window__glass-rain" />}
          {scenery === 'fog' && <span className="window__glass-fog" />}
        </div>
        <span className="window__mullion window__mullion--vertical" />
        <span className="window__mullion window__mullion--horizontal" />
      </div>
      <span className="window__sill" />
    </div>
  );
}

function ReadingDesk({ candle, lantern }: { candle: boolean; lantern: boolean }) {
  return (
    <div className="room-details__desk" aria-hidden="true">
      {candle && (
        <div className="desk__candle">
          <span className="desk__candle-wax" />
          <span className="desk__candle-flame" />
        </div>
      )}
      {lantern && (
        <div className="desk__lantern">
          <span className="desk__lantern-glass" />
        </div>
      )}
      <div className="desk__lamp">
        <span className="desk__lamp-shade" />
        <span className="desk__lamp-stem" />
        <span className="desk__lamp-pool" />
      </div>
      <div className="desk__books">
        <span className="desk__book desk__book--red" />
        <span className="desk__book desk__book--green" />
        <span className="desk__book desk__book--open" />
      </div>
      <span className="desk__inkwell" />
      <div className="desk__top" />
      <div className="desk__front" />
    </div>
  );
}

function PottedPlant() {
  return (
    <div className="room-details__plant" aria-hidden="true">
      <svg viewBox="0 0 60 86">
        <path className="plant__leaf" d="M30 58 Q10 48 14 28 Q28 34 30 58Z" />
        <path className="plant__leaf" d="M30 58 Q50 46 46 24 Q32 32 30 58Z" />
        <path className="plant__leaf" d="M30 58 Q22 36 30 12 Q38 36 30 58Z" />
        <path className="plant__leaf plant__leaf--low" d="M30 62 Q12 62 8 48 Q24 46 30 62Z" />
        <path className="plant__leaf plant__leaf--low" d="M30 62 Q48 62 52 48 Q36 46 30 62Z" />
        <path className="plant__pot" d="M16 60 H44 L40 84 H20Z" />
        <rect className="plant__rim" x="14" y="57" width="32" height="5" rx="1" />
      </svg>
    </div>
  );
}

function Ladder() {
  return (
    <div className="room-details__ladder" aria-hidden="true">
      <span className="ladder__rail ladder__rail--left" />
      <span className="ladder__rail ladder__rail--right" />
      {Array.from({ length: 6 }, (_, index) => (
        <span key={index} className="ladder__rung" style={{ top: `${14 + index * 13}%` }} />
      ))}
    </div>
  );
}

/** Non-interactive scenery and furniture, kept clear of the bookcase and controls. */
export function LibraryDetails({ atmosphere }: LibraryDetailsProps) {
  const { windowScenery, candle, plants, lantern } = atmosphere.decor;
  return (
    <div className="room-details" data-scenery={windowScenery} aria-hidden="true">
      <VintageClock />
      <WindowScenery scenery={windowScenery} />
      <Ladder />
      <ReadingDesk candle={candle} lantern={lantern} />
      {plants && <PottedPlant />}
    </div>
  );
}
