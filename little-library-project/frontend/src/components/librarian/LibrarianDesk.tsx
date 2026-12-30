import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import {
  ASSISTANT_ACTIONS,
  formatEditionFacts,
  providerLabel,
  QUICK_ACTIONS,
  type ChatMessage,
} from '../../features/librarian/conversation';
import { useLibrarian } from '../../hooks/useLibrarian';
import { resolveAssetUrl } from '../../services/config';
import type { PersonalPreferences, RecommendationItem } from '../../types/ai';
import type { Book } from '../../types/book';
import type { CatalogEdition } from '../../types/catalog';
import type { UnifiedSearchResult } from '../../types/search';
import { AiProviderSettings } from '../personalization/AiProviderSettings';
import { Modal } from '../ui/Modal';
import { LibrarianSprite } from './LibrarianSprite';

export interface LibrarianDeskProps {
  books: Book[];
  onClose: () => void;
  onAdoptBook: (book: Book) => void;
  onDeleteBook: (id: string) => Promise<void>;
  onOpenBook: (book: Book) => void;
  onBookShelved?: (book: Book) => void;
  personalization?: PersonalPreferences | null;
  onPersonalizationChanged?: (preferences: PersonalPreferences) => void;
  onOpenSearchResult?: (result: UnifiedSearchResult) => void;
  /** Lets the shelf animation start from the desk's position. */
  deskRef?: RefObject<HTMLDivElement | null>;
}

function coverUrl(url: string | null): string | null {
  if (!url) return null;
  return url.startsWith('/') ? resolveAssetUrl(url) : url;
}

