import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Database schema used by the Next.js host (Drizzle).
 * `backend/app/models` + the Alembic migration define the same two tables for
 * the FastAPI backend; keep them in step when either changes.
 *
 * Design notes for later versions:
 * - UUID keys so notebook entries, attachments, tags and reading history can
 *   reference books, and so ids can be created offline and synchronised.
 * - `reading_status` is text plus a CHECK constraint (not a PG enum) so new
 *   statuses only need a constraint change.
 * - `publication_date` is a partial ISO date string ("1890", "1890-07",
 *   "1890-07-01") because that is what bibliographic sources actually provide.
 */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const books = pgTable(
  'books',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title', { length: 300 }).notNull(),
    subtitle: varchar('subtitle', { length: 300 }),
    author: varchar('author', { length: 200 }).notNull(),
    description: text('description'),
    coverImageUrl: varchar('cover_image_url', { length: 2048 }),
    isbn: varchar('isbn', { length: 13 }),
    publisher: varchar('publisher', { length: 200 }),
    publicationDate: varchar('publication_date', { length: 10 }),
    language: varchar('language', { length: 64 }),
    genre: varchar('genre', { length: 120 }),
    readingStatus: varchar('reading_status', { length: 16 }).notNull().default('unread'),
    sourceProvider: varchar('source_provider', { length: 32 }),
    sourceId: varchar('source_id', { length: 120 }),
    sourceUrl: varchar('source_url', { length: 2048 }),
    categories: jsonb('categories').$type<string[] | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('ck_books_reading_status_valid', sql`${table.readingStatus} in ('unread', 'reading', 'read')`),
    check('ck_books_title_not_blank', sql`char_length(btrim(${table.title})) > 0`),
    check('ck_books_author_not_blank', sql`char_length(btrim(${table.author})) > 0`),
    index('ix_books_reading_status').on(table.readingStatus),
    uniqueIndex('uq_books_source_identity')
      .on(table.sourceProvider, table.sourceId)
      .where(sql`${table.sourceProvider} is not null and ${table.sourceId} is not null`),
  ],
);

/** Uploaded cover images. Stored in PostgreSQL so they persist with the catalogue. */
export const coverImages = pgTable('cover_images', {
  id: uuid('id').primaryKey().defaultRandom(),
  contentType: varchar('content_type', { length: 64 }).notNull(),
  byteSize: integer('byte_size').notNull(),
  data: bytea('data').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Personal notebook entries: one journal per book. */
export const notebookEntries = pgTable(
  'notebook_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    content: text('content'),
    entryType: varchar('entry_type', { length: 24 }).notNull().default('note'),
    language: varchar('language', { length: 64 }),
    category: varchar('category', { length: 80 }),
    tags: jsonb('tags').$type<string[] | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'ck_notebook_entry_type',
      sql`${table.entryType} in ('note', 'quote', 'idea', 'code', 'image', 'attachment')`,
    ),
    check('ck_notebook_entry_title_not_blank', sql`char_length(btrim(${table.title})) > 0`),
    index('ix_notebook_entries_book_id').on(table.bookId),
    index('ix_notebook_entries_book_type').on(table.bookId, table.entryType),
  ],
);

/** Original uploaded files belonging to notebook entries. */
export const notebookAttachments = pgTable(
  'notebook_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => notebookEntries.id, { onDelete: 'cascade' }),
    bookId: uuid('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    filename: varchar('filename', { length: 255 }).notNull(),
    contentType: varchar('content_type', { length: 100 }).notNull(),
    byteSize: integer('byte_size').notNull(),
    /** Path relative to the configured storage root, managed by AttachmentStorage. */
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_notebook_attachments_entry_id').on(table.entryId),
    index('ix_notebook_attachments_book_id').on(table.bookId),
  ],
);
