import { stampService } from '@/server/books/book.service';
import { guardRoute } from '@/server/http/guards';
import { json, readJsonBody  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export function GET(request: Request, { params }: Ctx) {
  return guardRoute(request, async () => json(await stampService.list((await params).id)));
}

export function POST(request: Request, { params }: Ctx) {
  return guardRoute(request, async () => json(await stampService.add((await params).id, await readJsonBody(request)), 201));
}