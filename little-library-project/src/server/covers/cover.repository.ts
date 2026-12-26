import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { coverImages } from '@/db/schema';

export type CoverRow = typeof coverImages.$inferSelect;

/** Database access for uploaded cover images. */
export const coverRepository = {
  async insert(values: { contentType: string; byteSize: number; data: Buffer }): Promise<{ id: string }> {
    const [row] = await db.insert(coverImages).values(values).returning({ id: coverImages.id });
    return row;
  },

  async findById(id: string): Promise<CoverRow | null> {
    const [row] = await db.select().from(coverImages).where(eq(coverImages.id, id)).limit(1);
    return row ?? null;
  },

  async remove(id: string): Promise<void> {
    await db.delete(coverImages).where(eq(coverImages.id, id));
  },
};
