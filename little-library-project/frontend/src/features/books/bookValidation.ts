import {
  READING_STATUSES,
  type BookInput,
  type FieldError,
  type ReadingStatus,
} from '../../types/book';

/**
 * Book validation rules. This module is pure TypeScript with no framework
 * imports: the add/edit form uses it in the browser and the Next.js API uses
 * it on the server. The FastAPI backend mirrors the same rules and messages
 * in `backend/app/schemas/book.py`.
 */

export const BOOK_LIMITS = {
  title: 300,
  subtitle: 300,
  author: 200,
  description: 5000,
  cover_image_url: 2048,
  publisher: 200,
  language: 64,
  genre: 120,
  source_provider: 32,
  source_id: 120,
  source_url: 2048,
} as const;

type TextField = keyof typeof BOOK_LIMITS;

const FIELD_LABELS: Record<TextField, string> = {
  title: 'title',
  subtitle: 'subtitle',
  author: 'author',
  description: 'description',
  cover_image_url: 'cover image address',
  publisher: 'publisher',
  language: 'language',
  genre: 'genre',
  source_provider: 'source provider',
  source_id: 'source identifier',
  source_url: 'source address',
};

export const VALIDATION_MESSAGES = {
  body: 'Expected a JSON object describing the book.',
  titleRequired: 'A title is required.',
  authorRequired: 'An author is required.',
  coverUrl: 'Enter a web address starting with http:// or https://, or upload an image instead.',
  isbn: 'An ISBN has 10 or 13 digits (hyphens and spaces are fine).',
  publicationDate: 'Use a year (1890), a year and month (1890-07) or a full date (1890-07-01).',
  readingStatus: 'Choose unread, reading or read.',
  sourceProvider: 'Choose google_books or open_library as the source provider.',
  categories: 'Categories must be a list of short text labels (at most 12).',
} as const;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: FieldError[] };

type RawRecord = Record<string, unknown>;

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

export function isReadingStatus(value: unknown): value is ReadingStatus {
  return typeof value === 'string' && (READING_STATUSES as readonly string[]).includes(value);
}

/** Strips hyphens and spaces; returns null when the result is not a 10 or 13 digit ISBN. */
export function normalizeIsbn(value: string): string | null {
  const compact = value.replace(/[\s-]+/g, '').toUpperCase();
  return /^(\d{9}[\dX]|\d{13})$/.test(compact) ? compact : null;
}

/** Accepts "YYYY", "YYYY-MM" or a real calendar date "YYYY-MM-DD". */
export function isValidPublicationDate(value: string): boolean {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  if (month === undefined) return true;
  const monthNumber = Number(month);
  if (monthNumber < 1 || monthNumber > 12) return false;
  if (day === undefined) return true;
  const dayNumber = Number(day);
  const yearNumber = Number(year);
  const isLeapYear = (yearNumber % 4 === 0 && yearNumber % 100 !== 0) || yearNumber % 400 === 0;
  const daysInMonth = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][monthNumber - 1];
  return dayNumber >= 1 && dayNumber <= daysInMonth;
}

