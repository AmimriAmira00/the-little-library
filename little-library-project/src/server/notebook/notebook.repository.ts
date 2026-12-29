import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { notebookAttachments, notebookEntries } from '@/db/schema';

export type EntryRow = typeof notebookEntries.$inferSelect;
export type AttachmentRow = typeof notebookAttachments.$inferSelect;
export type EntryValues = Omit<typeof notebookEntries.$inferInsert, 'id' | 'createdAt' | 'updatedAt'>;
export type AttachmentValues = Omit<typeof notebookAttachments.$inferInsert, 'id' | 'createdAt'>;

/** Database access for notebook entries and attachments, always scoped by book. */
export const notebookRepository = {
  async findAll(bookId: string): Promise<EntryRow[]> {
    return db
      .select()
      .from(notebookEntries)
      .where(eq(notebookEntries.bookId, bookId))
      .orderBy(desc(notebookEntries.updatedAt), desc(notebookEntries.createdAt), asc(notebookEntries.id));
  },

  async findById(bookId: string, entryId: string): Promise<EntryRow | null> {
    const [row] = await db
      .select()
      .from(notebookEntries)
      .where(and(eq(notebookEntries.bookId, bookId), eq(notebookEntries.id, entryId)))
      .limit(1);
    return row ?? null;
  },

  async insert(values: EntryValues): Promise<EntryRow> {
    const [row] = await db.insert(notebookEntries).values(values).returning();
    return row;
  },

  async update(bookId: string, entryId: string, values: Partial<EntryValues>): Promise<EntryRow | null> {
    const [row] = await db
      .update(notebookEntries)
      .set({ ...values, updatedAt: new Date(), revision: sql`${notebookEntries.revision} + 1` })
      .where(and(eq(notebookEntries.bookId, bookId), eq(notebookEntries.id, entryId)))
      .returning();
    return row ?? null;
  },

  async remove(bookId: string, entryId: string): Promise<EntryRow | null> {
    const [row] = await db
      .delete(notebookEntries)
      .where(and(eq(notebookEntries.bookId, bookId), eq(notebookEntries.id, entryId)))
      .returning();
    return row ?? null;
  },

  async attachmentsForBook(bookId: string, entryId?: string): Promise<AttachmentRow[]> {
    const condition = entryId
      ? and(eq(notebookAttachments.bookId, bookId), eq(notebookAttachments.entryId, entryId))
      : eq(notebookAttachments.bookId, bookId);
    return db
      .select()
      .from(notebookAttachments)
      .where(condition)
      .orderBy(asc(notebookAttachments.createdAt), asc(notebookAttachments.id));
  },

  async findAttachment(bookId: string, entryId: string, attachmentId: string): Promise<AttachmentRow | null> {
    const [row] = await db
      .select()
      .from(notebookAttachments)
      .where(
        and(
          eq(notebookAttachments.bookId, bookId),
          eq(notebookAttachments.entryId, entryId),
          eq(notebookAttachments.id, attachmentId),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async findAttachmentById(attachmentId: string): Promise<AttachmentRow | null> {
    const [row] = await db
      .select()
      .from(notebookAttachments)
      .where(eq(notebookAttachments.id, attachmentId))
      .limit(1);
    return row ?? null;
  },

  async insertAttachment(values: AttachmentValues): Promise<AttachmentRow> {
    const [row] = await db.insert(notebookAttachments).values(values).returning();
    return row;
  },

  async removeAttachment(bookId: string, entryId: string, attachmentId: string): Promise<AttachmentRow | null> {
    const [row] = await db
      .delete(notebookAttachments)
      .where(
        and(
          eq(notebookAttachments.bookId, bookId),
          eq(notebookAttachments.entryId, entryId),
          eq(notebookAttachments.id, attachmentId),
        ),
      )
      .returning();
    return row ?? null;
  },

  async summary(bookId: string): Promise<{ entries: number; attachments: number }> {
    const [entryCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notebookEntries)
      .where(eq(notebookEntries.bookId, bookId));
    const [attachmentCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notebookAttachments)
      .where(eq(notebookAttachments.bookId, bookId));
    return { entries: Number(entryCount?.count ?? 0), attachments: Number(attachmentCount?.count ?? 0) };
  },
};
