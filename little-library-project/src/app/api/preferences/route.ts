import { db } from '@/db';
import { userPreferences } from '@/db/schema';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** Personal preferences synchronized across devices. */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    const rows = await db.select().from(userPreferences);
    return json(Object.fromEntries(rows.map((row) => [row.key, row.value])));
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
