import { catalogService } from '@/server/catalog/catalog.service';
import { guardRoute } from '@/server/http/guards';
import { json  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/catalog/search?q=...&provider=all|google_books|open_library&limit=12 */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    const params = new URL(request.url).searchParams;
    const limit = Number(params.get('limit') ?? '12');
    return json(
      await catalogService.search(
        params.get('q') ?? '',
        params.get('provider') ?? 'all',
        Number.isFinite(limit) ? limit : 12,
      ),
    );
  });
}
