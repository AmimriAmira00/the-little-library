import { catalogService } from '@/server/catalog/catalog.service';
import { validateCatalogEdition } from '@/server/catalog/catalogNormalization';
import { AppError } from '@/server/http/errors';
import { guardRoute } from '@/server/http/guards';
import { json, readJsonBody  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** POST /api/catalog/import with { edition } */
export function POST(request: Request) {
  return guardRoute(request, async () => {
    const payload = await readJsonBody(request);
    const edition =
      typeof payload === 'object' && payload !== null && 'edition' in payload
        ? validateCatalogEdition((payload as { edition: unknown }).edition)
        : null;
    if (!edition) {
      throw new AppError('A valid edition with a provider, identifier, title and author is required.', 422);
    }
    return json(await catalogService.importEdition(edition), 201);
  });
}
