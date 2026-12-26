import { notebookService } from '@/server/notebook/notebook.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; entryId: string }> };

/** GET /api/books/:id/notebook/:entryId */
export function GET(_request: Request, { params }: Context) {
  return handleRoute(async () => {
    const { id, entryId } = await params;
    return json(await notebookService.get(id, entryId));
  });
}

/** PUT /api/books/:id/notebook/:entryId */
export function PUT(request: Request, { params }: Context) {
  return handleRoute(async () => {
    const { id, entryId } = await params;
    return json(await notebookService.update(id, entryId, await readJsonBody(request)));
  });
}

/** DELETE /api/books/:id/notebook/:entryId */
export function DELETE(_request: Request, { params }: Context) {
  return handleRoute(async () => {
    const { id, entryId } = await params;
    await notebookService.remove(id, entryId);
    return new Response(null, { status: 204 });
  });
}
