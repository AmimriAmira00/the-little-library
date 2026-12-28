import { stampService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Ctx) {
  return handleRoute(async () => json(await stampService.list((await params).id)));
}

export function POST(request: Request, { params }: Ctx) {
  return handleRoute(async () => json(await stampService.add((await params).id, await readJsonBody(request)), 201));
}