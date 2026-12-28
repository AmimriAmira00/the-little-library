import { SHELVES, type CollectionCounts } from '../../features/books/shelves';
import type { BookSortField, CategoryOption, SortDirection, TagOption } from '../../types/reading';
import type { ReadingStatus } from '../../types/book';
import { BellIcon, Crest, PlusIcon } from '../ui/Ornaments';
import { StatusSticker } from '../ui/StatusSticker';

export interface LibraryQueryControls {
  q: string;
  status: ReadingStatus | '';
  category: string;
  tag: string;
  sort: BookSortField;
  direction: SortDirection;
}

export interface LibraryHeaderProps {
  /** null while the collection is still loading. */
  counts: CollectionCounts | null;
  onAddBook: () => void;
  onTalkToLibrarian: () => void;
  onOpenAtmosphere: () => void;
  onOpenLedger: () => void;
  query?: LibraryQueryControls;
  onQueryChange?: (next: LibraryQueryControls) => void;
  categories?: CategoryOption[];
  tags?: TagOption[];
}

const SORT_OPTIONS: Array<[BookSortField, string]> = [
  ['created_at', 'Date added'],
  ['title', 'Title'],
  ['author', 'Author'],
  ['publication_date', 'Publication date'],
  ['reading_status', 'Status'],
  ['updated_at', 'Last updated'],
];

/** The header beam: name plate, shelf navigation, collection overview, catalogue controls and actions. */
export function LibraryHeader({
  counts,
  onAddBook,
  onTalkToLibrarian,
  onOpenAtmosphere,
  onOpenLedger,
  query,
  onQueryChange,
  categories = [],
  tags = [],
}: LibraryHeaderProps) {
  const update = (patch: Partial<LibraryQueryControls>) => {
    if (query && onQueryChange) onQueryChange({ ...query, ...patch });
  };

  return (
    <header className="library-header">
      <div className="library-header__inner">
        <a className="brand" href="#top">
          <Crest className="brand__crest" />
          <div className="brand__text">
            <h1 className="brand__name">The Little Library</h1>
            <span className="brand__tagline">A private collection</span>
          </div>
        </a>

        <nav className="shelf-nav" aria-label="Shelves">
          <ul>
            {SHELVES.map((shelf) => (
              <li key={shelf.status}>
                <a href={`#${shelf.id}`}>
                  <StatusSticker status={shelf.status} />
                  {shelf.navLabel}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <dl className="overview" aria-label="Collection overview">
          <div className="overview__total">
            <dt>{counts?.total === 1 ? 'Volume' : 'Volumes'}</dt>
            <dd>{counts ? counts.total : '–'}</dd>
          </div>
          {SHELVES.map((shelf) => (
            <div key={shelf.status} className="overview__shelf">
              <dt>
                <StatusSticker status={shelf.status} />
                <span className="visually-hidden">{shelf.title}</span>
              </dt>
              <dd>{counts ? counts[shelf.status] : '–'}</dd>
            </div>
          ))}
        </dl>

        <div className="library-actions">
          <button type="button" className="btn btn--brass" onClick={onAddBook}>
            <PlusIcon className="btn__icon" />
            Add a book
          </button>
          <button type="button" className="btn btn--ghost" onClick={onTalkToLibrarian}>
            <BellIcon className="btn__icon" />
            Talk to the Librarian
          </button>
        </div>
      </div>

      {query && onQueryChange && (
        <div className="library-toolbar" role="search" aria-label="Find and arrange books">
          <div className="library-toolbar__field library-toolbar__field--search">
            <label className="visually-hidden" htmlFor="collection-search">
              Search the collection
            </label>
            <input
              id="collection-search"
              className="field__control"
              type="search"
              placeholder="Search title, author, ISBN, genre, category, tag…"
              value={query.q}
              onChange={(event) => update({ q: event.target.value })}
            />
          </div>
          <div className="library-toolbar__field">
            <label className="visually-hidden" htmlFor="collection-status">
              Filter by status
            </label>
            <select
              id="collection-status"
              className="field__control"
              value={query.status}
              onChange={(event) => update({ status: event.target.value as ReadingStatus | '' })}
            >
              <option value="">All shelves</option>
              {SHELVES.map((shelf) => (
                <option key={shelf.status} value={shelf.status}>
                  {shelf.title}
                </option>
              ))}
            </select>
          </div>
          <div className="library-toolbar__field">
            <label className="visually-hidden" htmlFor="collection-category">
              Filter by category
            </label>
            <select
              id="collection-category"
              className="field__control"
              value={query.category}
              onChange={(event) => update({ category: event.target.value })}
            >
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category.id} value={category.name}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div className="library-toolbar__field">
            <label className="visually-hidden" htmlFor="collection-tag">
              Filter by tag
            </label>
            <select
              id="collection-tag"
              className="field__control"
              value={query.tag}
              onChange={(event) => update({ tag: event.target.value })}
            >
              <option value="">All tags</option>
              {tags.map((tag) => (
                <option key={tag.id} value={tag.name}>
                  {tag.name}
                </option>
              ))}
            </select>
          </div>
          <div className="library-toolbar__field">
            <label className="visually-hidden" htmlFor="collection-sort">
              Sort by
            </label>
            <select
              id="collection-sort"
              className="field__control"
              value={query.sort}
              onChange={(event) => update({ sort: event.target.value as BookSortField })}
            >
              {SORT_OPTIONS.map(([field, label]) => (
                <option key={field} value={field}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => update({ direction: query.direction === 'asc' ? 'desc' : 'asc' })}
            aria-label={`Sort ${query.direction === 'asc' ? 'descending' : 'ascending'}`}
            title={`Currently ${query.direction === 'asc' ? 'ascending' : 'descending'}`}
          >
            {query.direction === 'asc' ? '↑' : '↓'}
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={onOpenLedger}>
            Ledger &amp; stats
          </button>
          <button type="button" className="btn btn--ghost btn--small" onClick={onOpenAtmosphere}>
            Atmosphere
          </button>
        </div>
      )}
    </header>
  );
}
