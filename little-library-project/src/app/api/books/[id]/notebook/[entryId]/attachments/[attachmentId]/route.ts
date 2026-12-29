import { guardRoute } from '@/server/http/guards';
import { } from '@/server/http/route';
import { notebookService } from '@/server/notebook/notebook.service';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string; entryId: string; attachmentId: string }> };

/** DELETE /api/books/:id/notebook/:entryId/attachments/:attachmentId */
export function DELETE(request: Request, { params }: Context) {
  return guardRoute(request, async () => {
    const { id, entryId, attachmentId } = await params;
    await notebookService.removeAttachment(id, entryId, attachmentId);
    return new Response(null, { status: 204 });
  });
}
