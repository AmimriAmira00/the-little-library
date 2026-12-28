import {
  READING_STATUSES,
  STAMP_STYLES,
  STAMP_TYPES,
  type BookInput,
  type FieldError,
  type ReadingStatus,
  type StampStyle,
  type StampType,
} from '../../types/book';
import type { BookSortField, ProgressInput, SortDirection, StampInput } from '../../types/reading';

/**
 * Book validation rules. This module is pure TypeScript with no framework
 * imports: the add/edit form uses it in the browser and the Next.js API uses
 * it on the server. The FastAPI backend mirrors the same rules and messages
 * in `backend/app/schemas/book.py` and `backend/app/core/reading_validation.py`.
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
  category: 80,
  tag: 60,
  stamp_label: 80,
  max_categories: 12,
  max_tags: 20,
} as const;

type TextField = Exclude<keyof typeof BOOK_LIMITS, 'category' | 'tag' | 'stamp_label' | 'max_categories' | 'max_tags'>;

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
  calendarDate: 'Use a real calendar date in YYYY-MM-DD format.',
  readingStatus: 'Choose unread, reading, read or abandoned.',
  sourceProvider: 'Choose google_books or open_library as the source provider.',
  categories: 'Categories must be a list of short text labels (at most 12).',
  tags: 'Tags must be a list of short text labels (at most 20).',
  categoryName: 'Enter a category name of 80 characters or fewer.',
  tagName: 'Enter a tag name of 60 characters or fewer.',
  currentPage: 'The current page must be a whole number of 0 or more.',
  totalPages: 'The total pages must be a whole number of 1 or more.',
  pageOrder: 'The current page cannot be greater than the total pages.',
  percentage: 'Reading percentage must be a whole number between 0 and 100.',
  stampType: 'Choose one of the available stamp types.',
  stampStyle: 'Choose wax, ink or ribbon for the stamp style.',
  stampLabel: 'A stamp label must be 80 characters or fewer.',
  sort: 'Choose a supported sort field.',
  direction: 'Choose asc or desc for the sort direction.',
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

/** Accepts only a full, real calendar date (YYYY-MM-DD). */
export function isValidCalendarDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && isValidPublicationDate(value);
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

function readLabelList(
  value: unknown,
  field: 'categories' | 'tags',
  maxLength: number,
  maxCount: number,
  errors: FieldError[],
): string[] | null {
  if (isBlank(value)) return null;
  const message = VALIDATION_MESSAGES[field];
  if (!Array.isArray(value) || value.length > maxCount) {
    errors.push({ field, message });
    return null;
  }
  const cleaned: string[] = [];
  let bad = false;
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim() || item.trim().length > maxLength) {
      bad = true;
      break;
    }
    const label = item.trim();
    const key = label.toLocaleLowerCase();
    if (!cleaned.some((existing) => existing.toLocaleLowerCase() === key)) cleaned.push(label);
  }
  if (bad || cleaned.length > maxCount) {
    errors.push({ field, message });
    return null;
  }
  return cleaned.length > 0 ? cleaned : null;
}

function readOptionalInt(
  data: RawRecord,
  field: 'current_page' | 'total_pages' | 'reading_percentage',
  errors: FieldError[],
  message: string,
  min: number,
  max?: number,
): number | null {
  const value = data[field];
  if (isBlank(value)) return null;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    (max !== undefined && value > max)
  ) {
    errors.push({ field, message });
    return null;
  }
  return value;
}

function readOptionalDate(
  data: RawRecord,
  field: 'reading_start_date' | 'last_reading_date' | 'completion_date' | 'stamp_date',
  errors: FieldError[],
): string | null {
  const value = data[field];
  if (isBlank(value)) return null;
  const text = typeof value === 'string' ? value.trim() : '';
  if (!isValidCalendarDate(text)) {
    errors.push({ field, message: VALIDATION_MESSAGES.calendarDate });
    return null;
  }
  return text;
}

/** Derives a percentage from page numbers only when no explicit percentage was given. */
export function deriveReadingPercentage(
  currentPage: number | null | undefined,
  totalPages: number | null | undefined,
  explicit: number | null | undefined,
): number | null {
  if (explicit !== undefined && explicit !== null) return explicit;
  if (currentPage !== null && currentPage !== undefined && totalPageCount(totalPages)) {
    return Math.min(100, Math.round((currentPage / (totalPages as number)) * 100));
  }
  return null;
}

function totalPageCount(totalPages: number | null | undefined): boolean {
  return typeof totalPages === 'number' && totalPages > 0;
}

/** Validates reading progress fields and derives reading_percentage when appropriate. */
export function validateProgressInput(raw: unknown): ValidationResult<Required<ProgressInput>> {
  if (!isRecord(raw)) {
    return { ok: false, errors: [{ field: 'body', message: VALIDATION_MESSAGES.body }] };
  }
  const errors: FieldError[] = [];
  const currentPage = readOptionalInt(raw, 'current_page', errors, VALIDATION_MESSAGES.currentPage, 0);
  const totalPages = readOptionalInt(raw, 'total_pages', errors, VALIDATION_MESSAGES.totalPages, 1);
  if (currentPage !== null && totalPages !== null && currentPage > totalPages) {
    errors.push({ field: 'current_page', message: VALIDATION_MESSAGES.pageOrder });
  }
  const percentage = readOptionalInt(raw, 'reading_percentage', errors, VALIDATION_MESSAGES.percentage, 0, 100);
  const readingStartDate = readOptionalDate(raw, 'reading_start_date', errors);
  const lastReadingDate = readOptionalDate(raw, 'last_reading_date', errors);
  const completionDate = readOptionalDate(raw, 'completion_date', errors);
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      current_page: currentPage,
      total_pages: totalPages,
      reading_percentage: deriveReadingPercentage(currentPage, totalPages, percentage),
      reading_start_date: readingStartDate,
      last_reading_date: lastReadingDate,
      completion_date: completionDate,
    },
  };
}

