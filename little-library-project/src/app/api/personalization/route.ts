import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';
import { getPersonalPreferences, updatePersonalPreferences } from '@/server/preferences/personalization.service';

export const dynamic = 'force-dynamic';

/** GET/PUT /api/personalization — validated personal settings (no secrets). */
export function GET(request: Request) {
  return guardRoute(request, async () => json(await getPersonalPreferences()));
}

export async function PUT(request: Request) {
  return guardRoute(request, async () => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'A JSON object is required.' }, 422);
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return json({ error: 'A JSON object is required.' }, 422);
    }
    return json(await updatePersonalPreferences(body as Record<string, unknown>));
  });
}
