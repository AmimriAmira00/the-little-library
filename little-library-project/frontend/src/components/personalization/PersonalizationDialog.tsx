import { useState } from 'react';
import { ATMOSPHERE_IDS, type AtmosphereId, type AtmosphereSettings } from '../../features/atmosphere/types';
import { validatePersonalPatch, type SavedAtmosphere } from '../../features/personalization/preferences';
import { assistantApi } from '../../services/assistantApi';
import type { PersonalPreferences } from '../../types/ai';
import type { Book } from '../../types/book';
import { Modal } from '../ui/Modal';
import { AiProviderSettings } from './AiProviderSettings';

export interface PersonalizationDialogProps {
  books: Book[];
  preferences: PersonalPreferences | null;
  atmosphereSettings: AtmosphereSettings;
  onApplyAtmosphere: (settings: AtmosphereSettings) => void;
  onToggleFavourite: (book: Book, isFavourite: boolean) => Promise<void>;
  onChanged: (preferences: PersonalPreferences) => void;
  onClose: () => void;
}

const ATMOSPHERE_NAMES: Record<AtmosphereId, string> = {
  'rainy-afternoon': 'Rainy Afternoon',
  'golden-morning': 'Golden Morning',
  'midnight-library': 'Midnight Library',
  'autumn-evening': 'Autumn Evening',
  'winter-evening': 'Winter Evening',
  'spring-morning': 'Spring Morning',
  'foggy-library': 'Foggy Library',
  candlelight: 'Candlelight',
  'summer-afternoon': 'Summer Afternoon',
};