/** A small cloth-bound fallback when a provider has no cover or image fails to load. */
function Thumbnail({ url, title, author }: { url: string | null; title: string; author: string }) {
  const [failed, setFailed] = useState(false);
  const src = coverUrl(url);
  useEffect(() => setFailed(false), [src]);

  if (src && !failed) {
    return (
      <img
        className="librarian-card__cover"
        src={src}
        alt={`Cover of ${title} by ${author}`}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <div className="librarian-card__cover librarian-card__cover--cloth" aria-hidden="true">
      <span className="librarian-card__cloth-title">{title}</span>
      <span className="librarian-card__cloth-author">{author}</span>
    </div>
  );
}

function EditionCard({
  edition,
  onChoose,
  onOpenExisting,
  disabled = false,
}: {
  edition: CatalogEdition;
  onChoose?: () => void;
  onOpenExisting?: () => void;
  disabled?: boolean;
}) {
  const facts = formatEditionFacts(edition);
  return (
    <li className="librarian-card librarian-card--edition">
      <Thumbnail url={edition.cover_image_url} title={edition.title} author={edition.author} />
      <div className="librarian-card__body">
        <p className="librarian-card__provider">{providerLabel(edition.provider)}</p>
        <p className="librarian-card__title">{edition.title}</p>
        <p className="librarian-card__author">by {edition.author}</p>
        {edition.subtitle && <p className="librarian-card__subtitle">{edition.subtitle}</p>}
        {facts.length > 0 && <p className="librarian-card__facts">{facts.join(' · ')}</p>}
        {edition.description && <p className="librarian-card__description">{edition.description}</p>}
        {edition.categories.length > 0 && (
          <p className="librarian-card__categories">{edition.categories.slice(0, 4).join(', ')}</p>
        )}
        <div className="librarian-card__actions">
          {edition.already_in_library && onOpenExisting ? (
            <>
              <span className="librarian-card__badge">Already in your library</span>
              <button type="button" className="btn btn--ink btn--small" disabled={disabled} onClick={onOpenExisting}>
                Open existing book
              </button>
            </>
          ) : (
            onChoose && (
              <button type="button" className="btn btn--brass btn--small" disabled={disabled} onClick={onChoose}>
                Choose this edition
              </button>
            )
          )}
        </div>
      </div>
    </li>
  );
}

function BookCard({
  book,
  action,
  onOpen,
  onDelete,
  disabled = false,
}: {
  book: Book;
  action: 'open' | 'delete';
  onOpen: (book: Book) => void;
  onDelete: (book: Book) => void;
  disabled?: boolean;
}) {
  const facts = [book.publisher, book.publication_date, book.isbn && `ISBN ${book.isbn}`].filter(Boolean);
  return (
    <div className="librarian-card librarian-card--book">
      <Thumbnail url={book.cover_image_url} title={book.title} author={book.author} />
      <div className="librarian-card__body">
        <p className="librarian-card__title">{book.title}</p>
        <p className="librarian-card__author">by {book.author}</p>
        {facts.length > 0 && <p className="librarian-card__facts">{facts.join(' · ')}</p>}
        <div className="librarian-card__actions">
          {action === 'open' && (
            <button type="button" className="btn btn--ink btn--small" disabled={disabled} onClick={() => onOpen(book)}>
              Open book
            </button>
          )}
          {action === 'delete' && (
            <button
              type="button"
              className="btn btn--ink btn--ink-danger btn--small"
              disabled={disabled}
              onClick={() => onDelete(book)}
            >
              Remove this book
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function MessageBody({
  message,
  onSelectEdition,
  onConfirmAdd,
  onConfirmDelete,
  onCancel,
  onOpenBook,
  onOpenExistingByEdition,
  onChooseDeleteBook,
  onSubmit,
  onOpenSearchResult,
  disabled,
}: {
  message: ChatMessage;
  onSelectEdition: (edition: CatalogEdition) => void;
  onConfirmAdd: () => void;
  onConfirmDelete: () => void;
  onCancel: () => void;
  onOpenBook: (book: Book) => void;
  onOpenExistingByEdition: (edition: CatalogEdition) => void;
  onChooseDeleteBook: (book: Book) => void;
  onSubmit: (text: string) => void;
  onOpenSearchResult?: (result: UnifiedSearchResult) => void;
  disabled: boolean;
}) {
  if (message.kind === 'editions' && message.editions) {
    return (
      <ul className="librarian-editions">
        {message.editions.map((edition) => (
          <EditionCard
            key={`${edition.provider}:${edition.external_id}`}
            edition={edition}
            disabled={disabled}
            onChoose={() => onSelectEdition(edition)}
            onOpenExisting={() => onOpenExistingByEdition(edition)}
          />
        ))}
      </ul>
    );
  }
  if (message.kind === 'confirm_edition' && message.edition) {
    return (
      <div className="librarian-prompt">
        <EditionCard edition={message.edition} disabled={disabled} />
        <div className="librarian-prompt__actions">
          <button
            type="button"
            className="btn btn--ink btn--small"
            aria-label="Cancel adding this book"
            disabled={disabled}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button type="button" className="btn btn--brass btn--small" disabled={disabled} onClick={onConfirmAdd}>
            Yes, shelve this edition
          </button>
        </div>
      </div>
    );
  }
  if (message.kind === 'confirm_delete' && message.book) {
    return (
      <div className="librarian-prompt">
        <BookCard book={message.book} action="open" disabled={disabled} onOpen={onOpenBook} onDelete={onConfirmDelete} />
        <div className="librarian-prompt__actions">
          <button type="button" className="btn btn--ink btn--small" disabled={disabled} onClick={onCancel}>
            Keep the book
          </button>
          <button type="button" className="btn btn--danger btn--small" disabled={disabled} onClick={onConfirmDelete}>
            Yes, remove it
          </button>
        </div>
      </div>
    );
  }
  if (message.kind === 'local_books' && message.books) {
    const action = message.action ?? 'open';
    return (
      <div className="librarian-book-list">
        {message.books.map((book) => (
          <BookCard
            key={book.id}
            book={book}
            action={action}
            disabled={disabled}
            onOpen={onOpenBook}
            onDelete={onChooseDeleteBook}
          />
        ))}
      </div>
    );
  }
  if (message.kind === 'duplicate' && message.book) {
    return (
      <div className="librarian-prompt">
        <BookCard book={message.book} action="open" disabled={disabled} onOpen={onOpenBook} onDelete={onConfirmDelete} />
        <div className="librarian-prompt__actions">
          <button
            type="button"
            className="btn btn--brass btn--small"
            disabled={disabled}
            onClick={() => onOpenBook(message.book!)}
          >
            Open existing book
          </button>
        </div>
      </div>
    );
  }
  if (message.kind === 'search_results' && message.searchResults) {
    return (
      <ul className="librarian-results">
        {message.searchResults.map((result) => (
          <li key={result.id} className="librarian-result">
            <p className="librarian-result__kind">{result.kind}</p>
            <p className="librarian-card__title">{result.title}</p>
            <p className="librarian-result__meta">In {result.book_title} by {result.book_author}</p>
            {result.snippet && <p className="librarian-card__description">{result.snippet}</p>}
            {onOpenSearchResult && (
              <button
                type="button"
                className="btn btn--ink btn--small"
                disabled={disabled}
                onClick={() => onOpenSearchResult(result)}
              >
                Open in notebook
              </button>
            )}
          </li>
        ))}
      </ul>
    );
  }
  if (message.kind === 'recommendations' && message.recommendations) {
    return (
      <div className="librarian-suggestions">
        <p className="librarian-suggestions__label">{message.recommendationLabel}</p>
        <ul className="librarian-results">
          {message.recommendations.map((item: RecommendationItem) => (
            <li key={item.book_id} className="librarian-result">
              <p className="librarian-card__title">{item.book_title}</p>
              <p className="librarian-card__author">by {item.book_author}</p>
              <p className="librarian-result__meta">{item.reason}</p>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (message.kind === 'categories' && message.categoryItems) {
    return (
      <div className="librarian-suggestions">
        <p className="librarian-suggestions__label">Suggestions from your collection — not new catalogue records</p>
        <p className="librarian-result__meta">{message.categoryItems.join(', ')}</p>
      </div>
    );
  }
  if (message.kind === 'organize' && message.organizeSuggestions) {
    return (
      <ul className="librarian-results">
        {message.organizeSuggestions.map((suggestion, index) => (
          <li key={`${suggestion.kind}-${index}`} className="librarian-result">
            <p className="librarian-result__kind">{suggestion.kind}</p>
            <p className="librarian-card__description">{suggestion.text}</p>
          </li>
        ))}
      </ul>
    );
  }
  if (message.kind === 'error') {
    return (
      <div className="librarian-prompt__actions">
        {message.retryQuery && (
          <button
            type="button"
            className="btn btn--ink btn--small"
            disabled={disabled}
            onClick={() => onSubmit(message.retryQuery!)}
          >
            Try searching again
          </button>
        )}
        <button
          type="button"
          className="btn btn--ink btn--small"
          aria-label="Cancel and start over"
          disabled={disabled}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    );
  }
  return null;
}

/** The librarian's desk inside the library: character, dialogue and conversation. */
export function LibrarianDesk({
  books,
  onClose,
  onAdoptBook,
  onDeleteBook,
  onOpenBook,
  onBookShelved,
  personalization,
  onPersonalizationChanged,
  onOpenSearchResult,
  deskRef,
}: LibrarianDeskProps) {
  const [input, setInput] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  const librarian = useLibrarian({
    books,
    onAdoptBook,
    onDeleteBook,
    onOpenBook,
    onBookShelved,
    personalization,
  });

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [librarian.messages, librarian.isBusy]);

  const latestSpeech = [...librarian.messages].reverse().find((message) => message.role === 'librarian')?.text ?? '';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || librarian.isBusy) return;
    setInput('');
    await librarian.submit(text);
  };

  const handleQuickAction = (text: string) => {
    if (librarian.isBusy) return;
    void librarian.submit(text);
  };

  const statusText = librarian.isBusy
    ? librarian.phase === 'searching'
      ? 'Consulting the catalogues…'
      : librarian.phase === 'confirm_add'
        ? 'Shelving the volume…'
        : 'Updating the catalogue…'
    : null;

  return (
    <Modal
      titleId="librarian-desk-title"
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
      className="librarian-desk"
    >
      <div className="librarian-desk__layout" ref={deskRef}>
        <div className="librarian-desk__scene">
          <p className="modal__eyebrow">The librarian's desk</p>
          <h2 className="modal__title" id="librarian-desk-title">
            Miss Beatrice Wren
          </h2>
          <p className="librarian-desk__role">Keeper of the Catalogue</p>
          <button type="button" className="btn btn--ink btn--small librarian-desk__close" onClick={onClose}>
            Leave the desk
          </button>
          <div className="librarian-desk__portrait">
            <LibrarianSprite mood={librarian.mood} />
          </div>
          <div className="librarian-desk__bubble" role="status" aria-live="polite">
            <p>{latestSpeech}</p>
          </div>
          <p className="librarian-desk__mood">
            {librarian.mood === 'searching'
              ? 'Searching the catalogues'
              : librarian.mood === 'happy'
                ? 'Pleased to help'
                : librarian.mood === 'confirming'
                  ? 'Awaiting your confirmation'
                  : librarian.mood === 'greeting'
                    ? 'At your service'
                    : librarian.mood === 'thinking'
                      ? 'Considering the matter'
                      : 'At her desk'}
          </p>
        </div>

        <div className="librarian-desk__conversation">
          <div className="librarian-desk__log" ref={logRef} role="log" aria-label="Conversation with the librarian">
            {librarian.messages.map((message) => (
              <div
                key={message.id}
                className={`librarian-message librarian-message--${message.role} librarian-message--${message.kind}`}
              >
                <p className="librarian-message__text">{message.text}</p>
                {message.source === 'ai' && <p className="librarian-message__source">AI-assisted interpretation</p>}
                <MessageBody
                  message={message}
                  onSelectEdition={librarian.selectEdition}
                  onConfirmAdd={() => void librarian.confirmAdd()}
                  onConfirmDelete={() => void librarian.confirmDelete()}
                  onCancel={librarian.cancel}
                  onOpenBook={(book) => {
                    librarian.openExisting(book);
                    onOpenBook(book);
                  }}
                  onOpenExistingByEdition={(edition) => void librarian.openExistingByEdition(edition)}
                  onChooseDeleteBook={librarian.selectDeleteBook}
                  onSubmit={(text) => void librarian.submit(text)}
                  onOpenSearchResult={onOpenSearchResult}
                  disabled={librarian.isBusy}
                />
              </div>
            ))}
            {statusText && (
              <p className="librarian-desk__busy" role="status" aria-live="polite">
                <span className="librarian-desk__spinner" aria-hidden="true" />
                {statusText}
              </p>
            )}
            {librarian.error && (
              <p className="form-alert librarian-desk__error" role="alert">
                {librarian.error}
              </p>
            )}
          </div>

          <div className="librarian-desk__quick" aria-label="Common requests">
            {QUICK_ACTIONS.map((action) => (
              <button
                key={action}
                type="button"
                className="librarian-desk__chip"
                disabled={librarian.isBusy}
                onClick={() => handleQuickAction(action)}
              >
                {action}
              </button>
            ))}
          </div>
          <div className="librarian-desk__quick librarian-desk__quick--assistant" aria-label="Reading assistance">
            {ASSISTANT_ACTIONS.map((action) => (
              <button
                key={action}
                type="button"
                className="librarian-desk__chip"
                disabled={librarian.isBusy}
                onClick={() => handleQuickAction(action)}
              >
                {action}
              </button>
            ))}
          </div>

          {onPersonalizationChanged && (
            <details className="librarian-desk__settings">
              <summary>Assistant provider &amp; greeting</summary>
              <AiProviderSettings preferences={personalization ?? null} onChanged={onPersonalizationChanged} compact />
              {personalization && (
                <p className="ai-settings__note">
                  Custom greeting: {personalization.librarian_greeting || 'not set (edit in Personalize)'}
                </p>
              )}
            </details>
          )}

          <form className="librarian-desk__form" onSubmit={handleSubmit}>
            <label className="visually-hidden" htmlFor="librarian-input">
              Message to the librarian
            </label>
            <input
              id="librarian-input"
              className="field__control"
              type="text"
              autoComplete="off"
              placeholder="Ask for a title, or say Cancel…"
              value={input}
              disabled={librarian.isBusy}
              onChange={(event) => setInput(event.target.value)}
            />
            <button type="submit" className="btn btn--brass btn--small" disabled={librarian.isBusy || !input.trim()}>
              Send
            </button>
            {librarian.phase !== 'idle' && (
              <button
                type="button"
                className="btn btn--ink btn--small"
                aria-label="Cancel current operation"
                onClick={librarian.cancel}
              >
                Cancel
              </button>
            )}
          </form>
        </div>
      </div>
    </Modal>
  );
}
