import { unifiedSearch } from '@/server/search/search.service';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/search?q=...&types=book,note&limit=50 — Version 7 unified search. */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    const url = new URL(request.url);
    const q = url.searchParams.get('q') ?? '';
    const rawLimit = url.searchParams.get('limit') ?? '50';
    const limit = Number(rawLimit);
    if (q.length > 200 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      return json({ error: 'Invalid search query parameters.' }, 422);
    }
    const result = await unifiedSearch(q, url.searchParams.get('types'), limit);
    return json(result);
  });
}
