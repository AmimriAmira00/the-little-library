import { categoryService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

export function GET() {
  return handleRoute(async () => json(await categoryService.list()));
}

export function POST(request: Request) {
  return handleRoute(async () => json(await categoryService.create(await readJsonBody(request)), 201));
}