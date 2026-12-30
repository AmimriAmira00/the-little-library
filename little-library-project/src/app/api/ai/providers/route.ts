import { db } from '@/db';
import { userPreferences } from '@/db/schema';
import { aiRegistry } from '@/server/ai/providers';
import { guardRoute } from '@/server/http/guards';
import { json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/ai/providers — discover configured providers and the saved selection. */
export async function GET(request: Request) {
  return guardRoute(request, async () => {
    const rows = await db.select().from(userPreferences);
    const prefs = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    const registry = aiRegistry(prefs);
    return json({
      providers: registry.providers,
      selected_provider: registry.selectedProvider,
      selected_model: registry.selectedModel,
      ai_enabled: registry.aiEnabled,
    });
  });
}
