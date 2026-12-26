import { notebookService } from '@/server/notebook/notebook.service';
import { handleRoute, json } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** GET /api/books/:id/notebook/summary */
export function GET(_request: Request, { params }: Context) {
  return handleRoute(async () => json(await notebookService.summary((await params).id)));
}
