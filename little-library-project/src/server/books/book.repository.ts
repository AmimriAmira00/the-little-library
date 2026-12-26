import { asc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { books } from '@/db/schema';
import type { ReadingStatus } from '@frontend/types/book';

export type BookRow = typeof books.$inferSelect;
export type BookValues = Omit<typeof books.$inferInsert, 'id' | 'createdAt' | 'updatedAt'>;

/** Database access for books. No business rules live here. */
export const bookRepository = {
  async list(status?: ReadingStatus): Promise<BookRow[]> {
    return db
      .select()
      .from(books)
      .where(status ? eq(books.readingStatus, status) : undefined)
      .orderBy(asc(books.createdAt), asc(books.id));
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
      .set({ ...values, updatedAt: new Date() })
      .where(eq(books.id, id))
      .returning();
    return row ?? null;
  },

  async remove(id: string): Promise<BookRow | null> {
    const [row] = await db.delete(books).where(eq(books.id, id)).returning();
    return row ?? null;
  },

  async isCoverReferenced(url: string): Promise<boolean> {
    const [row] = await db
      .select({ id: books.id })
      .from(books)
      .where(eq(books.coverImageUrl, url))
      .limit(1);
    return Boolean(row);
  },
};
