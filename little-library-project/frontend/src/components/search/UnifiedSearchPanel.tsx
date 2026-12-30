import { useEffect, useMemo, useState } from 'react';
import { searchApi } from '../../services/searchApi';
import { SEARCH_RESULT_KINDS, type SearchResultKind, type UnifiedSearchResult } from '../../types/search';
import { Modal } from '../ui/Modal';

export interface UnifiedSearchPanelProps {
  onClose: () => void;
  onOpenResult: (result: UnifiedSearchResult) => void;
}

const KIND_LABELS: Record<SearchResultKind, string> = {
  book: 'Book',
  author: 'Author',
  description: 'Description',
  category: 'Category',
  tag: 'Tag',
  note: 'Note',
  quote: 'Quote',
  code: 'Code snippet',
  attachment: 'Attachment',
};

/** Version 7 unified search: one query across the catalogue and personal notebooks. */
export function UnifiedSearchPanel({ onClose, onOpenResult }: UnifiedSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [types, setTypes] = useState<SearchResultKind[]>([]);
  const [results, setResults] = useState<UnifiedSearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const trimmed = query.trim();

  useEffect(() => {
    if (!trimmed) {
      setResults([]);
      setTotal(0);
      setError(null);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchApi(trimmed, types.length ? types : null, 50)
        .then((response) => {
          if (cancelled) return;
          setResults(response.results);
          setTotal(response.total);
          setError(null);
        })
        .catch(() => {
          if (!cancelled) setError('Search is unavailable right now. Please try again.');
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmed, types]);

  const grouped = useMemo(() => {
    const map = new Map<SearchResultKind, UnifiedSearchResult[]>();
    for (const item of results) {
      const list = map.get(item.kind) ?? [];
      list.push(item);
      map.set(item.kind, list);
    }
    return [...map.entries()];
  }, [results]);

  const toggleType = (kind: SearchResultKind) => {
    setTypes((current) => (current.includes(kind) ? current.filter((item) => item !== kind) : [...current, kind]));
  };

  return (
    <Modal titleId="unified-search-title" onClose={onClose} size="lg" className="unified-search">
      <div className="unified-search__head">
        <p className="modal__eyebrow">Search everything</p>
        <h2 className="modal__title" id="unified-search-title">
          Find anything in your library
        </h2>
        <p className="unified-search__hint">
          Books, authors, descriptions, categories, tags, notes, quotes, code snippets and attachment names — all in
          one place.
        </p>
        <label className="visually-hidden" htmlFor="unified-search-input">
          Search books and notebooks
        </label>
        <input
          id="unified-search-input"
          className="field__control"
          type="search"
          autoFocus
          value={query}
          placeholder="Try a title, author, subject, quote or filename…"
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="unified-search__filters" role="group" aria-label="Filter result types">
          {SEARCH_RESULT_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className={`librarian-desk__chip${types.includes(kind) ? ' librarian-desk__chip--active' : ''}`}
              aria-pressed={types.includes(kind)}
              onClick={() => toggleType(kind)}
            >
              {KIND_LABELS[kind]}
            </button>
          ))}
        </div>
      </div>

      <div className="unified-search__results" role="status" aria-live="polite">
        {searching && <p className="unified-search__status">Searching…</p>}
        {error && <p className="form-alert" role="alert">{error}</p>}
        {!trimmed && <p className="unified-search__status">Start typing to search your collection and notebooks.</p>}
        {trimmed && !searching && !error && results.length === 0 && (
          <p className="unified-search__status">No matches for “{trimmed}”.</p>
        )}
        {trimmed && total > results.length && (
          <p className="unified-search__status">Showing {results.length} of {total} matches.</p>
        )}
        {grouped.map(([kind, items]) => (
          <section key={kind} className="unified-search__group">
            <h3 className="catalogue-card__subheading">{KIND_LABELS[kind]}</h3>
            <ul className="librarian-results">
              {items.map((item) => (
                <li key={item.id} className="librarian-result">
                  <p className="librarian-card__title">{item.title}</p>
                  <p className="librarian-result__meta">
                    {item.book_title} · {item.book_author}
                  </p>
                  {item.snippet && <p className="librarian-card__description">{item.snippet}</p>}
                  <button type="button" className="btn btn--ink btn--small" onClick={() => onOpenResult(item)}>
                    {item.entry_id ? 'Open book & note' : 'Open book'}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
