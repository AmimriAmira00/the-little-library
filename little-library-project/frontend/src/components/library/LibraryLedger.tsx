import { useEffect, useState } from 'react';
import { formatMonth } from '../../features/books/collection';
import { STATUS_LABELS } from '../../features/books/shelves';
import { booksApi } from '../../services/booksApi';
import { describeError } from '../../services/httpClient';
import type { LibraryStats, ReadingEvent, ReadingHistoryResponse } from '../../types/reading';
import { Modal } from '../ui/Modal';

export interface LibraryLedgerProps {
  onClose: () => void;
}

const EVENT_LABELS: Record<ReadingEvent['event_type'], string> = {
  added: 'Added to the library',
  status_changed: 'Moved shelf',
  reading_started: 'Started reading',
  progress_updated: 'Progress updated',
  completed: 'Finished reading',
  abandoned: 'Set aside',
  stamp_added: 'Stamp placed',
};

function BucketList({ title, items }: { title: string; items: Array<{ name?: string; month?: string; count: number }> }) {
  return (
    <section className="ledger__section">
      <h3>{title}</h3>
      {items.length === 0 ? (
        <p className="ledger__empty">Nothing recorded yet.</p>
      ) : (
        <ul className="ledger__bars">
          {items.map((item) => {
            const label = 'name' in item && item.name ? item.name : item.month ? formatMonth(item.month) : '';
            const max = Math.max(...items.map((entry) => entry.count), 1);
            return (
              <li key={label}>
                <span className="ledger__bar-label">{label}</span>
                <span className="ledger__bar-track">
                  <span style={{ width: `${(item.count / max) * 100}%` }} />
                </span>
                <span className="ledger__bar-count">{item.count}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The reading ledger and statistics — built only from real recorded events and dates. */
export function LibraryLedger({ onClose }: LibraryLedgerProps) {
  const [tab, setTab] = useState<'history' | 'stats'>('history');
  const [history, setHistory] = useState<ReadingHistoryResponse | null>(null);
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    Promise.all([booksApi.history(), booksApi.stats()]).then(
      ([historyResponse, statsResponse]) => {
        if (cancelled) return;
        setHistory(historyResponse);
        setStats(statsResponse);
        setIsLoading(false);
      },
      (err: unknown) => {
        if (cancelled) return;
        setError(describeError(err));
        setIsLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Modal titleId="ledger-title" onClose={onClose} size="lg" className="ledger">
      <p className="modal__eyebrow">The librarian&apos;s records</p>
      <h2 className="modal__title" id="ledger-title">
        Reading ledger &amp; statistics
      </h2>
      <p className="ledger__note">
        Only actions you actually recorded appear here. Reading dates are never guessed from a shelf change.
      </p>

      <div className="ledger__tabs" role="tablist" aria-label="Ledger sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          className={`btn btn--small ${tab === 'history' ? 'btn--brass' : 'btn--ink'}`}
          onClick={() => setTab('history')}
        >
          Reading history
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'stats'}
          className={`btn btn--small ${tab === 'stats' ? 'btn--brass' : 'btn--ink'}`}
          onClick={() => setTab('stats')}
        >
          Statistics
        </button>
        <button type="button" className="btn btn--ghost btn--small ledger__close" onClick={onClose}>
          Close
        </button>
      </div>

      <div className="ledger__body" role="tabpanel">
        {isLoading && <p className="ledger__empty">Opening the ledger…</p>}
        {error && (
          <p className="form-alert" role="alert">
            {error}
          </p>
        )}

        {!isLoading && !error && tab === 'history' && history && (
          <>
            <dl className="ledger__summary">
              <div>
                <dt>Books added</dt>
                <dd>{history.summary.books_added}</dd>
              </div>
              <div>
                <dt>Shelf changes</dt>
                <dd>{history.summary.status_changes}</dd>
              </div>
              <div>
                <dt>Progress updates</dt>
                <dd>{history.summary.progress_updates}</dd>
              </div>
              <div>
                <dt>Completions</dt>
                <dd>{history.summary.completed_events}</dd>
              </div>
              <div>
                <dt>Set aside</dt>
                <dd>{history.summary.abandoned_events}</dd>
              </div>
            </dl>
            {history.items.length === 0 ? (
              <p className="ledger__empty">No reading events have been recorded yet.</p>
            ) : (
              <ol className="ledger__events">
                {history.items.map((event) => (
                  <li key={event.id} className="ledger__event">
                    <time dateTime={event.event_date}>{event.event_date}</time>
                    <div>
                      <strong>{EVENT_LABELS[event.event_type]}</strong>
                      {' · '}
                      <span>{event.book_title}</span>
                      {event.to_status && event.event_type === 'status_changed' && (
                        <span> → {STATUS_LABELS[event.to_status]}</span>
                      )}
                      {event.detail && <p className="ledger__event-detail">{event.detail}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}

        {!isLoading && !error && tab === 'stats' && stats && (
          <>
            <dl className="ledger__summary">
              <div>
                <dt>Total volumes</dt>
                <dd>{stats.total_books}</dd>
              </div>
              <div>
                <dt>Unread</dt>
                <dd>{stats.unread_books}</dd>
              </div>
              <div>
                <dt>Reading</dt>
                <dd>{stats.reading_books}</dd>
              </div>
              <div>
                <dt>Read</dt>
                <dd>{stats.read_books}</dd>
              </div>
              <div>
                <dt>Abandoned</dt>
                <dd>{stats.abandoned_books}</dd>
              </div>
            </dl>
            <div className="ledger__charts">
              <BucketList title="Completed over time (recorded dates only)" items={stats.completed_over_time} />
              <BucketList title="Recorded activity over time" items={stats.activity_over_time} />
              <BucketList title="Genre distribution" items={stats.genre_distribution} />
              <BucketList title="Category distribution" items={stats.category_distribution} />
              <BucketList title="Tag distribution" items={stats.tag_distribution} />
              <section className="ledger__section">
                <h3>Recently added</h3>
                {stats.recently_added.length === 0 ? (
                  <p className="ledger__empty">Nothing added yet.</p>
                ) : (
                  <ul className="ledger__recent">
                    {stats.recently_added.map((book) => (
                      <li key={book.id}>
                        <strong>{book.title}</strong> — {book.author}{' '}
                        <span className="ledger__recent-status">({STATUS_LABELS[book.reading_status]})</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
