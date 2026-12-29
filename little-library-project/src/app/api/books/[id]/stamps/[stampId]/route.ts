import { stampService } from '@/server/books/book.service';
import { guardRoute } from '@/server/http/guards';
import { json  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string; stampId: string }> };

export function DELETE(request: Request, { params }: Ctx) {
  return guardRoute(request, async () => {
    const { id, stampId } = await params;
    await stampService.remove(id, stampId);
    return new Response(null, { status: 204 });
  });
}