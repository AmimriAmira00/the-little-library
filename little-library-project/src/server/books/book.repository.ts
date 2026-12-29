import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '@/db';
import { bookStamps, bookTags, books, categories, readingEvents, tags } from '@/db/schema';
import type { ReadingStatus, StampStyle, StampType } from '@frontend/types/book';
import type { BookSortField, SortDirection } from '@frontend/types/reading';

export type BookRow = typeof books.$inferSelect;
export type BookValues = Omit<typeof books.$inferInsert, 'id' | 'createdAt' | 'updatedAt'>;
export type StampRow = typeof bookStamps.$inferSelect;
export type EventRow = typeof readingEvents.$inferSelect & { bookTitle: string; bookAuthor: string };

function sortColumn(sort: BookSortField) {
  switch (sort) {
    case 'title': return books.title;
    case 'author': return books.author;
    case 'publication_date': return books.publicationDate;
    case 'reading_status': return books.readingStatus;
    case 'updated_at': return books.updatedAt;
    case 'created_at':
    default: return books.createdAt;
  }
}

export const bookRepository = {
  async list(options: {
    status?: ReadingStatus;
    q?: string;
    category?: string;
    tag?: string;
    sort?: BookSortField;
    direction?: SortDirection;
  } = {}): Promise<BookRow[]> {
    const conditions = [] as any[];
    if (options.status) conditions.push(eq(books.readingStatus, options.status));
    if (options.q) {
      const like = `%${options.q}%`;
      conditions.push(
        or(
          ilike(books.title, like),
          ilike(books.subtitle, like),
          ilike(books.author, like),
          ilike(books.isbn, like),
          ilike(books.genre, like),
          sql`coalesce(${books.categories}::text, '') ilike ${like}`,
          sql`exists (
            select 1 from ${bookTags} bt
            join ${tags} t on t.id = bt.tag_id
            where bt.book_id = ${books.id} and t.name ilike ${like}
          )`,
        ),
      );
    }
    if (options.category) {
      conditions.push(sql`exists (
        select 1 from jsonb_array_elements_text(coalesce(${books.categories}, '[]'::jsonb)) as c
        where lower(c) = lower(${options.category})
      )`);
    }
    if (options.tag) {
      conditions.push(sql`exists (
        select 1 from ${bookTags} bt join ${tags} t on t.id = bt.tag_id
        where bt.book_id = ${books.id} and lower(t.name) = lower(${options.tag})
      )`);
    }
    const order = sortColumn(options.sort ?? 'created_at');
    const dir = options.direction === 'asc' ? asc : desc;
    return db
      .select()
      .from(books)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(dir(order), asc(books.id));
  },

  async findById(id: string): Promise<BookRow | null> {
    const [row] = await db.select().from(books).where(eq(books.id, id)).limit(1);
    return row ?? null;
  },

  async insert(values: BookValues): Promise<BookRow> {
    const [row] = await db.insert(books).values(values).returning();
    return row;
  },

  async update(id: string, values: Partial<BookValues>): Promise<BookRow | null> {
    const [row] = await db
      .update(books)
      .set({ ...values, updatedAt: new Date(), revision: sql`${books.revision} + 1` })
      .where(eq(books.id, id))
      .returning();
    return row ?? null;
  },

  async remove(id: string): Promise<BookRow | null> {
    const [row] = await db.delete(books).where(eq(books.id, id)).returning();
    return row ?? null;
  },

  async isCoverReferenced(url: string): Promise<boolean> {
    const [row] = await db.select({ id: books.id }).from(books).where(eq(books.coverImageUrl, url)).limit(1);
    return Boolean(row);
  },
};

export const PRESET_CATEGORIES = [
  'Fiction',
  'Fantasy',
  'Mystery',
  'History',
  'Science',
  'Programming',
  'Artificial Intelligence',
  'Mathematics',
  'Philosophy',
  'Other',
] as const;

export const categoryRepository = {
  async ensurePresets() {
    for (const name of PRESET_CATEGORIES) {
      const slug = name.toLocaleLowerCase();
      await db
        .insert(categories)
        .values({ name, slug, isPreset: true })
        .onConflictDoNothing({ target: categories.slug });
    }
  },
  async list() {
    return db.select().from(categories).orderBy(desc(categories.isPreset), asc(categories.name));
  },
  async findBySlug(slug: string) {
    const [row] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
    return row ?? null;
  },
  async create(name: string, isPreset = false) {
    const slug = name.trim().toLocaleLowerCase();
    const [row] = await db
      .insert(categories)
      .values({ name: name.trim(), slug, isPreset })
      .onConflictDoNothing({ target: categories.slug })
      .returning();
    return row ?? (await this.findBySlug(slug));
  },
  async rename(id: string, name: string) {
    const slug = name.trim().toLocaleLowerCase();
    const [row] = await db.update(categories).set({ name: name.trim(), slug }).where(eq(categories.id, id)).returning();
    return row ?? null;
  },
  async remove(id: string) {
    const [row] = await db.delete(categories).where(and(eq(categories.id, id), eq(categories.isPreset, false))).returning();
    return row ?? null;
  },
  async ensureNames(names: string[]) {
    for (const name of names) {
      const trimmed = name.trim();
      if (!trimmed) continue;
      await this.create(trimmed, false);
    }
  },
};

