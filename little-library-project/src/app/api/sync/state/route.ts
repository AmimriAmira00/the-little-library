import { db } from '@/db';
import { userPreferences } from '@/db/schema';
import { bookService, categoryService, historyService, statsService, tagService } from '@/server/books/book.service';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';
import { notebookService } from '@/server/notebook/notebook.service';

export const dynamic = 'force-dynamic';

/** Consolidated read for offline snapshot capture (one request, consistent data). */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    const [books, categories, tags, history, stats, preferences] = await Promise.all([
      bookService.list({}),
      categoryService.list(),
      tagService.list(),
      historyService.list(),
      statsService.get(),
      db.select().from(userPreferences),
    ]);
    const notebooks: Array<{ bookId: string; entries: Awaited<ReturnType<typeof notebookService.list>>['items'] }> = [];
    for (const book of books.items) {
      const entries = await notebookService.list(book.id, {});
      if (entries.items.length > 0) notebooks.push({ bookId: book.id, entries: entries.items });
    }
    return json({
      books: books.items,
      categories: categories.items,
      tags: tags.items,
      history,
      stats,
      notebooks,
      preferences: Object.fromEntries(preferences.map((row) => [row.key, row.value])),
      synced_at: new Date().toISOString(),
    });
  });
}

export async function PUT(request: Request) {
  return guardRoute(request, async () => {
    const body = (await request.json()) as Record<string, unknown>;
    for (const [key, value] of Object.entries(body)) {
      if (!/^[a-z0-9:_-]{1,100}$/i.test(key)) continue;
      await db
        .insert(userPreferences)
        .values({ key, value })
        .onConflictDoUpdate({ target: userPreferences.key, set: { value, updatedAt: new Date() } });
    }
    return json({ ok: true });
  });
}
