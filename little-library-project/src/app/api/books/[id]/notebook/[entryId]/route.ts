import { notebookService } from '@/server/notebook/notebook.service';
import { assertRevision, baseRevision, guardRoute } from '@/server/http/guards';
import { json, readJsonBody  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; entryId: string }> };

/** GET /api/books/:id/notebook/:entryId */
export function GET(request: Request, { params }: Context) {
  return guardRoute(request, async () => {
    const { id, entryId } = await params;
    return json(await notebookService.get(id, entryId));
  });
}

/** PUT /api/books/:id/notebook/:entryId */
async function checkRevision(request: Request, id: string, entryId: string, expected: number | null) {
  if (expected === null) return;
  const current = await notebookService.get(id, entryId);
  assertRevision(request, expected, current.revision ?? 1, 'notebook_entry', current);
}

export function PUT(request: Request, { params }: Context) {
  return guardRoute(request, async () => {
    const { id, entryId } = await params;
    await checkRevision(request, id, entryId, baseRevision(request));
    return json(await notebookService.update(id, entryId, await readJsonBody(request)));
  });
}

/** DELETE /api/books/:id/notebook/:entryId */
export function DELETE(request: Request, { params }: Context) {
  return guardRoute(request, async () => {
    const { id, entryId } = await params;
    await checkRevision(request, id, entryId, baseRevision(request));
    await notebookService.remove(id, entryId);
    return new Response(null, { status: 204 });
  });
}
