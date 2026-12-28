import { tagService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export function PUT(request: Request, { params }: Ctx) {
  return handleRoute(async () => json(await tagService.rename((await params).id, await readJsonBody(request))));
}

export function DELETE(_request: Request, { params }: Ctx) {
  return handleRoute(async () => json(await tagService.remove((await params).id)));
}