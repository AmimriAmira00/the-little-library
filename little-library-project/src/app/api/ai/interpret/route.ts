import { interpret } from '@/server/ai/assistant.service';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** POST /api/ai/interpret — returns a validated, read-only tool proposal. */
export async function POST(request: Request) {
  return guardRoute(request, async () => {
    const body = (await request.json()) as { message?: unknown };
    if (typeof body.message !== 'string' || body.message.trim().length > 2000) {
      return json({ error: 'A message under 2000 characters is required.' }, 422);
    }
    return json(await interpret(body.message));
  });
}
