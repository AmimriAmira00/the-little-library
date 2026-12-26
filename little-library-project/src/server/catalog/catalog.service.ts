import type { Book } from '@frontend/types/book';
import type { CatalogEdition, CatalogProvider, CatalogSearchResponse, ProviderStatus } from '@frontend/types/catalog';
import { bookRepository, type BookValues } from '@/server/books/book.repository';
import { AppError } from '@/server/http/errors';
import { coverService, COVER_MAX_BYTES } from '@/server/covers/cover.service';
import {
  cleanText,
  dedupeEditions,
  enrichOpenLibraryWork,
  identityKey,
  normalizeGoogleVolume,
  normalizeOpenLibraryDoc,
  providerFailureMessage,
} from './catalogNormalization';

const GOOGLE_BOOKS_URL = 'https://www.googleapis.com/books/v1/volumes';
const OPEN_LIBRARY_URL = 'https://openlibrary.org/search.json';
const USER_AGENT = 'TheLittleLibrary/2.0 (personal book catalogue)';
const GOOGLE_BOOKS_API_KEY = process.env.GOOGLE_BOOKS_API_KEY?.trim() ?? '';
const TIMEOUT_MS = 15000;
const PROVIDERS: CatalogProvider[] = ['google_books', 'open_library'];
const OPEN_LIBRARY_FIELDS = [
  'key', 'title', 'subtitle', 'author_name', 'first_publish_year',
  'publisher', 'publish_date', 'isbn', 'cover_i', 'subject', 'language',
].join(',');

export class DuplicateBookError extends AppError {
  readonly duplicate: Book;

