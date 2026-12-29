/**
 * The wire contract shared by the UI and both API implementations
 * (the FastAPI backend and the Next.js route handlers).
 * Field names are snake_case because that is what travels over HTTP.
 */

export const READING_STATUSES = ['unread', 'reading', 'read', 'abandoned'] as const;

export type ReadingStatus = (typeof READING_STATUSES)[number];

export const STAMP_TYPES = ['added', 'finished', 'favourite', 'important', 'abandoned', 'custom'] as const;
export type StampType = (typeof STAMP_TYPES)[number];

export const STAMP_STYLES = ['wax', 'ink', 'ribbon'] as const;
export type StampStyle = (typeof STAMP_STYLES)[number];

/** A decorative label or seal on a book. Dates are only shown when recorded. */
export interface BookStamp {
  id: string;
  book_id: string;
  stamp_type: StampType;
  label: string;
  /** ISO date (YYYY-MM-DD), or null when no date is known. */
  stamp_date: string | null;
  style: StampStyle;
  created_at: string;
}

export interface Book {
  id: string;
  title: string;
  subtitle: string | null;
  author: string;
  description: string | null;
  cover_image_url: string | null;
  isbn: string | null;
  publisher: string | null;
  /** ISO 8601, possibly partial: "1890", "1890-07" or "1890-07-01". */
  publication_date: string | null;
  language: string | null;
  genre: string | null;
  /** Provider of the edition imported through the librarian ("google_books" | "open_library"). */
  source_provider: string | null;
  source_id: string | null;
  source_url: string | null;
  /** Multiple editable categories (preset or custom). Also seeded from imported provider categories. */
  categories: string[] | null;
  /** Reusable tags from the collection's tag vocabulary. */
  tags: string[];
  reading_status: ReadingStatus;
  /** Optional reading progress; all fields may be null (e.g. books without pages). */
  current_page: number | null;
  total_pages: number | null;
  reading_percentage: number | null;
  /** ISO calendar date (YYYY-MM-DD), only when recorded explicitly. */
  reading_start_date: string | null;
  last_reading_date: string | null;
  completion_date: string | null;
  stamps: BookStamp[];
  created_at: string;
  updated_at: string;
  /** Server-side optimistic-concurrency revision (used for offline sync conflicts). */
  revision?: number;
}

/** Everything a client may set on a book. */
export type BookInput = Omit<Book, 'id' | 'stamps' | 'created_at' | 'updated_at'>;

export interface BookListResponse {
  items: Book[];
  total: number;
}

export interface FieldError {
  field: string;
  message: string;
}

/** Error body returned by every non-2xx API response. */
export interface ApiErrorBody {
  detail: string;
  errors?: FieldError[];
}

export interface CoverUploadResponse {
  url: string;
}
