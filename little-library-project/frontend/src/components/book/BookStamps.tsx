import { useState, type FormEvent } from 'react';
import { STAMP_STYLES, STAMP_TYPES, type Book, type StampStyle, type StampType } from '../../types/book';
import type { StampInput } from '../../types/reading';
import { describeError } from '../../services/httpClient';

export interface BookStampsProps {
  book: Book;
  onAddStamp: (stamp: StampInput) => Promise<void>;
  onRemoveStamp: (stampId: string) => Promise<void>;
}

const STAMP_TYPE_LABELS: Record<StampType, string> = {
  added: 'Added',
  finished: 'Finished',
  favourite: 'Favourite',
  important: 'Important',
  abandoned: 'Set aside',
  custom: 'Personal seal',
};

const STAMP_STYLE_LABELS: Record<StampStyle, string> = {
  wax: 'Wax seal',
  ink: 'Ink stamp',
  ribbon: 'Ribbon mark',
};

/** Decorative personal stamps; dates appear only when the reader recorded one. */
export function BookStamps({ book, onAddStamp, onRemoveStamp }: BookStampsProps) {
  const [type, setType] = useState<StampType>('custom');
  const [style, setStyle] = useState<StampStyle>('wax');
  const [label, setLabel] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      await onAddStamp({
        stamp_type: type,
        style,
        label: label.trim() || undefined,
        stamp_date: date || null,
      });
      setLabel('');
      setDate('');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="book-stamps" aria-label="Personal stamps">
      <h3 className="catalogue-card__subheading">Personal stamps</h3>
      {book.stamps.length > 0 ? (
        <ul className="book-stamps__list">
          {book.stamps.map((stamp) => (
            <li key={stamp.id} className={`book-stamp book-stamp--${stamp.style}`}>
              <span className="book-stamp__label">{stamp.label}</span>
              {stamp.stamp_date && <time className="book-stamp__date" dateTime={stamp.stamp_date}>{stamp.stamp_date}</time>}
              <button
                type="button"
                className="book-stamp__remove"
                aria-label={`Remove stamp: ${stamp.label}`}
                onClick={() => void onRemoveStamp(stamp.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="book-stamps__empty">No stamps on this book yet.</p>
      )}

      <details className="book-stamps__editor">
        <summary>Customize stamps</summary>
        <form className="book-stamps__form" onSubmit={handleSubmit}>
          <div className="progress-panel__grid">
            <div className="field">
              <label className="field__label" htmlFor="stamp-type">
                Seal
              </label>
              <select
                id="stamp-type"
                className="field__control"
                value={type}
                onChange={(event) => setType(event.target.value as StampType)}
              >
                {STAMP_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {STAMP_TYPE_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="stamp-style">
                Style
              </label>
              <select
                id="stamp-style"
                className="field__control"
                value={style}
                onChange={(event) => setStyle(event.target.value as StampStyle)}
              >
                {STAMP_STYLES.map((item) => (
                  <option key={item} value={item}>
                    {STAMP_STYLE_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="stamp-label">
                Custom wording
              </label>
              <input
                id="stamp-label"
                className="field__control"
                type="text"
                maxLength={80}
                placeholder={STAMP_TYPE_LABELS[type]}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="stamp-date">
                Date (optional)
              </label>
              <input
                id="stamp-date"
                className="field__control"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
          </div>
          {error && (
            <p className="form-alert" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn--brass btn--small" disabled={isSaving}>
            {isSaving ? 'Placing…' : 'Place stamp'}
          </button>
        </form>
      </details>
    </section>
  );
}