/** Absolute http(s) addresses, or site-relative paths (used by uploaded covers). */
export function isValidCoverUrl(value: string): boolean {
  if (value.startsWith('/')) return !value.startsWith('//');
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function readText(
  data: RawRecord,
  field: TextField,
  errors: FieldError[],
  requiredMessage?: string,
): string | null {
  const value = data[field];
  if (isBlank(value)) {
    if (requiredMessage) errors.push({ field, message: requiredMessage });
    return null;
  }
  if (typeof value !== 'string') {
    errors.push({ field, message: `The ${FIELD_LABELS[field]} must be text.` });
    return null;
  }
  const text = value.trim();
  if (text.length > BOOK_LIMITS[field]) {
    errors.push({
      field,
      message: `The ${FIELD_LABELS[field]} must be ${BOOK_LIMITS[field]} characters or fewer.`,
    });
    return null;
  }
  return text;
}

function readParsed(
  data: RawRecord,
  field: 'isbn' | 'publication_date',
  errors: FieldError[],
  parse: (text: string) => string | null,
  message: string,
): string | null {
  const value = data[field];
  if (isBlank(value)) return null;
  const parsed = typeof value === 'string' ? parse(value.trim()) : null;
  if (parsed === null) errors.push({ field, message });
  return parsed;
}

/**
 * Validates and normalises a book payload: trims text, turns blank optional
 * fields into null, strips ISBN punctuation and defaults the status to unread.
 */
export function validateBookInput(raw: unknown): ValidationResult<BookInput> {
  if (!isRecord(raw)) {
    return { ok: false, errors: [{ field: 'body', message: VALIDATION_MESSAGES.body }] };
  }

  const errors: FieldError[] = [];
  const title = readText(raw, 'title', errors, VALIDATION_MESSAGES.titleRequired);
  const author = readText(raw, 'author', errors, VALIDATION_MESSAGES.authorRequired);
  const subtitle = readText(raw, 'subtitle', errors);
  const description = readText(raw, 'description', errors);
  const publisher = readText(raw, 'publisher', errors);
  const language = readText(raw, 'language', errors);
  const genre = readText(raw, 'genre', errors);
  const sourceProvider = readText(raw, 'source_provider', errors);
  const sourceId = readText(raw, 'source_id', errors);
  const sourceUrl = readText(raw, 'source_url', errors);

  if (sourceProvider !== null && !['google_books', 'open_library'].includes(sourceProvider)) {
    errors.push({ field: 'source_provider', message: VALIDATION_MESSAGES.sourceProvider });
  }

  const coverImageUrl = readText(raw, 'cover_image_url', errors);
  if (coverImageUrl !== null && !isValidCoverUrl(coverImageUrl)) {
    errors.push({ field: 'cover_image_url', message: VALIDATION_MESSAGES.coverUrl });
  }
  if (sourceUrl !== null && !isValidCoverUrl(sourceUrl)) {
    errors.push({ field: 'source_url', message: VALIDATION_MESSAGES.coverUrl });
  }

  let categories: string[] | null = null;
  if (!isBlank(raw.categories)) {
    if (!Array.isArray(raw.categories) || raw.categories.length > 12) {
      errors.push({ field: 'categories', message: VALIDATION_MESSAGES.categories });
    } else {
      const cleaned: string[] = [];
      let bad = false;
      for (const item of raw.categories) {
        if (typeof item !== 'string' || !item.trim() || item.trim().length > 120) {
          bad = true;
          break;
        }
        const label = item.trim();
        if (!cleaned.includes(label)) cleaned.push(label);
      }
      if (bad) errors.push({ field: 'categories', message: VALIDATION_MESSAGES.categories });
      else categories = cleaned.length > 0 ? cleaned : null;
    }
  }

  const isbn = readParsed(raw, 'isbn', errors, normalizeIsbn, VALIDATION_MESSAGES.isbn);
  const publicationDate = readParsed(
    raw,
    'publication_date',
    errors,
    (text) => (isValidPublicationDate(text) ? text : null),
    VALIDATION_MESSAGES.publicationDate,
  );

  let readingStatus: ReadingStatus = 'unread';
  if (!isBlank(raw.reading_status)) {
    if (isReadingStatus(raw.reading_status)) {
      readingStatus = raw.reading_status;
    } else {
      errors.push({ field: 'reading_status', message: VALIDATION_MESSAGES.readingStatus });
    }
  }

  if (errors.length > 0 || title === null || author === null) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      title,
      subtitle,
      author,
      description,
      cover_image_url: coverImageUrl,
      isbn,
      publisher,
      publication_date: publicationDate,
      language,
      genre,
      source_provider: sourceProvider,
      source_id: sourceId,
      source_url: sourceUrl,
      categories,
      reading_status: readingStatus,
    },
  };
}

/** Validates the body of a "change reading status" request. */
export function validateReadingStatusInput(raw: unknown): ValidationResult<ReadingStatus> {
  if (isRecord(raw) && isReadingStatus(raw.reading_status)) {
    return { ok: true, value: raw.reading_status };
  }
  return {
    ok: false,
    errors: [{ field: 'reading_status', message: VALIDATION_MESSAGES.readingStatus }],
  };
}
