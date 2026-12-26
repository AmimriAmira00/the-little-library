/**
 * Pure normalisation of Google Books and Open Library payloads.
 * Mirrors backend/app/services/catalog_providers.py so both API
 * implementations expose the same catalogue contract. Missing fields stay null.
 */

import { normalizeIsbn } from '@frontend/features/books/bookValidation';
import type { CatalogEdition, CatalogProvider } from '@frontend/types/catalog';

const MONTH_NAMES: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  january: '01', february: '02', march: '03', april: '04', june: '06',
  july: '07', august: '08', september: '09', october: '10',
  november: '11', december: '12',
};

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English', eng: 'English', fr: 'French', fre: 'French', fra: 'French',
  de: 'German', ger: 'German', deu: 'German', es: 'Spanish', spa: 'Spanish',
  it: 'Italian', ita: 'Italian', pt: 'Portuguese', por: 'Portuguese',
  nl: 'Dutch', dut: 'Dutch', nld: 'Dutch', ru: 'Russian', rus: 'Russian',
  ja: 'Japanese', jpn: 'Japanese', zh: 'Chinese', chi: 'Chinese', zho: 'Chinese',
  sv: 'Swedish', swe: 'Swedish', no: 'Norwegian', nor: 'Norwegian',
  da: 'Danish', dan: 'Danish', fi: 'Finnish', fin: 'Finnish',
  pl: 'Polish', pol: 'Polish', cs: 'Czech', ces: 'Czech',
  el: 'Greek', gre: 'Greek', ell: 'Greek', la: 'Latin', lat: 'Latin',
  ar: 'Arabic', ara: 'Arabic', he: 'Hebrew', heb: 'Hebrew',
  tr: 'Turkish', tur: 'Turkish', ko: 'Korean', kor: 'Korean',
};

type Raw = Record<string, unknown>;

function record(value: unknown): Raw | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : null;
}

function decodeHtml(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

export function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const withBlocks = value.replace(/<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|section)\b[^>]*>/gi, ' ');
  const text = decodeHtml(withBlocks.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength - 1).trimEnd();
  return cut.length > maxLength / 2 ? `${cut}…` : text.slice(0, maxLength);
}

export function identityKey(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizePublicationDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const direct = /(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(value);
  if (direct) {
    const [, year, month, day] = direct;
    const monthOk = month === undefined || (Number(month) >= 1 && Number(month) <= 12);
    const dayOk = day === undefined || (month !== undefined && Number(day) >= 1 && Number(day) <= 31);
    if (monthOk && dayOk && month !== undefined) {
      return day === undefined ? `${year}-${month}` : `${year}-${month}-${day}`;
    }
  }
  const year = /\b(1\d{3}|20\d{2})\b/.exec(value)?.[1];
  if (!year) return null;
  const lower = value.toLowerCase();
  for (const [name, month] of Object.entries(MONTH_NAMES)) {
    if (new RegExp(`\\b${name}\\b`).test(lower)) return `${year}-${month}`;
  }
  return year;
}

export function normalizeLanguage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toLowerCase();
  if (!code) return null;
  return LANGUAGE_NAMES[code] ?? value.trim();
}

export function normalizeCoverUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/^http:\/\//, 'https://');
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return text.slice(0, 2048);
  } catch {
    return null;
  }
}

function firstText(values: unknown, maxLength: number): string | null {
  if (!Array.isArray(values)) return null;
  for (const item of values) {
    const text = cleanText(item, maxLength);
    if (text) return text;
  }
  return null;
}

export function normalizeGoogleVolume(item: unknown): CatalogEdition | null {
  const raw = record(item);
  const info = record(raw?.volumeInfo);
  const externalId = typeof raw?.id === 'string' ? raw.id.trim() : '';
  const title = cleanText(info?.title, 300);
  const author = firstText(info?.authors, 200);
  if (!externalId || !title || !author) return null;

  const identifiers = Array.isArray(info?.industryIdentifiers) ? info.industryIdentifiers : [];
  const isbns = identifiers
    .map((entry) => normalizeIsbn(String(typeof entry === 'string' ? entry : (record(entry)?.identifier ?? ''))))
    .filter((value): value is string => value !== null);
  const isbn = isbns.find((value) => value.length === 13) ?? isbns[0] ?? null;

  const links = record(info?.imageLinks) ?? {};
  const cover = normalizeCoverUrl(links.large ?? links.medium ?? links.thumbnail ?? links.smallThumbnail);
  const categories = Array.isArray(info?.categories)
    ? info.categories.map((value) => cleanText(value, 120)).filter((value): value is string => value !== null)
    : [];

  return {
    provider: 'google_books',
    external_id: externalId.slice(0, 120),
    title,
    subtitle: cleanText(info?.subtitle, 300),
    author,
    description: cleanText(info?.description, 5000),
    cover_image_url: cover,
    isbn,
    publisher: cleanText(info?.publisher, 200),
    publication_date: normalizePublicationDate(info?.publishedDate),
    language: normalizeLanguage(info?.language),
    categories,
    source_url: normalizeCoverUrl(raw?.infoLink ?? info?.previewLink),
    already_in_library: false,
    existing_book_id: null,
  };
}

