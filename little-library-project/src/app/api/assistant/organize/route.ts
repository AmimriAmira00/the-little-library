import { organizeSuggestions } from '@/server/ai/assistant.service';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/assistant/organize — concrete organisation opportunities from real records. */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    return json(await organizeSuggestions());
  });
}
