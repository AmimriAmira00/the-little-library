/** Wire contracts for Version 4: vocabulary, reading events and statistics. */

import type { ReadingStatus, StampStyle, StampType } from './book';

export interface CategoryOption {
  id: string;
  name: string;
  is_preset: boolean;
  created_at: string;
}

export interface TagOption {
  id: string;
  name: string;
  created_at: string;
}

export interface CategoryListResponse {
  items: CategoryOption[];
  total: number;
}

export interface TagListResponse {
  items: TagOption[];
  total: number;
}

export const BOOK_SORT_FIELDS = [
  'title',
  'author',
  'created_at',
  'publication_date',
  'reading_status',
  'updated_at',
] as const;
export type BookSortField = (typeof BOOK_SORT_FIELDS)[number];
export type SortDirection = 'asc' | 'desc';

export const READING_EVENT_TYPES = [
  'added',
  'status_changed',
  'reading_started',
  'progress_updated',
  'completed',
  'abandoned',
  'stamp_added',
] as const;
export type ReadingEventType = (typeof READING_EVENT_TYPES)[number];

/** A recorded action — never inferred or fabricated. */
export interface ReadingEvent {
  id: string;
  book_id: string;
  book_title: string;
  book_author: string;
  event_type: ReadingEventType;
  from_status: ReadingStatus | null;
  to_status: ReadingStatus | null;
  detail: string | null;
  /** ISO calendar date (YYYY-MM-DD) on which the event occurred. */
  event_date: string;
  created_at: string;
}

export interface ReadingHistoryResponse {
  items: ReadingEvent[];
  total: number;
  summary: {
    books_added: number;
    status_changes: number;
    progress_updates: number;
    completed_events: number;
    abandoned_events: number;
  };
}

export interface ProgressInput {
  current_page?: number | null;
  total_pages?: number | null;
  reading_percentage?: number | null;
  reading_start_date?: string | null;
  last_reading_date?: string | null;
  completion_date?: string | null;
}

export interface StampInput {
  stamp_type: StampType;
  label?: string;
  stamp_date?: string | null;
  style?: StampStyle;
}

export interface MonthBucket {
  /** "YYYY-MM". */
  month: string;
  count: number;
}

export interface NamedBucket {
  name: string;
  count: number;
}

export interface RecentBook {
  id: string;
  title: string;
  author: string;
  reading_status: ReadingStatus;
  created_at: string;
}

export interface LibraryStats {
  total_books: number;
  read_books: number;
  unread_books: number;
  reading_books: number;
  abandoned_books: number;
  /** Books with an explicit completion date, grouped by month. */
  completed_over_time: MonthBucket[];
  /** All recorded reading events, grouped by month. */
  activity_over_time: MonthBucket[];
  /** Books added to the collection, grouped by month. */
  added_over_time: MonthBucket[];
  genre_distribution: NamedBucket[];
  category_distribution: NamedBucket[];
  tag_distribution: NamedBucket[];
  recently_added: RecentBook[];
  books_with_start_date: number;
  books_with_completion_date: number;
  reading_start_dates: Array<{ id: string; title: string; reading_start_date: string; completion_date: string | null }>;
  completion_dates: Array<{ id: string; title: string; completion_date: string }>;
}