/** Validates a decorative book stamp. */
export function validateStampInput(raw: unknown): ValidationResult<StampInput> {
  if (!isRecord(raw)) {
    return { ok: false, errors: [{ field: 'body', message: VALIDATION_MESSAGES.body }] };
  }
  const errors: FieldError[] = [];
  const stampType = STAMP_TYPES.includes(raw.stamp_type as StampType) ? (raw.stamp_type as StampType) : null;
  if (!stampType) errors.push({ field: 'stamp_type', message: VALIDATION_MESSAGES.stampType });
  const style = isBlank(raw.style) ? 'wax' : raw.style;
  if (!STAMP_STYLES.includes(style as StampStyle)) {
    errors.push({ field: 'style', message: VALIDATION_MESSAGES.stampStyle });
  }
  let label: string | undefined;
  if (!isBlank(raw.label)) {
    if (typeof raw.label !== 'string' || raw.label.trim().length > BOOK_LIMITS.stamp_label) {
      errors.push({ field: 'label', message: VALIDATION_MESSAGES.stampLabel });
    } else {
      label = raw.label.trim();
    }
  }
  const stampDate = readOptionalDate(raw, 'stamp_date', errors);
  if (errors.length || !stampType) return { ok: false, errors };
  return {
    ok: true,
    value: {
      stamp_type: stampType,
      label: label ?? stampType.charAt(0).toUpperCase() + stampType.slice(1),
      stamp_date: stampDate,
      style: style as StampStyle,
    },
  };
}

/** Validates a label name for the category or tag vocabulary. */
export function validateLabelName(raw: unknown, kind: 'category' | 'tag'): ValidationResult<string> {
  if (!isRecord(raw) || typeof raw.name !== 'string' || !raw.name.trim()) {
    return {
      ok: false,
      errors: [{ field: 'name', message: kind === 'category' ? VALIDATION_MESSAGES.categoryName : VALIDATION_MESSAGES.tagName }],
    };
  }
  const name = raw.name.trim();
  const limit = kind === 'category' ? BOOK_LIMITS.category : BOOK_LIMITS.tag;
  if (name.length > limit) {
    return {
      ok: false,
      errors: [{ field: 'name', message: kind === 'category' ? VALIDATION_MESSAGES.categoryName : VALIDATION_MESSAGES.tagName }],
    };
  }
  return { ok: true, value: name };
}

const SORT_FIELDS: readonly BookSortField[] = ['title', 'author', 'created_at', 'publication_date', 'reading_status', 'updated_at'];

/** Validates the collection search/sort query string. */
export function validateBookQuery(params: {
  q?: unknown;
  tag?: unknown;
  category?: unknown;
  status?: unknown;
  sort?: unknown;
  direction?: unknown;
}): ValidationResult<{
  q: string;
  tag: string | null;
  category: string | null;
  status: ReadingStatus | null;
  sort: BookSortField;
  direction: SortDirection;
}> {
  const errors: FieldError[] = [];
  let status: ReadingStatus | null = null;
  if (!isBlank(params.status)) {
    if (isReadingStatus(params.status)) status = params.status;
    else errors.push({ field: 'status', message: VALIDATION_MESSAGES.readingStatus });
  }
  let sort: BookSortField = 'created_at';
  if (!isBlank(params.sort)) {
    if (typeof params.sort === 'string' && SORT_FIELDS.includes(params.sort as BookSortField)) {
      sort = params.sort as BookSortField;
    } else {
      errors.push({ field: 'sort', message: VALIDATION_MESSAGES.sort });
    }
  }
  let direction: SortDirection = sort === 'title' || sort === 'author' ? 'asc' : 'desc';
  if (!isBlank(params.direction)) {
    if (params.direction === 'asc' || params.direction === 'desc') direction = params.direction;
    else errors.push({ field: 'direction', message: VALIDATION_MESSAGES.direction });
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      q: typeof params.q === 'string' ? params.q.trim() : '',
      tag: typeof params.tag === 'string' && params.tag.trim() ? params.tag.trim() : null,
      category: typeof params.category === 'string' && params.category.trim() ? params.category.trim() : null,
      status,
      sort,
      direction,
    },
  };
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

  const categories = readLabelList(
    raw.categories,
    'categories',
    120,
    BOOK_LIMITS.max_categories,
    errors,
  );
  const tags = readLabelList(raw.tags, 'tags', BOOK_LIMITS.tag, BOOK_LIMITS.max_tags, errors) ?? [];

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

  const currentPage = readOptionalInt(raw, 'current_page', errors, VALIDATION_MESSAGES.currentPage, 0);
  const totalPages = readOptionalInt(raw, 'total_pages', errors, VALIDATION_MESSAGES.totalPages, 1);
  if (currentPage !== null && totalPages !== null && currentPage > totalPages) {
    errors.push({ field: 'current_page', message: VALIDATION_MESSAGES.pageOrder });
  }
  const percentage = readOptionalInt(raw, 'reading_percentage', errors, VALIDATION_MESSAGES.percentage, 0, 100);
  const readingStartDate = readOptionalDate(raw, 'reading_start_date', errors);
  const lastReadingDate = readOptionalDate(raw, 'last_reading_date', errors);
  const completionDate = readOptionalDate(raw, 'completion_date', errors);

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
      tags,
      reading_status: readingStatus,
      current_page: currentPage,
      total_pages: totalPages,
      reading_percentage: deriveReadingPercentage(currentPage, totalPages, percentage),
      reading_start_date: readingStartDate,
      last_reading_date: lastReadingDate,
      completion_date: completionDate,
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
