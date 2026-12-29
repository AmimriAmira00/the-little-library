import { coverService } from '@/server/covers/cover.service';
import { guardRoute } from '@/server/http/guards';
import { } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/uploads/covers/:id — serves an uploaded cover image. */
export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return guardRoute(request, async () => {
    const cover = await coverService.get((await params).id);
    return new Response(new Uint8Array(cover.data), {
      status: 200,
      headers: {
        'Content-Type': cover.contentType,
        'Content-Length': String(cover.byteSize),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}
