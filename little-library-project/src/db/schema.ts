import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Database schema used by the Next.js host (Drizzle).
 * Keep in step with backend SQLAlchemy models + Alembic migrations.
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
    // Version 4 reading progress (all optional).
    currentPage: integer('current_page'),
    totalPages: integer('total_pages'),
    readingPercentage: integer('reading_percentage'),
    readingStartDate: varchar('reading_start_date', { length: 10 }),
    lastReadingDate: varchar('last_reading_date', { length: 10 }),
    completionDate: varchar('completion_date', { length: 10 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** Incremented on every update for optimistic-concurrency conflict detection. */
    revision: integer('revision').notNull().default(1),
  },
  (table) => [
    check('ck_books_reading_status_valid', sql`${table.readingStatus} in ('unread', 'reading', 'read', 'abandoned')`),
    check('ck_books_title_not_blank', sql`char_length(btrim(${table.title})) > 0`),
    check('ck_books_author_not_blank', sql`char_length(btrim(${table.author})) > 0`),
    check('ck_books_current_page_valid', sql`${table.currentPage} is null or ${table.currentPage} >= 0`),
    check('ck_books_total_pages_valid', sql`${table.totalPages} is null or ${table.totalPages} > 0`),
    check(
      'ck_books_reading_percentage_valid',
      sql`${table.readingPercentage} is null or (${table.readingPercentage} >= 0 and ${table.readingPercentage} <= 100)`,
    ),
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
    revision: integer('revision').notNull().default(1),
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

/** Reusable book categories (preset + custom). */
export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 80 }).notNull(),
    slug: varchar('slug', { length: 80 }).notNull(),
    isPreset: boolean('is_preset').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_categories_slug').on(table.slug),
    check('ck_categories_name_not_blank', sql`char_length(btrim(${table.name})) > 0`),
  ],
);

/** Reusable book tags. */
export const tags = pgTable(
  'tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 60 }).notNull(),
    slug: varchar('slug', { length: 60 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_tags_slug').on(table.slug),
    check('ck_tags_name_not_blank', sql`char_length(btrim(${table.name})) > 0`),
  ],
);

/** Many-to-many link between books and tags. */
export const bookTags = pgTable(
  'book_tags',
  {
    bookId: uuid('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.bookId, table.tagId], name: 'pk_book_tags' }),
    index('ix_book_tags_tag_id').on(table.tagId),
  ],
);

/** Decorative stamps / labels on books. */
export const bookStamps = pgTable(
  'book_stamps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    stampType: varchar('stamp_type', { length: 24 }).notNull(),
    label: varchar('label', { length: 80 }).notNull(),
    stampDate: varchar('stamp_date', { length: 10 }),
    style: varchar('style', { length: 16 }).notNull().default('wax'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_book_stamps_book_id').on(table.bookId),
    uniqueIndex('uq_book_stamps_book_type').on(table.bookId, table.stampType),
    check(
      'ck_book_stamps_type',
      sql`${table.stampType} in ('added', 'finished', 'favourite', 'important', 'abandoned', 'custom')`,
    ),
    check('ck_book_stamps_style', sql`${table.style} in ('wax', 'ink', 'ribbon')`),
  ],
);

/** Recorded reading events (never inferred). */
export const readingEvents = pgTable(
  'reading_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookId: uuid('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    eventType: varchar('event_type', { length: 32 }).notNull(),
    fromStatus: varchar('from_status', { length: 16 }),
    toStatus: varchar('to_status', { length: 16 }),
    detail: text('detail'),
    eventDate: varchar('event_date', { length: 10 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_reading_events_book_id').on(table.bookId),
    index('ix_reading_events_event_date').on(table.eventDate),
    check(
      'ck_reading_events_type',
      sql`${table.eventType} in ('added', 'status_changed', 'reading_started', 'progress_updated', 'completed', 'abandoned', 'stamp_added')`,
    ),
  ],
);

/** Idempotency ledger: replayed offline mutations return their original response. */
export const syncMutations = pgTable('sync_mutations', {
  clientMutationId: varchar('client_mutation_id', { length: 128 }).primaryKey(),
  status: integer('status').notNull(),
  body: jsonb('body').$type<unknown>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Personal preferences (e.g. atmosphere settings) synchronized across devices. */
export const userPreferences = pgTable('user_preferences', {
  key: varchar('key', { length: 100 }).primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
