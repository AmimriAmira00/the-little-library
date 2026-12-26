/**
 * The wire contract shared by the UI and both API implementations
 * (the FastAPI backend and the Next.js route handlers).
 * Field names are snake_case because that is what travels over HTTP.
 */

export const READING_STATUSES = ['unread', 'reading', 'read'] as const;

export type ReadingStatus = (typeof READING_STATUSES)[number];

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
  categories: string[] | null;
  reading_status: ReadingStatus;
  created_at: string;
  updated_at: string;
}

/** Everything a client may set on a book. */
export type BookInput = Omit<Book, 'id' | 'created_at' | 'updated_at'>;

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
