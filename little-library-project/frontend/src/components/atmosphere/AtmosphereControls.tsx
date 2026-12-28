import { ATMOSPHERE_LIST } from '../../features/atmosphere/presets';
import { DEFAULT_ATMOSPHERE_SETTINGS, type AtmosphereId, type AtmosphereSettings } from '../../features/atmosphere/types';
import { Modal } from '../ui/Modal';

export interface AtmosphereControlsProps {
  settings: AtmosphereSettings;
  onSelect: (id: AtmosphereId) => void;
  onSoundChange: (enabled: boolean) => void;
  onIntensityChange: (intensity: number) => void;
  onVolumeChange: (volume: number) => void;
  onClose: () => void;
}

/** Persisted room controls: atmosphere, optional sound, effect intensity and volume. */
export function AtmosphereControls({
  settings,
  onSelect,
  onSoundChange,
  onIntensityChange,
  onVolumeChange,
  onClose,
}: AtmosphereControlsProps) {
  const percent = (value: number) => `${Math.round(value * 100)}%`;

  return (
    <Modal titleId="atmosphere-title" onClose={onClose} size="lg" className="atmosphere-controls">
      <p className="modal__eyebrow">The mood of the room</p>
      <h2 className="modal__title" id="atmosphere-title">
        Atmosphere &amp; ambience
      </h2>
      <p className="atmosphere-controls__intro">
        The walnut shelves stay the same; only the light, weather, details and optional sounds change.
      </p>

      <fieldset className="atmosphere-controls__presets">
        <legend className="visually-hidden">Choose an atmosphere</legend>
        <div className="atmosphere-controls__grid">
          {ATMOSPHERE_LIST.map((preset) => {
            const selected = settings.atmosphere === preset.id;
            return (
              <label
                key={preset.id}
                className={`atmosphere-card${selected ? ' atmosphere-card--selected' : ''}`}
                style={
                  {
                    '--card-sky': preset.palette.windowSky,
                    '--card-glow': preset.palette.hallGlow,
                    '--card-accent': preset.palette.accent,
                  } as React.CSSProperties
                }
              >
                <input
                  type="radio"
                  name="atmosphere-preset"
                  value={preset.id}
                  checked={selected}
                  onChange={() => onSelect(preset.id)}
                />
                <span className="atmosphere-card__swatch" aria-hidden="true" />
                <span className="atmosphere-card__body">
                  <strong className="atmosphere-card__name">{preset.name}</strong>
                  <span className="atmosphere-card__time">{preset.timeOfDay}</span>
                  <span className="atmosphere-card__description">{preset.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="atmosphere-controls__settings">
        <label className="atmosphere-controls__toggle">
          <input
            type="checkbox"
            checked={settings.soundEnabled}
            onChange={(event) => onSoundChange(event.target.checked)}
          />
          <span>Enable ambient sound (off by default; starts only after you interact)</span>
        </label>

        <div className="atmosphere-controls__slider">
          <label htmlFor="atmosphere-intensity">Effect intensity: {percent(settings.intensity)}</label>
          <input
            id="atmosphere-intensity"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(settings.intensity * 100)}
            onChange={(event) => onIntensityChange(Number(event.target.value) / 100)}
          />
        </div>

        <div className="atmosphere-controls__slider">
          <label htmlFor="atmosphere-volume">Ambient volume: {percent(settings.volume)}</label>
          <input
            id="atmosphere-volume"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(settings.volume * 100)}
            disabled={!settings.soundEnabled}
            onChange={(event) => onVolumeChange(Number(event.target.value) / 100)}
          />
        </div>
      </div>

      <div className="modal__actions">
        <button
          type="button"
          className="btn btn--ink"
          onClick={() => {
            onSelect(DEFAULT_ATMOSPHERE_SETTINGS.atmosphere);
            onSoundChange(DEFAULT_ATMOSPHERE_SETTINGS.soundEnabled);
            onIntensityChange(DEFAULT_ATMOSPHERE_SETTINGS.intensity);
            onVolumeChange(DEFAULT_ATMOSPHERE_SETTINGS.volume);
          }}
        >
          Reset defaults
        </button>
        <button type="button" className="btn btn--brass" onClick={onClose}>
          Return to the library
        </button>
      </div>
    </Modal>
  );
}
