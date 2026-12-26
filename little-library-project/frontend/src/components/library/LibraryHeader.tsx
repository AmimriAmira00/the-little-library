import { SHELVES, type CollectionCounts } from '../../features/books/shelves';
import { BellIcon, Crest, PlusIcon } from '../ui/Ornaments';
import { StatusSticker } from '../ui/StatusSticker';

export interface LibraryHeaderProps {
  /** null while the collection is still loading. */
  counts: CollectionCounts | null;
  onAddBook: () => void;
  onTalkToLibrarian: () => void;
}

/** The header beam: name plate, shelf navigation, collection overview and actions. */
export function LibraryHeader({ counts, onAddBook, onTalkToLibrarian }: LibraryHeaderProps) {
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
    </header>
  );
}