export const tagRepository = {
  async list() {
    return db.select().from(tags).orderBy(asc(tags.name));
  },
  async create(name: string) {
    const slug = name.trim().toLocaleLowerCase();
    const [row] = await db
      .insert(tags)
      .values({ name: name.trim(), slug })
      .onConflictDoUpdate({ target: tags.slug, set: { name: name.trim() } })
      .returning();
    return row;
  },
  async rename(id: string, name: string) {
    const slug = name.trim().toLocaleLowerCase();
    const [row] = await db.update(tags).set({ name: name.trim(), slug }).where(eq(tags.id, id)).returning();
    return row ?? null;
  },
  async remove(id: string) {
    const [row] = await db.delete(tags).where(eq(tags.id, id)).returning();
    return row ?? null;
  },
  async getForBook(bookId: string) {
    return db
      .select({ id: tags.id, name: tags.name, slug: tags.slug, created_at: tags.createdAt })
      .from(bookTags)
      .innerJoin(tags, eq(bookTags.tagId, tags.id))
      .where(eq(bookTags.bookId, bookId))
      .orderBy(asc(tags.name));
  },
  async setForBook(bookId: string, names: string[]) {
    await db.delete(bookTags).where(eq(bookTags.bookId, bookId));
    const seen = new Map<string, string>();
    for (const name of names) {
      const trimmed = name.trim();
      const key = trimmed.toLocaleLowerCase();
      if (key && !seen.has(key)) seen.set(key, trimmed);
    }
    const unique = Array.from(seen.values());
    const result: string[] = [];
    for (const name of unique) {
      const tag = await this.create(name);
      await db.insert(bookTags).values({ bookId, tagId: tag.id }).onConflictDoNothing();
      result.push(tag.name);
    }
    return result;
  },
};

export const stampRepository = {
  async listForBook(bookId: string): Promise<StampRow[]> {
    return db.select().from(bookStamps).where(eq(bookStamps.bookId, bookId)).orderBy(desc(bookStamps.createdAt));
  },
  async listForBooks(bookIds: string[]): Promise<StampRow[]> {
    if (bookIds.length === 0) return [];
    return db.select().from(bookStamps).where(inArray(bookStamps.bookId, bookIds)).orderBy(desc(bookStamps.createdAt));
  },
  async upsert(bookId: string, input: { stamp_type: StampType; label: string; stamp_date: string | null; style: StampStyle }) {
    const [row] = await db
      .insert(bookStamps)
      .values({
        bookId,
        stampType: input.stamp_type,
        label: input.label,
        stampDate: input.stamp_date,
        style: input.style,
      })
      .onConflictDoUpdate({
        target: [bookStamps.bookId, bookStamps.stampType],
        set: { label: input.label, stampDate: input.stamp_date, style: input.style },
      })
      .returning();
    return row;
  },
  async remove(bookId: string, stampId: string) {
    const [row] = await db.delete(bookStamps).where(and(eq(bookStamps.bookId, bookId), eq(bookStamps.id, stampId))).returning();
    return row ?? null;
  },
};

export const eventRepository = {
  async add(input: {
    bookId: string;
    eventType: string;
    fromStatus?: ReadingStatus | null;
    toStatus?: ReadingStatus | null;
    detail?: string | null;
    eventDate: string;
  }) {
    const [row] = await db
      .insert(readingEvents)
      .values({
        bookId: input.bookId,
        eventType: input.eventType,
        fromStatus: input.fromStatus ?? null,
        toStatus: input.toStatus ?? null,
        detail: input.detail ?? null,
        eventDate: input.eventDate,
      })
      .returning();
    return row;
  },
  async list(limit = 200): Promise<EventRow[]> {
    const rows = await db
      .select({
        id: readingEvents.id,
        bookId: readingEvents.bookId,
        eventType: readingEvents.eventType,
        fromStatus: readingEvents.fromStatus,
        toStatus: readingEvents.toStatus,
        detail: readingEvents.detail,
        eventDate: readingEvents.eventDate,
        createdAt: readingEvents.createdAt,
        bookTitle: books.title,
        bookAuthor: books.author,
      })
      .from(readingEvents)
      .innerJoin(books, eq(readingEvents.bookId, books.id))
      .orderBy(desc(readingEvents.eventDate), desc(readingEvents.createdAt))
      .limit(limit);
    return rows as EventRow[];
  },
};
