import { tagService } from '@/server/books/book.service';
import { guardRoute } from '@/server/http/guards';
import { json, readJsonBody  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export function PUT(request: Request, { params }: Ctx) {
  return guardRoute(request, async () => json(await tagService.rename((await params).id, await readJsonBody(request))));
}

export function DELETE(request: Request, { params }: Ctx) {
  return guardRoute(request, async () => json(await tagService.remove((await params).id)));
}