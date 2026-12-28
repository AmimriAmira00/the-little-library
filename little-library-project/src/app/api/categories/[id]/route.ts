import { categoryService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export function PUT(request: Request, { params }: Ctx) {
  return handleRoute(async () => json(await categoryService.rename((await params).id, await readJsonBody(request))));
}

export function DELETE(_request: Request, { params }: Ctx) {
  return handleRoute(async () => json(await categoryService.remove((await params).id)));
}