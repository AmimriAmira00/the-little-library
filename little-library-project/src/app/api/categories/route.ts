import { categoryService } from '@/server/books/book.service';
import { guardRoute } from '@/server/http/guards';
import { json, readJsonBody  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return guardRoute(request, async () => json(await categoryService.list()));
}

export function POST(request: Request) {
  return guardRoute(request, async () => json(await categoryService.create(await readJsonBody(request)), 201));
}