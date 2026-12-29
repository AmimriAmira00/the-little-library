import { notebookService } from '@/server/notebook/notebook.service';
import { guardRoute } from '@/server/http/guards';
import { json  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** GET /api/books/:id/notebook/summary */
export function GET(request: Request, { params }: Context) {
  return guardRoute(request, async () => json(await notebookService.summary((await params).id)));
}
