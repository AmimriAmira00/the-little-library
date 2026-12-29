import { guardRoute } from '@/server/http/guards';
import { } from '@/server/http/route';
import { notebookService } from '@/server/notebook/notebook.service';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ attachmentId: string }> };

/** GET /api/uploads/notebook/:attachmentId?download=true — serves the original file. */
export function GET(request: Request, { params }: Context) {
  return guardRoute(request, async () => {
    const row = await notebookService.getAttachment((await params).attachmentId);
    const data = await notebookService.readAttachment(row);
    const download = new URL(request.url).searchParams.get('download') === 'true';
    const disposition = download || row.contentType === 'text/plain' ? 'attachment' : 'inline';
    const fallback = row.filename.replace(/[^\x20-\x7e]/g, '?').replace(/"/g, '');
    const encoded = encodeURIComponent(row.filename);
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': row.contentType,
        'Content-Disposition': `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`,
        'Content-Length': String(data.length),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(row.contentType === 'text/plain' ? { 'Content-Security-Policy': 'sandbox' } : {}),
      },
    });
  });
}