  constructor(duplicate: Book) {
    super('That book is already in your library.', 409);
    this.duplicate = duplicate;
  }
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'User-Agent': USER_AGENT, ...(init.headers ?? {}) },
    cache: 'no-store',
  });
  if (!response.ok) {
    const error = new Error(`Catalogue returned ${response.status}`) as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toBook(row: Awaited<ReturnType<typeof bookRepository.findById>>): Book {
  if (!row) throw new AppError('That book is not in the library.', 404);
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    author: row.author,
    description: row.description,
    cover_image_url: row.coverImageUrl,
    isbn: row.isbn,
    publisher: row.publisher,
    publication_date: row.publicationDate,
    language: row.language,
    genre: row.genre,
    source_provider: row.sourceProvider,
    source_id: row.sourceId,
    source_url: row.sourceUrl,
    categories: row.categories,
    reading_status: row.readingStatus as Book['reading_status'],
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export const catalogService = {
  async search(query: string, provider: string = 'all', limit: number = 12): Promise<CatalogSearchResponse> {
    const text = cleanText(query, 200);
    if (!text) throw new AppError('Give me a title, or a title and author, to look for.', 422);
    if (provider !== 'all' && !PROVIDERS.includes(provider as CatalogProvider)) {
      throw new AppError('Search all catalogues, Google Books, or Open Library.', 422);
    }
    const count = Math.max(1, Math.min(limit, 30));
    const targets = provider === 'all' ? PROVIDERS : [provider as CatalogProvider];
    const results = await Promise.all(targets.map((target) => this.searchProvider(target, text, count)));

    const editions: CatalogEdition[] = [];
    const providers: ProviderStatus[] = [];
    const warnings: string[] = [];
    for (const [status, found] of results) {
      providers.push(status);
      editions.push(...found);
      if (status.message) warnings.push(status.message);
    }

    const deduped = this.annotateDuplicates(dedupeEditions(editions), await this.loadLocalBooks());
    if (deduped.length === 0 && warnings.length > 0) {
      throw new AppError(warnings.join(' '), 502);
    }
    return { query: text, editions: deduped, providers, warnings };
  },

  async searchProvider(provider: CatalogProvider, query: string, limit: number): Promise<[ProviderStatus, CatalogEdition[]]> {
    const url = provider === 'google_books' ? GOOGLE_BOOKS_URL : OPEN_LIBRARY_URL;
    const params = new URLSearchParams(
      provider === 'google_books'
        ? {
            q: query,
            maxResults: String(limit),
            printType: 'books',
            ...(GOOGLE_BOOKS_API_KEY ? { key: GOOGLE_BOOKS_API_KEY } : {}),
          }
        : { q: query, limit: String(limit), fields: OPEN_LIBRARY_FIELDS },
    );
    try {
      const payload = await fetchJson(`${url}?${params.toString()}`);
      if (!isRecord(payload)) throw new Error('Unreadable response');
      const rawItems = provider === 'google_books' ? payload.items : payload.docs;
      const items = Array.isArray(rawItems) ? rawItems : [];
      const editions = (items.map(provider === 'google_books' ? normalizeGoogleVolume : normalizeOpenLibraryDoc)
        .filter((edition): edition is CatalogEdition => edition !== null));
      const skipped = items.length - editions.length;
      return [
        {
          provider,
          ok: true,
          count: editions.length,
          message: skipped > 0 ? 'Some catalogue records were skipped because they had no title or author.' : null,
        },
        editions,
      ];
    } catch (error) {
      return [
        { provider, ok: false, count: 0, message: providerFailureMessage(provider, error) },
        [],
      ];
    }
  },

  /** Match the same volume without hiding genuinely different editions. */
  isDuplicate(book: Book, edition: CatalogEdition): boolean {
    if (book.source_provider === edition.provider && book.source_id === edition.external_id) return true;
    if (book.isbn && edition.isbn) return book.isbn === edition.isbn;
    if (book.isbn || edition.isbn) return false;
    if (identityKey(book.title) !== identityKey(edition.title) || identityKey(book.author) !== identityKey(edition.author)) {
      return false;
    }
    const bookYear = (book.publication_date ?? '').slice(0, 4);
    const editionYear = (edition.publication_date ?? '').slice(0, 4);
    return !(bookYear && editionYear && bookYear !== editionYear);
  },

  annotateDuplicates(editions: CatalogEdition[], existing: Book[]): CatalogEdition[] {
    return editions.map((edition) => {
      const match = existing.find((book) => this.isDuplicate(book, edition));
      return match
        ? { ...edition, already_in_library: true, existing_book_id: match.id }
        : { ...edition, already_in_library: false, existing_book_id: null };
    });
  },

  async loadLocalBooks(): Promise<Book[]> {
    return (await bookRepository.list()).map(toBook);
  },

  findDuplicate(edition: CatalogEdition, books: Book[]): Book | null {
    return books.find((book) => this.isDuplicate(book, edition)) ?? null;
  },

  async importEdition(edition: CatalogEdition): Promise<Book> {
    const fetched = await this.fetchDetails(edition);
    const merged = this.merge(edition, fetched);
    const books = await this.loadLocalBooks();
    const duplicate = this.findDuplicate(merged, books);
    if (duplicate) throw new DuplicateBookError(duplicate);

    let coverUrl = merged.cover_image_url;
    if (coverUrl && /^https?:\/\//i.test(coverUrl)) {
      try {
        const response = await fetch(coverUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (response.ok) {
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length > 0 && bytes.length <= COVER_MAX_BYTES) {
            const uploaded = await coverService.store(new File([bytes], 'cover.jpg'));
            coverUrl = uploaded.url;
          }
        }
      } catch {
        // Keep the remote address when a cover cannot be stored; never invent one.
      }
    }

    const values: BookValues = {
      title: merged.title,
      subtitle: merged.subtitle,
      author: merged.author,
      description: merged.description,
      coverImageUrl: coverUrl,
      isbn: merged.isbn,
      publisher: merged.publisher,
      publicationDate: merged.publication_date,
      language: merged.language,
      genre: merged.categories[0] ?? null,
      readingStatus: 'unread',
      sourceProvider: merged.provider,
      sourceId: merged.external_id,
      sourceUrl: merged.source_url,
      categories: merged.categories.length > 0 ? merged.categories : null,
    };
    const row = await bookRepository.insert(values);
    return toBook(row);
  },

  async fetchDetails(edition: CatalogEdition): Promise<CatalogEdition | null> {
    const externalId = edition.external_id.trim();
    try {
      if (edition.provider === 'google_books' && /^[a-zA-Z0-9]+$/.test(externalId)) {
        const key = GOOGLE_BOOKS_API_KEY ? `?key=${encodeURIComponent(GOOGLE_BOOKS_API_KEY)}` : '';
        const data = await fetchJson(`${GOOGLE_BOOKS_URL}/${externalId}${key}`);
        if (isRecord(data) && isRecord(data.volumeInfo)) {
          return normalizeGoogleVolume({ id: data.id ?? externalId, volumeInfo: data.volumeInfo });
        }
      } else if (edition.provider === 'open_library' && externalId.startsWith('/works/')) {
        const work = await fetchJson(`https://openlibrary.org${externalId}.json`);
        if (!isRecord(work)) return null;
        const enriched = enrichOpenLibraryWork(work, edition);
        const editionsData = await fetchJson(`https://openlibrary.org${externalId}/editions.json?limit=5`);
        const entries = isRecord(editionsData) && Array.isArray(editionsData.entries) ? editionsData.entries : [];
        const first = isRecord(entries[0]) ? entries[0] : null;
        if (first) {
          const detail = normalizeOpenLibraryDoc({
            key: externalId,
            title: first.title ?? enriched.title,
            author_name: [enriched.author],
            subtitle: first.subtitle,
            publish_date: first.publish_date,
            publisher: first.publishers,
            isbn: [...((first.isbn_13 as unknown[]) ?? []), ...((first.isbn_10 as unknown[]) ?? [])],
            cover_i: Array.isArray(first.covers) ? first.covers[0] : undefined,
            language: first.languages,
            subject: enriched.categories,
          });
          if (detail) {
            return {
              ...enriched,
              isbn: enriched.isbn ?? detail.isbn,
              publisher: enriched.publisher ?? detail.publisher,
              publication_date: enriched.publication_date ?? detail.publication_date,
              cover_image_url: enriched.cover_image_url ?? detail.cover_image_url,
              subtitle: enriched.subtitle ?? detail.subtitle,
            };
          }
        }
        return enriched;
      }
    } catch {
      return null;
    }
    return null;
  },

  merge(chosen: CatalogEdition, fetched: CatalogEdition | null): CatalogEdition {
    if (!fetched) return chosen;
    return {
      ...chosen,
      title: fetched.title || chosen.title,
      subtitle: fetched.subtitle ?? chosen.subtitle,
      author: fetched.author || chosen.author,
      description: fetched.description ?? chosen.description,
      cover_image_url: fetched.cover_image_url ?? chosen.cover_image_url,
      isbn: fetched.isbn ?? chosen.isbn,
      publisher: fetched.publisher ?? chosen.publisher,
      publication_date: fetched.publication_date ?? chosen.publication_date,
      language: fetched.language ?? chosen.language,
      categories: fetched.categories.length > 0 ? fetched.categories : chosen.categories,
      source_url: fetched.source_url ?? chosen.source_url,
    };
  },
};
