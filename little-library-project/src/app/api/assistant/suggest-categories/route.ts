import { suggestCategories } from '@/server/ai/assistant.service';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/assistant/suggest-categories?q=... — existing category suggestions. */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    return json(await suggestCategories(new URL(request.url).searchParams.get('q') ?? ''));
  });
}