/** Personalize favourites, shelf order, atmospheres, reading goals and the librarian. */
export function PersonalizationDialog({
  books,
  preferences,
  atmosphereSettings,
  onApplyAtmosphere,
  onToggleFavourite,
  onChanged,
  onClose,
}: PersonalizationDialogProps) {
  const [greeting, setGreeting] = useState(preferences?.librarian_greeting ?? '');
  const [annualGoal, setAnnualGoal] = useState(
    preferences?.reading_preferences.annual_goal != null ? String(preferences.reading_preferences.annual_goal) : '',
  );
  const [defaultStatus, setDefaultStatus] = useState(preferences?.reading_preferences.default_status ?? 'unread');
  const [savedName, setSavedName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const favourites = new Set(preferences?.favourite_book_ids ?? []);
  const shelfOrder = preferences?.shelf_order ?? [];
  const orderedBooks = [...books].sort((a, b) => {
    const ia = shelfOrder.indexOf(a.id);
    const ib = shelfOrder.indexOf(b.id);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.title.localeCompare(b.title);
  });

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      onChanged(await assistantApi.savePersonalPreferences(patch));
    } catch {
      setError('Could not save your preferences. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const move = (bookId: string, offset: number) => {
    const current = orderedBooks.map((book) => book.id);
    const index = current.indexOf(bookId);
    const nextIndex = index + offset;
    if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return;
    const copy = [...current];
    [copy[index], copy[nextIndex]] = [copy[nextIndex], copy[index]];
    void save({ shelf_order: copy });
  };

  const saveAtmosphere = () => {
    const slot: SavedAtmosphere = {
      id: `atm-${Date.now()}`,
      name: savedName.trim() || ATMOSPHERE_NAMES[atmosphereSettings.atmosphere],
      atmosphere: atmosphereSettings.atmosphere,
      intensity: atmosphereSettings.intensity,
      soundEnabled: atmosphereSettings.soundEnabled,
      volume: atmosphereSettings.volume,
    };
    const next = [...(preferences?.saved_atmospheres ?? []), slot].slice(-12);
    setSavedName('');
    void save({ saved_atmospheres: next });
  };

  return (
    <Modal titleId="personalization-title" onClose={onClose} size="lg" className="personalization-dialog">
      <p className="modal__eyebrow">Make it yours</p>
      <h2 className="modal__title" id="personalization-title">
        Personalize the library
      </h2>
      <p className="unified-search__hint">
        Favourites, shelf arrangement, saved atmospheres, reading preferences and your librarian's greeting are stored
        with your collection and included in backups.
      </p>
      {error && <p className="form-alert" role="alert">{error}</p>}

      <section className="personalization-section">
        <h3 className="catalogue-card__subheading">Favourite books</h3>
        {books.length === 0 ? (
          <p className="unified-search__status">Add a book to mark favourites.</p>
        ) : (
          <ul className="personalization-list">
            {books.slice(0, 30).map((book) => {
              const isFav = favourites.has(book.id);
              return (
                <li key={book.id} className="personalization-list__row">
                  <span>{book.title}</span>
                  <button
                    type="button"
                    className={`btn btn--small ${isFav ? 'btn--brass' : 'btn--ghost'}`}
                    disabled={saving}
                    aria-pressed={isFav}
                    onClick={() => void onToggleFavourite(book, isFav)}
                  >
                    {isFav ? '★ Favourite' : '☆ Mark favourite'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="personalization-section">
        <h3 className="catalogue-card__subheading">Custom shelf order</h3>
        <p className="unified-search__hint">Arrange spines within their shelves using the arrows.</p>
        <ol className="personalization-list">
          {orderedBooks.slice(0, 30).map((book, index) => (
            <li key={book.id} className="personalization-list__row">
              <span>{book.title}</span>
              <span className="personalization-list__controls">
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  disabled={saving || index === 0}
                  aria-label={`Move ${book.title} earlier`}
                  onClick={() => move(book.id, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  disabled={saving || index >= Math.min(orderedBooks.length, 30) - 1}
                  aria-label={`Move ${book.title} later`}
                  onClick={() => move(book.id, 1)}
                >
                  ↓
                </button>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="personalization-section">
        <h3 className="catalogue-card__subheading">Saved atmospheres</h3>
        <p className="unified-search__hint">
          Current scene: {ATMOSPHERE_NAMES[atmosphereSettings.atmosphere]} (intensity{' '}
          {Math.round(atmosphereSettings.intensity * 100)}%).
        </p>
        <div className="personalization-inline">
          <label className="visually-hidden" htmlFor="saved-atmosphere-name">
            Name for this atmosphere
          </label>
          <input
            id="saved-atmosphere-name"
            className="field__control"
            type="text"
            maxLength={60}
            placeholder="Name this scene (optional)"
            value={savedName}
            onChange={(event) => setSavedName(event.target.value)}
          />
          <button type="button" className="btn btn--brass btn--small" disabled={saving} onClick={saveAtmosphere}>
            Save current scene
          </button>
        </div>
        {(preferences?.saved_atmospheres ?? []).length > 0 && (
          <ul className="personalization-list">
            {(preferences?.saved_atmospheres ?? []).map((slot) => (
              <li key={slot.id} className="personalization-list__row">
                <span>
                  {slot.name} — {ATMOSPHERE_NAMES[slot.atmosphere as AtmosphereId] ?? slot.atmosphere}
                </span>
                <span className="personalization-list__controls">
                  <button
                    type="button"
                    className="btn btn--ink btn--small"
                    onClick={() =>
                      onApplyAtmosphere({
                        atmosphere: slot.atmosphere as AtmosphereId,
                        intensity: slot.intensity,
                        soundEnabled: slot.soundEnabled,
                        volume: slot.volume,
                      })
                    }
                  >
                    Apply
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    aria-label={`Remove saved scene ${slot.name}`}
                    onClick={() =>
                      void save({
                        saved_atmospheres: (preferences?.saved_atmospheres ?? []).filter((item) => item.id !== slot.id),
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="personalization-section">
        <h3 className="catalogue-card__subheading">Reading preferences &amp; greeting</h3>
        <div className="progress-panel__grid">
          <div className="field">
            <label className="field__label" htmlFor="annual-goal">
              Annual reading goal (books)
            </label>
            <input
              id="annual-goal"
              className="field__control"
              type="number"
              min={1}
              max={1000}
              value={annualGoal}
              onChange={(event) => setAnnualGoal(event.target.value)}
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="default-status">
              Default status for new books
            </label>
            <select
              id="default-status"
              className="field__control"
              value={defaultStatus}
              onChange={(event) => setDefaultStatus(event.target.value)}
            >
              <option value="unread">Unread</option>
              <option value="reading">Currently reading</option>
              <option value="read">Read</option>
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="librarian-greeting">
              Custom librarian greeting
            </label>
            <input
              id="librarian-greeting"
              className="field__control"
              type="text"
              maxLength={200}
              placeholder="Good day! What shall we read?"
              value={greeting}
              onChange={(event) => setGreeting(event.target.value)}
            />
          </div>
        </div>
        <button
          type="button"
          className="btn btn--brass btn--small"
          disabled={saving}
          onClick={() =>
            void save({
              librarian_greeting: greeting,
              reading_preferences: {
                ...(preferences?.reading_preferences ?? {}),
                annual_goal: annualGoal ? validatePersonalPatch({ reading_preferences: { annual_goal: Number(annualGoal) } }).reading_preferences?.annual_goal ?? null : null,
                default_status: defaultStatus,
              },
            })
          }
        >
          Save preferences
        </button>
      </section>

      <section className="personalization-section">
        <AiProviderSettings preferences={preferences} onChanged={onChanged} />
      </section>
    </Modal>
  );
}
