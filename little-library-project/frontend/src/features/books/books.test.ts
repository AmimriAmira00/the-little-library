import { describe, expect, it } from 'vitest';
import type { Book } from '../../types/book';
import { isValidPublicationDate, normalizeIsbn, validateBookInput } from './bookValidation';
import { formatPublicationDate } from './formatters';
import { countBooks, groupBooksByStatus } from './shelves';
import { getSpineAppearance } from './spineStyle';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'b-1',
    title: 'Dracula',
    subtitle: null,
    author: 'Bram Stoker',
    description: null,
    cover_image_url: null,
    isbn: null,
    publisher: null,
    publication_date: null,
    language: null,
    genre: null,
    source_provider: null,
    source_id: null,
    source_url: null,
    categories: null,
    tags: [],
    current_page: null,
    total_pages: null,
    reading_percentage: null,
    reading_start_date: null,
    last_reading_date: null,
    completion_date: null,
    stamps: [],
    reading_status: 'unread',
    created_at: '2025-01-01T10:00:00.000Z',
    updated_at: '2025-01-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('book validation', () => {
  it('requires a title and an author', () => {
    const result = validateBookInput({ title: '  ', author: '' });
    expect(result).toEqual({
      ok: false,
      errors: [
        { field: 'title', message: 'A title is required.' },
        { field: 'author', message: 'An author is required.' },
      ],
    });
  });

  it('trims text, empties blank fields and defaults the shelf to unread', () => {
    const result = validateBookInput({ title: ' Dracula ', author: ' Bram Stoker ', genre: '   ', isbn: '' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      title: 'Dracula',
      author: 'Bram Stoker',
      genre: null,
      isbn: null,
      reading_status: 'unread',
    });
  });

  it('normalises ISBNs and rejects impossible ones', () => {
    expect(normalizeIsbn('978-0-14-143984-6')).toBe('9780141439846');
    expect(normalizeIsbn('0 14 143984 x')).toBe('014143984X');
    expect(normalizeIsbn('12345')).toBeNull();
  });

  it('accepts partial publication dates but not impossible ones', () => {
    expect(isValidPublicationDate('1897')).toBe(true);
    expect(isValidPublicationDate('1897-05')).toBe(true);
    expect(isValidPublicationDate('1897-05-26')).toBe(true);
    expect(isValidPublicationDate('1897-13')).toBe(false);
    expect(isValidPublicationDate('1897-02-30')).toBe(false);
    expect(isValidPublicationDate('May 1897')).toBe(false);
  });

  it('reports every invalid field with a helpful message', () => {
    const result = validateBookInput({
      title: 'Dracula',
      author: 'Bram Stoker',
      isbn: 'abc',
      publication_date: 'last year',
      cover_image_url: 'not a url',
      reading_status: 'lost',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((error) => error.field)).toEqual([
      'cover_image_url',
      'isbn',
      'publication_date',
      'reading_status',
    ]);
    expect(result.errors.every((error) => error.message.length > 10)).toBe(true);
  });
});

describe('shelf placement', () => {
  const books = [
    makeBook({ id: 'a', reading_status: 'read' }),
    makeBook({ id: 'b', reading_status: 'unread' }),
    makeBook({ id: 'c', reading_status: 'reading' }),
    makeBook({ id: 'd', reading_status: 'read' }),
  ];

  it('puts every book on the shelf for its reading status, keeping their order', () => {
    const grouped = groupBooksByStatus(books);
    expect(grouped.unread.map((book) => book.id)).toEqual(['b']);
    expect(grouped.reading.map((book) => book.id)).toEqual(['c']);
    expect(grouped.read.map((book) => book.id)).toEqual(['a', 'd']);
  });

  it('counts the collection for the overview', () => {
    expect(countBooks(books)).toEqual({ total: 4, unread: 1, reading: 1, read: 2, abandoned: 0 });
  });
});

describe('spine appearance', () => {
  it('is stable for a given book', () => {
    const book = makeBook({ id: '3f1c9a52-7d4e-4a8b-9c1d-2e5f6a7b8c9d' });
    expect(getSpineAppearance(book)).toEqual(getSpineAppearance(book));
  });

  it('letters short titles in full', () => {
    const appearance = getSpineAppearance(makeBook({ title: 'Dracula' }));
    expect(appearance.displayTitle).toBe('Dracula');
    expect(appearance.isTitleShortened).toBe(false);
    expect(appearance.titleLines).toBe(1);
  });

  it('gives long titles a thicker spine and two lines', () => {
    const appearance = getSpineAppearance(makeBook({ title: 'The Picture of Dorian Gray' }));
    expect(appearance.displayTitle).toBe('The Picture of Dorian Gray');
    expect(appearance.titleLines).toBe(2);
    expect(appearance.width).toBeGreaterThanOrEqual(46);
  });

  it('falls back to a shortened title when it cannot fit on any spine', () => {
    const withSubtitle = getSpineAppearance(
      makeBook({ title: 'Frankenstein: Or, the Modern Prometheus, with Annotations and Essays' }),
    );
    expect(withSubtitle.displayTitle).toBe('Frankenstein');
    expect(withSubtitle.isTitleShortened).toBe(true);

    const veryLong = getSpineAppearance(
      makeBook({ title: 'The Strange Case of Dr Jekyll and Mr Hyde and Other Tales of Terror' }),
    );
    expect(veryLong.isTitleShortened).toBe(true);
    expect(veryLong.displayTitle.endsWith('…')).toBe(true);
    expect(veryLong.displayTitle.length).toBeLessThanOrEqual(32);
  });

  it('keeps every spine within the height a shelf allows', () => {
    for (let index = 0; index < 200; index += 1) {
      const appearance = getSpineAppearance(makeBook({ id: `book-${index}`, title: 'x'.repeat(1 + (index % 60)) }));
      expect(appearance.heightScale).toBeGreaterThanOrEqual(0.76);
      expect(appearance.heightScale).toBeLessThanOrEqual(1);
    }
  });
});

describe('formatting', () => {
  it('formats partial publication dates', () => {
    expect(formatPublicationDate('1897')).toBe('1897');
    expect(formatPublicationDate('1897-05')).toBe('May 1897');
    expect(formatPublicationDate('1897-05-26')).toBe('26 May 1897');
    expect(formatPublicationDate(null)).toBeNull();
  });
});
