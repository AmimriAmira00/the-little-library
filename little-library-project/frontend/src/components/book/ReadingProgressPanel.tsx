import { useState, type FormEvent } from 'react';
import { validateProgressInput } from '../../features/books/bookValidation';
import { ApiError, describeError } from '../../services/httpClient';
import type { Book, FieldError } from '../../types/book';
import type { ProgressInput } from '../../types/reading';

export interface ReadingProgressPanelProps {
  book: Book;
  onSave: (progress: ProgressInput) => Promise<void>;
}

function numberText(value: number | null): string {
  return value === null ? '' : String(value);
}

/** Optional reading progress: pages, explicit percentage and self-reported dates only. */
export function ReadingProgressPanel({ book, onSave }: ReadingProgressPanelProps) {
  const [currentPage, setCurrentPage] = useState(numberText(book.current_page));
  const [totalPages, setTotalPages] = useState(numberText(book.total_pages));
  const [percentage, setPercentage] = useState(numberText(book.reading_percentage));
  const [startDate, setStartDate] = useState(book.reading_start_date ?? '');
  const [lastDate, setLastDate] = useState(book.last_reading_date ?? '');
  const [completionDate, setCompletionDate] = useState(book.completion_date ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const toNumber = (text: string): number | null | undefined => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : trimmed as unknown as number;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;
    const result = validateProgressInput({
      current_page: toNumber(currentPage),
      total_pages: toNumber(totalPages),
      reading_percentage: toNumber(percentage),
      reading_start_date: startDate,
      last_reading_date: lastDate,
      completion_date: completionDate,
    });
    if (!result.ok) {
      const next: Record<string, string> = {};
      for (const error of result.errors as FieldError[]) {
        if (!next[error.field]) next[error.field] = error.message;
      }
      setErrors(next);
      setFormError(null);
      setSavedNote(null);
      return;
    }

    setIsSaving(true);
    setErrors({});
    setFormError(null);
    setSavedNote(null);
    try {
      await onSave(result.value);
      setSavedNote('Reading progress saved.');
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors.length > 0) {
        const next: Record<string, string> = {};
        for (const item of error.fieldErrors) if (!next[item.field]) next[item.field] = item.message;
        setErrors(next);
      } else {
        setFormError(describeError(error));
      }
    } finally {
      setIsSaving(false);
    }
  };

  const hasProgress =
    book.current_page !== null ||
    book.total_pages !== null ||
    book.reading_percentage !== null ||
    book.reading_start_date !== null ||
    book.last_reading_date !== null ||
    book.completion_date !== null;

  const progressLine = [
    book.current_page !== null && book.total_pages !== null
      ? `Page ${book.current_page} of ${book.total_pages}`
      : book.current_page !== null
        ? `Page ${book.current_page}`
        : null,
    book.reading_percentage !== null ? `${book.reading_percentage}% read` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const field = (
    name: keyof ProgressInput,
    label: string,
    value: string,
    onChange: (text: string) => void,
    hint?: string,
  ) => (
    <div className="field">
      <label className="field__label" htmlFor={`progress-${name}`}>
        {label}
      </label>
      <input
        id={`progress-${name}`}
        className="field__control"
        type={name.includes('date') ? 'date' : 'number'}
        min={name.includes('page') || name === 'reading_percentage' ? 0 : undefined}
        max={name === 'reading_percentage' ? 100 : undefined}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setErrors((current) => {
            if (!current[name]) return current;
            const next = { ...current };
            delete next[name];
            return next;
          });
        }}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `progress-${name}-error` : undefined}
      />
      {hint && <p className="field__hint">{hint}</p>}
      {errors[name] && (
        <p className="field__error" id={`progress-${name}-error`} role="alert">
          {errors[name]}
        </p>
      )}
    </div>
  );

  return (
    <section className="progress-panel" aria-label="Reading progress">
      <h3 className="catalogue-card__subheading">Reading progress</h3>
      {hasProgress ? (
        <div className="progress-panel__summary">
          {progressLine && <p className="progress-panel__line">{progressLine}</p>}
          {book.reading_percentage !== null && (
            <div
              className="progress-panel__bar"
              role="progressbar"
              aria-label="Reading percentage"
              aria-valuenow={book.reading_percentage}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span style={{ width: `${book.reading_percentage}%` }} />
            </div>
          )}
          <ul className="progress-panel__dates">
            {book.reading_start_date && <li>Started: {book.reading_start_date}</li>}
            {book.last_reading_date && <li>Last read: {book.last_reading_date}</li>}
            {book.completion_date && <li>Completed: {book.completion_date}</li>}
          </ul>
        </div>
      ) : (
        <p className="progress-panel__empty">No progress recorded yet — all fields are optional.</p>
      )}

      <details className="progress-panel__editor">
        <summary>Edit reading progress</summary>
        <form className="progress-panel__form" onSubmit={handleSubmit} noValidate>
          <p className="field__hint">
            Leave anything blank if you do not know it. Dates are only saved when you enter them.
          </p>
          <div className="progress-panel__grid">
            {field('current_page', 'Current page', currentPage, setCurrentPage)}
            {field('total_pages', 'Total pages', totalPages, setTotalPages)}
            {field(
              'reading_percentage',
              'Percentage (optional)',
              percentage,
              setPercentage,
              'For books without page numbers. Derived from pages when blank.',
            )}
            {field('reading_start_date', 'Date started', startDate, setStartDate)}
            {field('last_reading_date', 'Last read', lastDate, setLastDate)}
            {field('completion_date', 'Date completed', completionDate, setCompletionDate)}
          </div>
          {formError && (
            <p className="form-alert" role="alert">
              {formError}
            </p>
          )}
          {savedNote && (
            <p className="progress-panel__saved" role="status">
              {savedNote}
            </p>
          )}
          <button type="submit" className="btn btn--brass btn--small" disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save progress'}
          </button>
        </form>
      </details>
    </section>
  );
}
