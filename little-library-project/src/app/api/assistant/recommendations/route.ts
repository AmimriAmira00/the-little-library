import { assistantRecommendations } from '@/server/ai/assistant.service';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/assistant/recommendations?book_id=... — collection-based suggestions. */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    return json(await assistantRecommendations(new URL(request.url).searchParams.get('book_id')));
  });
}