export function normalizeOpenLibraryDoc(doc: unknown): CatalogEdition | null {
  const raw = record(doc);
  const key = typeof raw?.key === 'string' ? raw.key.trim() : '';
  const title = cleanText(raw?.title, 300);
  const author = firstText(raw?.author_name, 200);
  if (!key || !title || !author) return null;

  const isbns = Array.isArray(raw?.isbn)
    ? raw.isbn.map((value) => normalizeIsbn(String(value))).filter((value): value is string => value !== null)
    : [];
  const coverId = raw?.cover_i;
  const cover =
    typeof coverId === 'number' || (typeof coverId === 'string' && /^\d+$/.test(coverId))
      ? normalizeCoverUrl(`https://covers.openlibrary.org/b/id/${coverId}-L.jpg`)
      : null;
  const publishDate = Array.isArray(raw?.publish_date) ? firstText(raw.publish_date, 60) : null;
  const subjects = Array.isArray(raw?.subject)
    ? raw.subject.map((value) => cleanText(value, 120)).filter((value): value is string => value !== null)
    : [];

  return {
    provider: 'open_library',
    external_id: key.slice(0, 120),
    title,
    subtitle: cleanText(raw?.subtitle, 300),
    author,
    description: null,
    cover_image_url: cover,
    isbn: isbns.find((value) => value.length === 13) ?? isbns[0] ?? null,
    publisher: firstText(raw?.publisher, 200),
    publication_date: normalizePublicationDate(publishDate ?? raw?.first_publish_year),
    language: normalizeLanguage(firstText(raw?.language, 32)),
    categories: subjects.slice(0, 12),
    source_url: normalizeCoverUrl(`https://openlibrary.org${key}`),
    already_in_library: false,
    existing_book_id: null,
  };
}

export function enrichOpenLibraryWork(work: unknown, edition: CatalogEdition): CatalogEdition {
  const raw = record(work) ?? {};
  const description = record(raw.description)?.value ?? raw.description;
  return {
    ...edition,
    description: edition.description ?? cleanText(description, 5000),
    subtitle: edition.subtitle ?? cleanText(raw.subtitle, 300),
  };
}

function identity(edition: CatalogEdition): string {
  if (edition.isbn) return `isbn:${edition.isbn}`;
  const year = (edition.publication_date ?? '').slice(0, 4);
  return `work:${identityKey(edition.title)}|${identityKey(edition.author)}|${year}`;
}

function completeness(edition: CatalogEdition): number {
  return (
    [edition.cover_image_url, edition.description, edition.isbn, edition.publisher, edition.publication_date, edition.language]
      .filter(Boolean).length + edition.categories.length
  );
}

/** Collapse identical results across providers without hiding distinct editions. */
export function dedupeEditions(editions: CatalogEdition[]): CatalogEdition[] {
  const best = new Map<string, CatalogEdition>();
  const order: string[] = [];
  for (const edition of editions) {
    const key = identity(edition);
    const workPrefix = `work:${identityKey(edition.title)}|${identityKey(edition.author)}`;
    let match: string | undefined;
    if (key.startsWith('isbn:')) {
      for (const existingKey of best.keys()) {
        if (existingKey.startsWith(workPrefix)) {
          match = existingKey;
          break;
        }
      }
    }
    const chosenKey = match ?? key;
    const current = best.get(chosenKey);
    if (!current) {
      best.set(chosenKey, edition);
      order.push(chosenKey);
    } else if (completeness(edition) > completeness(current)) {
      best.set(chosenKey, edition);
    }
  }
  return order.map((key) => best.get(key)!);
}

/** Validates and normalises an edition supplied by the client for import. */
export function validateCatalogEdition(raw: unknown): CatalogEdition | null {
  const data = record(raw);
  if (!data) return null;
  const provider = data.provider;
  const externalId = typeof data.external_id === 'string' ? data.external_id.trim().slice(0, 120) : '';
  const title = cleanText(data.title, 300);
  const author = cleanText(data.author, 200);
  if ((provider !== 'google_books' && provider !== 'open_library') || !externalId || !title || !author) {
    return null;
  }
  const isbns = Array.isArray(data.isbn)
    ? data.isbn.map((value) => normalizeIsbn(String(value))).filter((value): value is string => value !== null)
    : [normalizeIsbn(String(data.isbn ?? ''))].filter((value): value is string => value !== null);
  const categories = Array.isArray(data.categories)
    ? data.categories.map((value) => cleanText(value, 120)).filter((value): value is string => value !== null).slice(0, 12)
    : [];
  return {
    provider,
    external_id: externalId,
    title,
    subtitle: cleanText(data.subtitle, 300),
    author,
    description: cleanText(data.description, 5000),
    cover_image_url: normalizeCoverUrl(data.cover_image_url),
    isbn: isbns.find((value) => value.length === 13) ?? isbns[0] ?? null,
    publisher: cleanText(data.publisher, 200),
    publication_date: normalizePublicationDate(data.publication_date),
    language: normalizeLanguage(data.language),
    categories,
    source_url: normalizeCoverUrl(data.source_url),
    already_in_library: data.already_in_library === true,
    existing_book_id: typeof data.existing_book_id === 'string' ? data.existing_book_id : null,
  };
}

export function providerFailureMessage(provider: CatalogProvider, error: unknown): string {
  const name = provider === 'google_books' ? 'Google Books' : 'Open Library';
  const status = typeof error === 'object' && error !== null && 'status' in error ? (error as { status: unknown }).status : null;
  if (status === 429) return `${name} is limiting requests right now. Please try again shortly.`;
  if (typeof status === 'number' && status >= 500) return `${name} is having trouble answering right now.`;
  if (error instanceof Error && /timeout|timed out/i.test(error.message)) return `${name} took too long to answer.`;
  return `${name} could not be reached.`;
}
